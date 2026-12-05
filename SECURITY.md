# Reporting a vulnerability / 安全问题

Do not put contact lists, message history, account identifiers, access tokens, browser profiles or live exploit details in public issues.

For security issues, use GitHub's private vulnerability reporting under this repository's Security tab if enabled. Otherwise open a minimal issue asking the maintainer for a private reporting channel, without including sensitive details.

请勿在公开 Issue 中上传联系人、消息历史、账户信息、令牌或浏览器配置。安全问题优先使用仓库 Security 页的私密报告功能；如未开启，请先发布不含敏感细节的联系请求。

The extension stores local data in IndexedDB without its own encryption. It uses an unofficial WhatsApp Web adapter. Upstream web changes can break compatibility; random timing does not guarantee account safety.

插件数据在本机 IndexedDB 中保存，未提供独立加密；使用非官方网页适配器，页面更新可能影响兼容性，随机间隔不能保证账号不受限制。
