# Testing / 测试

`npm test` checks phone parsing, CSV round trips, legacy template compatibility, message variables, length limits, quotas, scheduling, concurrency, account changes, interrupted submissions, and localization.

`npm run test:ui` loads the real MV3 extension in an isolated browser profile. It covers import/export, contact selection, templates, attachments, draft persistence, mock queue submissions, history, worker recovery, and both interface languages. All HTTP traffic is either locally fulfilled or blocked; WebSocket traffic is blocked. User accounts and real contacts are never used.

`npm run test:loading` verifies that the locally generated runtime initializes even if the legacy `vendor/wppconnect-wa.js` file is absent. An optional `WA_BATCH_OLD` path enables a legacy-version comparison; it is not required for the current checks.

Browser setup:

```sh
# Set this environment variable to the project's absolute .browsers directory first.
# PowerShell: $env:PLAYWRIGHT_BROWSERS_PATH = "$PWD/.browsers"
# POSIX: export PLAYWRIGHT_BROWSERS_PATH="$PWD/.browsers"
npx playwright install chromium
npm run build
npm run test:ui
npm run test:loading
```

`WA_BATCH_BROWSER_PATH` selects another Chromium executable; `WA_BATCH_OUTPUT` selects a built extension directory. The default extension path is `dist/`. Microsoft Edge can be used on Windows. Retail Google Chrome may reject automated unpacked-extension loading; use Chromium for Testing or Edge for automation.

These tests establish local logic and integration behavior, not live WhatsApp delivery, read receipts, real media compatibility, or current upstream webpage compatibility.

逻辑测试覆盖号码、表格、模板、队列和翻译。浏览器测试加载真实扩展，但全部使用隔离的本地模拟页面，阻断外部 HTTP 与 WebSocket；不使用真实账号或联系人，也不会发送真实消息。模拟通过不代表当前线上 WhatsApp 页面适配、消息送达、已读或真实媒体上传可用。测试产物与浏览器配置保存在已忽略的 test-artifacts/，不应上传仓库。
