# Changelog / 更新记录

## 1.4.0

- Skip a contact after a definitive submission error and continue the queue, even after consecutive contact errors.
- Keep uncertain outcomes marked for review without resending them; other queued contacts continue, including after service-worker recovery.
- Preserve queue pauses for disconnected sessions, account changes, daily limits and deliberate user pauses.
- Remove the consecutive-failure setting because an individual contact error no longer stops the activity.

明确失败的联系人标为失败并跳过，连续失败也继续后续队列；结果不确定的记录保留“待核对”，不自动重发，其余联系人继续处理（包括后台恢复后）。连接中断、账号变化、每日上限与用户主动暂停仍会暂停队列；移除连续失败暂停设置。

## 1.3.1

- Keep message editing and preview vertically stacked at every panel width.
- Recipient logs start collapsed; contacts and activity history can also be folded.
- Remember each recipient log's expanded state during refresh and navigation; expanded lists retain internal scrolling.

消息编辑与预览恢复为上下排列；任务收件人记录默认收起，联系人名单和活动历史也可折叠；刷新与切换页面时保留明细展开状态，展开后继续限高滚动。仅调整显示，不改变队列或发送逻辑。

## 1.3.0

- Consistent, compact navigation, spacing and controls across all five views.
- Sticky navigation and primary contact/message actions; scrollable contact lists with selected-row highlighting.
- Message editing and preview sit side by side in wider panels.
- Queue progress and counters share one card; sending settings expand on demand.

统一五个页面的导航、间距和控件；固定顶部导航与联系人、消息页的主要操作，联系人列表内部滚动并突出选中行；宽窗口中消息编辑和预览并排显示；队列合并进度与统计，发送规则按需展开。

## 1.2.1

- Compact recipient logs in the queue and history, with internal scrolling and a sticky table header.
- Preserve the scroll position and expanded message details when an activity refreshes.

缩小队列和历史中的收件人记录，限制列表高度、支持内部滚动并固定表头；活动刷新时保留滚动位置和已展开的消息内容。

## 1.2.0

- English and Simplified Chinese UI, with a persistent language picker and browser-language default.
- Localized labels, queue states, validation errors, dialogs and export statuses; user content is preserved.
- English and Chinese README files, contribution notes, licensing notices, portable build/package scripts and CI.
- Fresh dependency installation verified from a regenerated lockfile.

中英文界面、语言记忆和默认跟随浏览器；提示、状态、错误、对话框和导出状态支持双语，用户内容保持原样。增加双语文档、贡献说明、第三方授权、构建打包脚本和自动检查，并验证全新依赖安装。

## 1.1.2

One selection checkbox per contact; removed the duplicate opt-in gate. Import/export no longer requires opt_in; legacy columns are accepted and ignored.

每个联系人只保留一个选择框，去掉重复的接收许可限制；导入导出不再需要 opt_in，旧字段仍兼容。

## 1.1.1

Generate a local runtime function instead of relying on a second file-based injection. Verify loading even when the legacy vendor file is missing.

使用本地函数初始化适配器，修复旧 vendor 文件读取依赖。

## 1.1.0

Compact side-panel interface, draft fixes, strict import validation and interruption recovery tests.

紧凑界面、草稿修复、导入校验和中断恢复验证。
