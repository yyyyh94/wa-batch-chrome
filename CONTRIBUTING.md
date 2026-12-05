# Contributing / 参与贡献

1. Use Node.js 22 or newer. Run `npm ci --ignore-scripts`, `npm test`, `npm run build`, and `npm run check`.
2. For browser tests, set `PLAYWRIGHT_BROWSERS_PATH` to the project's `.browsers` directory, install Chromium with `npx playwright install chromium`, then run `npm run test:ui` and `npm run test:loading`. Alternatively set `WA_BATCH_BROWSER_PATH` to Microsoft Edge or a compatible Chromium executable.
3. Keep tests isolated. Never use real WhatsApp accounts, private contact lists, tokens, or browser profiles as fixtures. Browser tests block external HTTP and WebSocket connections.
4. Update both languages. Chinese source strings are stable identifiers in `src/lib/translations.js`; dynamic parameters use `{0}`, `{1}`, etc. User message variables use `{{name}}` and must never be translated.
5. Include the problem, resulting behavior, and validation in a pull request. Do not commit generated libraries, release ZIPs, `dist/`, browser profiles, logs, or personal data.

欢迎通过 Issue 和 Pull Request 参与。开发需 Node.js 22+；依次运行 `npm ci --ignore-scripts`、`npm test`、`npm run build` 与 `npm run check`。浏览器测试使用隔离的模拟页面，禁止使用真实账号、私人联系人或已有浏览器配置。界面修改须同时更新中英文，不要翻译用户消息内容或 `{{name}}` 等变量。提交前排除生成库、安装包、浏览器配置和个人数据。
