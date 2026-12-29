import test from 'node:test';
import assert from 'node:assert/strict';
import { QueueEngine } from '../src/lib/engine.js';
import { DEFAULT_SETTINGS } from '../src/lib/core.js';
function fixture(count = 3) {
  let time = Date.parse('2026-12-02T02:00:00Z'),
    sent = 0;
  const db = new Map(),
    quotas = new Map(),
    scheduled = [];
  const c = {
    id: 'a',
    status: 'paused',
    settings: { ...DEFAULT_SETTINGS },
    files: [],
    recipients: Array.from({ length: count }, (_, i) => ({
      id: 'r' + i,
      phone: '+1415555012' + i,
      text: 'fixed ' + i,
      status: 'queued',
    })),
    nextAt: null,
  };
  db.set('a', structuredClone(c));
  const repo = {
    list: async () => [...db.values()].map((x) => structuredClone(x)),
    get: async (id) => structuredClone(db.get(id)),
    save: async (c) => db.set(c.id, structuredClone(c)),
    quota: async (d) => quotas.get(d) || 0,
    setQuota: async (d, n) => quotas.set(d, n),
  };
  const adapter = {
    check: async () => ({ ready: true, account: 'account-A' }),
    send: async () => {
      sent++;
      return { ok: true, ids: ['msg' + sent] };
    },
  };
  const engine = new QueueEngine({
    repo,
    adapter,
    schedule: async (t) => scheduled.push(t),
    now: () => time,
    rng: () => 0,
  });
  return {
    engine,
    repo,
    adapter,
    db,
    quotas,
    scheduled,
    advance: (n) => (time += n),
    sent: () => sent,
    time: () => time,
  };
}
test('one recipient per tick, durable progress and completed state', async () => {
  const f = fixture(2);
  await f.engine.start('a');
  await f.engine.tick();
  assert.equal(f.sent(), 0);
  f.advance(1001);
  await f.engine.tick();
  assert.equal(f.sent(), 1);
  let c = await f.repo.get('a');
  assert.equal(c.recipients[0].status, 'submitted');
  assert.equal(c.recipients[1].status, 'queued');
  await f.engine.tick();
  assert.equal(f.sent(), 1);
  f.advance(45000);
  await f.engine.tick();
  assert.equal(f.sent(), 2);
  assert.equal((await f.repo.get('a')).status, 'completed');
});
test('daily quota is shared across campaigns and failed attempts count', async () => {
  const f = fixture();
  const c = await f.repo.get('a');
  c.settings.dailyLimit = 1;
  await f.repo.save(c);
  f.adapter.send = async () => ({ ok: false, uncertain: false, error: 'not registered' });
  await f.engine.start('a');
  f.advance(1001);
  await f.engine.tick();
  f.advance(45000);
  await f.engine.tick();
  assert.equal((await f.repo.get('a')).status, 'paused');
  assert.equal([...f.quotas.values()][0], 1);
  assert.equal((await f.repo.get('a')).recipients[1].status, 'queued');
});
test('failed contacts are skipped and consecutive per-contact errors do not pause later recipients', async () => {
  const f = fixture(3);
  f.adapter.send = async (row) =>
    row.id === 'r2'
      ? { ok: true, ids: ['msg-final'] }
      : { ok: false, uncertain: false, error: 'number not registered' };
  await f.engine.start('a');
  f.advance(1001);
  await f.engine.tick();
  let c = await f.repo.get('a');
  assert.equal(c.recipients[0].status, 'failed');
  assert.equal(c.recipients[1].status, 'queued');
  assert.equal(c.status, 'running');
  f.advance(45000);
  await f.engine.tick();
  c = await f.repo.get('a');
  assert.equal(c.recipients[1].status, 'failed');
  assert.equal(c.recipients[2].status, 'queued');
  assert.equal(c.status, 'running');
  f.advance(45000);
  await f.engine.tick();
  c = await f.repo.get('a');
  assert.equal(c.recipients[2].status, 'submitted');
  assert.equal(c.status, 'completed');
});
test('uncertain delivery is not retried and later recipients continue after a manual pause and resume', async () => {
  const f = fixture(3);
  const attempted = [];
  f.adapter.send = async (row) => {
    attempted.push(row.id);
    if (row.id === 'r0') throw new Error('tab closed');
    return { ok: true, ids: ['msg-' + row.id] };
  };
  await f.engine.start('a');
  f.advance(1001);
  await f.engine.tick();
  let c = await f.repo.get('a');
  assert.equal(c.recipients[0].status, 'uncertain');
  assert.equal(c.recipients[1].status, 'queued');
  assert.equal(c.status, 'running');
  await f.engine.pause('a');
  await f.engine.start('a');
  f.advance(45000);
  await f.engine.tick();
  c = await f.repo.get('a');
  assert.deepEqual(attempted, ['r0', 'r1']);
  assert.equal(c.recipients[0].status, 'uncertain');
  assert.equal(c.recipients[1].status, 'submitted');
  assert.equal(c.recipients[2].status, 'queued');
  assert.equal(c.status, 'running');
  await f.engine.resolve('a', 'r0', 'skipped');
  assert.equal((await f.repo.get('a')).recipients[0].status, 'skipped');
  assert.deepEqual(attempted, ['r0', 'r1']);
});
test('restart marks persisted in-flight row uncertain and never resends it', async () => {
  const f = fixture();
  const c = await f.repo.get('a');
  c.status = 'running';
  c.account = 'account-A';
  c.recipients[0].status = 'sending';
  await f.repo.save(c);
  await f.engine.recover();
  let recovered = await f.repo.get('a');
  assert.equal(recovered.status, 'running');
  assert.equal(recovered.recipients[0].status, 'uncertain');
  await f.engine.tick();
  assert.equal(f.sent(), 0);
  f.advance(1001);
  await f.engine.tick();
  recovered = await f.repo.get('a');
  assert.equal(recovered.recipients[0].status, 'uncertain');
  assert.equal(recovered.recipients[1].status, 'submitted');
  assert.equal(recovered.status, 'running');
  assert.equal(f.sent(), 1);
});
test('pausing during send preserves the in-flight result and stops the rest', async () => {
  const f = fixture();
  let resolve, entered;
  const started = new Promise((r) => (entered = r));
  f.adapter.send = async () => {
    entered();
    return new Promise((r) => (resolve = r));
  };
  await f.engine.start('a');
  f.advance(1001);
  const tick = f.engine.tick();
  await started;
  await f.engine.pause('a');
  resolve({ ok: true, ids: ['id'] });
  await tick;
  const c = await f.repo.get('a');
  assert.equal(c.status, 'paused');
  assert.equal(c.recipients[0].status, 'submitted');
  assert.equal(c.recipients[1].status, 'queued');
});
test('pausing during preflight prevents sending', async () => {
  const f = fixture();
  await f.engine.start('a');
  let entered, resolve;
  const checking = new Promise((r) => (entered = r));
  f.adapter.check = () => {
    entered();
    return new Promise((r) => (resolve = r));
  };
  f.advance(1001);
  const tick = f.engine.tick();
  await checking;
  await f.engine.pause('a');
  resolve({ ready: true, account: 'account-A' });
  await tick;
  assert.equal(f.sent(), 0);
  assert.equal((await f.repo.get('a')).status, 'paused');
});
test('concurrent ticks cannot submit duplicate rows', async () => {
  const f = fixture();
  await f.engine.start('a');
  f.advance(1001);
  await Promise.all([f.engine.tick(), f.engine.tick(), f.engine.tick()]);
  assert.equal(f.sent(), 1);
});
test('batch cooldown applies after configured successful contacts', async () => {
  const f = fixture();
  const c = await f.repo.get('a');
  c.settings.batchSize = 1;
  await f.repo.save(c);
  await f.engine.start('a');
  f.advance(1001);
  await f.engine.tick();
  assert.equal((await f.repo.get('a')).nextAt - f.time(), 300000);
});
test('account switching blocks resume and pauses scheduled sends', async () => {
  const f = fixture();
  await f.engine.start('a');
  await f.engine.pause('a');
  f.adapter.check = async () => ({ ready: true, account: 'other' });
  await assert.rejects(f.engine.start('a'), /账号/);
  const c = await f.repo.get('a');
  c.status = 'running';
  await f.repo.save(c);
  f.advance(1001);
  await f.engine.tick();
  assert.equal((await f.repo.get('a')).status, 'paused');
  assert.equal(f.sent(), 0);
});
test('cancel skips only queued recipients and refuses in-flight cancellation', async () => {
  const f = fixture();
  let c = await f.repo.get('a');
  c.recipients[0].status = 'submitted';
  await f.repo.save(c);
  await f.engine.cancel('a');
  c = await f.repo.get('a');
  assert.equal(c.recipients[0].status, 'submitted');
  assert.equal(c.recipients[1].status, 'skipped');
  assert.equal(c.status, 'cancelled');
});
test('only one campaign can run at a time', async () => {
  const f = fixture();
  const other = await f.repo.get('a');
  other.id = 'b';
  other.status = 'running';
  await f.repo.save(other);
  await assert.rejects(f.engine.start('a'), /已有/);
});
