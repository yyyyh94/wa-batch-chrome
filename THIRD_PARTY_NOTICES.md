# Third-party notices / 第三方授权

WA Batch's original code is licensed under MIT. Third-party code retains its original license; the MIT license does not replace those licenses.

WA Batch 原创代码采用 MIT 许可。第三方代码保留各自的许可，不受本项目 MIT 许可替代。

| Component / 组件 | Version / 版本 | License / 许可 | Source / 来源 |
| --- | --- | --- | --- |
| WPPConnect WA-JS | 4.8.6 | Apache-2.0, with upstream bundled notices | https://github.com/wppconnect-team/wa-js |
| ExcelJS | 4.4.0 | MIT, with upstream bundled notices | https://github.com/exceljs/exceljs |
| JSZip (build tooling) | 3.10.1 | MIT or GPL-3.0; used under MIT | https://github.com/Stuk/jszip |
| Playwright (tests) | 1.65.2 | Apache-2.0 | https://github.com/microsoft/playwright |

Generated `src/lib/wa-runtime.js` and `dist/vendor/` contain third-party code and are excluded from the source repository. The build creates a local wrapper around WA-JS to disable analytics, remote link preview services and device-name overrides before initialization. The upstream WA-JS bundle itself is unchanged and checked by SHA-256.

生成的 `src/lib/wa-runtime.js` 与 `dist/vendor/` 含第三方代码，不纳入源码仓库。构建会增加本地初始化包装，在运行前关闭分析统计、外部链接预览服务和设备名称覆盖；上游 WA-JS 文件保持原样并校验 SHA-256。

Distributed extension archives include the upstream license texts and bundled notices in `licenses/`, plus this file. This project is not affiliated with WhatsApp or Meta. Their names and trademarks belong to their respective owners.

分发的插件压缩包会在 `licenses/` 中包含上游授权与捆绑组件声明，并附上本文。项目与 WhatsApp 或 Meta 无官方关系，相关名称与商标归其权利人所有。
