# WA Batch

English | [简体中文](README.zh-CN.md)

A local-first Chrome side-panel extension for WhatsApp Web. Import contacts from Excel, compose personalized messages, attach files, and manage a resumable queue with a submission log. Switch between **English and Simplified Chinese** without changing your messages or contacts.

![English interface](docs/screenshots/contacts-en.png)

## Features

- Import `.xlsx` and `.csv`; deduplicate phone numbers and report invalid rows.
- Export selected contacts using the same columns accepted by the importer.
- Use `{{name}}`, `{{phone}}`, and custom spreadsheet columns in messages.
- Save reusable templates, override messages per contact, and use `[[Hi|Hello]]` alternatives.
- Attach images, videos, or documents; optionally send media as documents.
- Track progress, pause or cancel activities, review history, and export submission logs.
- Browse compact recipient logs with internal scrolling and a fixed header; refreshes preserve your position.
- Keep navigation and primary actions in reach; message editing and preview use a vertical layout at every width.
- Fold contact lists, activity history and recipient logs. Recipient logs start collapsed and retain their state during refresh.
- Configure random intervals, daily limits, and batch breaks.
- Persist drafts, contacts, files, and history in the browser. No hosted backend, analytics, or cloud sync.
- Skip a contact after an explicit submission error and continue the queue, even after consecutive contact errors.
- Keep uncertain outcomes marked for manual review without resending them; continue with other contacts.

## Install

1. Download the extension ZIP from [Releases](https://github.com/yyyyh94/wa-batch-chrome/releases) and extract it to a permanent folder. The GitHub **Download ZIP** source archive is not a ready-to-load extension.
2. Open `chrome://extensions/`, enable **Developer mode**, and choose **Load unpacked**.
3. Select the folder directly containing `manifest.json`.
4. Open [WhatsApp Web](https://web.whatsapp.com/), sign in yourself, and click the WA Batch toolbar icon.
5. Choose **English** or **中文** in the side panel. Click **Check**; the first initialization may take a few seconds.

Requires Chrome 116+. This project is distributed for developer-mode installation and is not listed in the Chrome Web Store.

To update, replace files in the **same extension folder**, click **Reload** in Chrome's extensions page, then refresh WhatsApp Web. Do not uninstall if you want to retain local data.

## Use

1. Set your default country code in **Settings**, without `+`. Leave it blank if every number already includes its country code.
2. Download the contact template and import your list. Select recipients with the left-hand checkboxes or **Select all filtered results**.
3. In **Messages**, enter an activity name and text, add files, and preview several recipients.
4. Click **Create activity**. This saves a paused activity; it does not send immediately.
5. Review the frozen messages in **Queue** and start manually. Keep Chrome and WhatsApp Web open and connected.

Closing the side panel does not pause a running queue. Use **Pause** or **Cancel activity**.

### Contact format

| Column | Meaning |
| --- | --- |
| `phone` | Required. Prefer `+` followed by country code and number, stored as text. |
| `name` | Optional; referenced as `{{name}}`. |
| `message` | Optional per-contact override, with the same template syntax. |
| Any custom column, e.g. `company` | Preserved on export; referenced as `{{company}}`. Headers are normalized to lowercase. |

Export selected contacts, or the entire list when none are selected. Exported `.xlsx` and CSV files can be reimported. Old `opt_in` columns are accepted and ignored; recipient inclusion depends only on selection.

Import limits: 10 MB, 10,000 rows, 100 columns. Excel uses the first worksheet. Convert `.xls` to `.xlsx` first. Scientific-notation phone numbers and formula cells are rejected. CSV supports UTF-8 and GB18030. CSV export escapes formula-like values; the importer restores them. Excel exports all cells as text.

**Read WhatsApp contacts** reads saved contacts with visible phone numbers only. It skips unresolvable internal LIDs and does not scrape group members or enumerate unknown numbers.

### Message and attachment behavior

- `{{name}}`, `{{phone}}`, and custom columns are variables. Missing or empty variables block activity creation.
- `[[Hi|Hello]]` selects one alternative. Nested alternatives are not supported.
- Alternatives are fixed when the activity is created. The editor preview is illustrative; the queue shows the actual frozen text.
- A nonempty `message` column overrides the shared template. Maximum expanded message length: 10,000 characters.
- Up to 5 files per activity, 10 MB each and 20 MB combined. These are conservative extension limits.
- Each contact receives text first, then attachments in order. Media formats remain subject to WhatsApp's support.

### Queue and status

Defaults: 45–90 seconds between contacts, 50 attempts per day, and a 300-second break after every 10 successful contacts. Daily attempts are shared across activities in the configured time zone, including failed and uncertain attempts.

Chrome scheduling may be delayed. Sleeping or closing Chrome suspends work; it does not produce catch-up bursts. A contact-level error is marked failed and skipped while later contacts continue. Pause waits for the current contact to finish. Cancel skips queued contacts. Failed contacts are not retried automatically.

Activities bind to the sending account used on first start. Account changes pause the queue. Interrupted or partial submissions become **Needs review**; later contacts can continue, but the uncertain contact is never automatically retried. Check the actual chat and mark the result or skip it. Neither review action sends a message.

**Submitted means that WhatsApp returned a message ID. It does not confirm delivery or read status.**

## Development

Use Node.js 22 or newer:

```sh
npm ci --ignore-scripts
npm test
npm run build
npm run check
npm run package
```

- `src/`: extension UI, service worker, and queue logic.
- `src/lib/translations.js`: English catalog keyed by stable Chinese source strings.
- `tools/`: runtime generation, build, validation, and ZIP packaging.
- `tests/`: logic and isolated browser tests.
- `dist/`: generated unpacked extension.
- `release/`: generated ZIP and SHA-256 checksum.

Generated dependencies are not committed. `npm test` and the build regenerate the pinned WA-JS wrapper with a checksum check. The build bundles dependencies locally; the extension does not fetch remote executable code.

See [CONTRIBUTING.md](CONTRIBUTING.md) for browser-test setup and [docs/testing.md](docs/testing.md) for validation scope.

## Privacy and compatibility

Contacts, message text, attachments, templates, and activity records stay in the extension's IndexedDB on the current device. They are not encrypted by this extension. Uninstalling removes local data, so export anything you need first. See [SECURITY.md](SECURITY.md) for reporting issues without publishing private data.

This project uses an **unofficial WhatsApp Web adapter** and is not affiliated with WhatsApp or Meta. Upstream web changes can break compatibility. Use messaging only with recipients who expect it; timing controls do not guarantee account safety.

Automated tests use local mock pages with external HTTP and WebSocket connections blocked. They do not log into real WhatsApp accounts or send real messages. Live delivery, read receipts, current WhatsApp compatibility, and real media upload are not established by these tests.

## License

Original WA Batch code: [MIT](LICENSE). Third-party components retain their own licenses. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); distributed packages include license texts and bundled notices.
