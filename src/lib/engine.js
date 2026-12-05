import { randomDelay, localDay, progress } from './core.js';

// Repository + adapter are injected, allowing deterministic recovery and duplicate-send tests.
export class QueueEngine {
  constructor({ repo, adapter, schedule, now = Date.now, rng = Math.random, notify = () => {} }) {
    Object.assign(this, { repo, adapter, schedule, now, rng, notify });
    this.busy = false;
  }
  async save(c) {
    c.updatedAt = this.now();
    await this.repo.save(c);
    this.notify();
  }
  async recover() {
    for (const c of await this.repo.list()) {
      const sending = c.recipients.filter((r) => r.status === 'sending');
      if (sending.length) {
        for (const r of sending) {
          r.status = 'uncertain';
          r.error = '执行过程被中断，请先在聊天中核对，避免重复发送';
        }
        c.status = 'paused';
        c.reason = '有发送结果待核对';
        c.nextAt = null;
        await this.save(c);
      } else if (c.status === 'running')
        await this.schedule(Math.max(this.now() + 1000, c.nextAt || 0));
    }
  }
  async start(id) {
    const c = await this.repo.get(id);
    if (!c) throw new Error('找不到活动');
    if (['completed', 'cancelled'].includes(c.status)) throw new Error('活动已结束');
    if (c.recipients.some((r) => ['sending', 'uncertain'].includes(r.status)))
      throw new Error('请先核对未确认的发送结果');
    const other = (await this.repo.list()).find((x) => x.id !== id && x.status === 'running');
    if (other) throw new Error('已有活动正在运行，请先暂停');
    const connection = await this.adapter.check();
    if (!connection.ready) throw new Error(connection.message || '请先登录 WhatsApp Web');
    if (c.account && c.account !== connection.account)
      throw new Error('发送账号发生变化，请使用原账号或创建新活动');
    c.account = connection.account;
    c.status = 'running';
    c.reason = '';
    c.nextAt = Math.max(this.now() + 1000, c.nextAt || 0);
    await this.save(c);
    await this.schedule(c.nextAt);
  }
  async pause(id, reason = '手动暂停') {
    const c = await this.repo.get(id);
    if (c?.status === 'running') {
      c.status = 'paused';
      c.reason = reason;
      await this.save(c);
    }
  }
  async cancel(id) {
    const c = await this.repo.get(id);
    if (!c) return;
    if (c.recipients.some((r) => r.status === 'sending'))
      throw new Error('正在提交当前联系人，请等待完成后取消');
    c.status = 'cancelled';
    c.reason = '用户取消';
    c.nextAt = null;
    for (const r of c.recipients) if (r.status === 'queued') r.status = 'skipped';
    await this.save(c);
  }
  async resolve(id, rowId, status) {
    const c = await this.repo.get(id),
      r = c?.recipients.find((x) => x.id === rowId);
    if (!r || r.status !== 'uncertain' || !['submitted', 'skipped'].includes(status))
      throw new Error('只能核对待确认的记录');
    r.status = status;
    r.error = '手动核对';
    r.resolvedAt = this.now();
    await this.save(c);
  }
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      let c = (await this.repo.list()).find((x) => x.status === 'running');
      if (!c) return;
      if (c.nextAt > this.now()) {
        await this.schedule(c.nextAt);
        return;
      }
      const row = c.recipients.find((x) => x.status === 'queued');
      if (!row) {
        c.status = 'completed';
        c.nextAt = null;
        await this.save(c);
        return;
      }
      const day = localDay(this.now(), c.settings.timezone),
        quota = await this.repo.quota(day);
      if (quota >= c.settings.dailyLimit) {
        await this.pause(c.id, '已达到每日提交尝试上限；次日可手动继续');
        return;
      }
      const connection = await this.adapter.check();
      if (!connection.ready) {
        await this.pause(c.id, connection.message || 'WhatsApp 连接中断');
        return;
      }
      if (c.account !== connection.account) {
        await this.pause(c.id, '发送账号已切换，请恢复原账号');
        return;
      }
      c = await this.repo.get(c.id);
      if (c.status !== 'running') return;
      const freshRow = c.recipients.find((r) => r.id === row.id);
      if (freshRow.status !== 'queued') return;
      // Persist before touching WhatsApp. Unknown outcomes are never retried automatically.
      freshRow.status = 'sending';
      freshRow.attemptAt = this.now();
      c.nextAt = null;
      await this.save(c);
      await this.repo.setQuota(day, quota + 1);
      let result;
      try {
        result = await this.adapter.send(row, c.files, c.account);
      } catch (e) {
        result = { ok: false, uncertain: true, error: e.message };
      }
      // Read fresh state so pause requests during the in-flight operation are respected.
      c = await this.repo.get(c.id);
      const target = c.recipients.find((x) => x.id === row.id);
      target.finishedAt = this.now();
      target.ids = result.ids || [];
      if (result.ok) {
        target.status = 'submitted';
        target.error = '';
        c.consecutiveFailures = 0;
      } else {
        target.status = result.uncertain ? 'uncertain' : 'failed';
        target.error = result.error || '发送失败';
        c.consecutiveFailures = (c.consecutiveFailures || 0) + 1;
      }
      const stats = progress(c);
      if (result.uncertain) {
        c.status = 'paused';
        c.reason = '发送结果不明确，请核对后继续';
        c.nextAt = null;
      } else if (c.consecutiveFailures >= c.settings.maxFailures) {
        c.status = 'paused';
        c.reason = '连续失败，已自动停止';
        c.nextAt = null;
      } else if (!stats.queued) {
        c.status = 'completed';
        c.nextAt = null;
      } else {
        const batchBreak =
          stats.submitted > 0 && stats.submitted % c.settings.batchSize === 0 && result.ok;
        c.nextAt =
          this.now() +
          Math.max(randomDelay(c.settings, this.rng), batchBreak ? c.settings.cooldown * 1000 : 0);
      }
      await this.save(c);
      if (c.status === 'running') await this.schedule(c.nextAt);
    } finally {
      this.busy = false;
    }
  }
}
