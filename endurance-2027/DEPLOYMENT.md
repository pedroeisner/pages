# Endurance 2027 deployment and recovery

The repository ships a local demo with cloud sync disabled. Use synthetic data on the shared GitHub Pages origin. The live deployment requires your Google account, a dedicated GitHub Pages origin, and the private backup resources below.

## Live sync

The static app uses the Google Sheets API and the Google Identity Services OAuth token flow. Apps Script web apps introduce cross-origin sign-in and cookies between Pages and Google, which can fail in iPhone Safari and standalone PWAs. Apps Script is used only for scheduled backups. It has no public web deployment.

1. Serve only this app on a dedicated HTTPS origin, for example `https://training.example.com`, using a dedicated GitHub Pages site with a custom domain. Confirm other projects and unrelated scripts are absent from that origin. Copy the HTML, CSS, JavaScript, manifest and icons from this directory into that site’s deployment artifact. Do not deploy the test or backup scripts to the site.
2. In a Google Cloud project, enable **Google Sheets API**. Configure Google Auth Platform consent for your own account. For an External app in Testing, add your account as a test user. Create an OAuth client of type **Web application** and add the exact dedicated origin under **Authorized JavaScript origins**. The popup token flow requires no redirect URI or client secret in the browser.
3. Generate `cloud-config.js` for the deployed artifact using the browser OAuth client ID and origin. Keep the checked-in stub empty. Replace the sample values below in your deployment configuration.

   ```js
   globalThis.ENDURANCE_CLOUD = {
     appOrigin: "https://training.example.com",
     clientId: "REPLACE_WITH_WEB_CLIENT_ID.apps.googleusercontent.com"
   };
   ```

4. Load the dedicated site online and use **Conectar con Google**. Leave the sheet ID blank during initial setup to create a private, structured spreadsheet in your Drive. Keep its sharing setting **Restricted**. On each replacement device or browser, paste its sheet ID and sign in to the same Google account using the same OAuth client. The ID is the segment after `/spreadsheets/d/` in the Sheets URL. Preserve the client registration and the file ID in your private setup notes.
5. The app requests `openid` to bind an offline cache to the correct Google account and `drive.file` for access to the spreadsheet created by this OAuth client. An arbitrary existing sheet or Drive copy will require migration through JSON to an app-created workbook. If migrating from the shared Pages demo, export the JSON there and import it from the dedicated site. Keep the original export until successful sync and a verified backup.
6. On iPhone, test Google consent first in Safari and then in the installed app. Use Safari if the installed app cannot open or complete the OAuth popup. Safari and a Home Screen app may have distinct local storage. Confirm which copy holds pending records before switching. Access tokens are memory-only and generally expire after an hour. Reconnect after expiry or a cold start so queued changes can upload. Review **Pendientes** and **Última sincronización** before clearing storage or replacing a device.

The app persists the offline cache and pending changes together in localStorage and holds a Web Lock to prevent a second tab writing to the same cache. Disconnecting, losing the device, or clearing storage before a change syncs can lose that change. Export JSON if the queue cannot sync. A browser or OS can remove storage, and offline records are readable to someone with access to the unlocked browser profile. The dedicated origin isolates this app from other Pages projects.

## Spreadsheet editing

The workbook has Profile, Training Plan, Workouts, Nutrition, Recovery, Travel, Admin, Gear, and Settings tabs. Keep tab names, header order, and IDs intact. Edit values directly and use **Sincronizar ahora** to fetch them. For new manual rows assign a new stable text ID; use a unique UUID for Workouts, Nutrition, Recovery, and Travel. Enter dates as ISO dates, for example using the sheet’s plain text format. In Training Plan, use `base:YYYY-MM-DD` or `override:YYYY-MM-DD`. Use `archived=TRUE` to hide a workout while preserving history, and `removed=TRUE` for applicable plan, travel, or checklist rows. Keep the `profile` and `settings` singleton rows.

The app merges edits to different records and asks which version to keep when the same record changed on both devices. Before resolving a conflict, you can export the local copy and inspect both versions. Use a single editor when changing the same record. Sheets has no conditional cell write that excludes a human edit during the read/write window. Stable IDs and atomic metadata claims protect app retries from duplicate inserts. Deleting rows or changing IDs manually can remove history or interrupt sync. Keep the spreadsheet private when using it with ChatGPT, and authorize access to the file separately through Google Drive.

The coach UI opens saved schedules as-is. **More → Regenerar el plan futuro** applies the public reference schedule from tomorrow, retaining past sessions, workout history, and all custom overrides. The expanded record format is additive. Workouts can use `elevation_m` and `strength_sets` after `archived`, and Settings can use `race_deadlines` after `last_backup_at`. Older workbooks and backup files load with these fields empty. The first applicable cloud write adds missing headers without renaming or moving existing columns. Keep future private session details and travel in the linked workbook or offline app storage.

## Coach Review exports

From **Plan → Coach Review**, pick **Generar PDF** for a six-page A4 brief or **Generar Excel** for the dated plan, weekly volume, and review context. **Fecha y privacidad** controls optional profile details, experience, exact travel information, and recorded metrics. The effective scheduled workouts and their completion statuses remain in both exports. The same saved prescription produces the same plan version regardless of review date or privacy selections.

The app assembles both files locally, including when its offline app shell is available. A compatible device can open its share sheet. Other browsers download the file. The files contain the effective plan, so dated changes can identify when travel affected the schedule. Review exports before sharing and keep copies outside the public repository.

## Daily independent backups

1. Create a dedicated private Amazon S3 bucket with **Block Public Access**, **Versioning** and **Object Lock** enabled. Use a bucket name without dots. Configure default compliance retention of at least 95 days. For lifecycle expiry, allow at least 100 days for both current and noncurrent versions. Give the backup writer a bucket-prefix-scoped IAM identity with `s3:PutObject`, `s3:PutObjectRetention`, and `s3:GetObjectVersion` for `endurance/*`. Keep delete and public-sharing permissions out of that role. Keep a separate private recovery identity with list-version and read-version permissions.
2. Create a private Drive staging folder and a private standalone Apps Script project under the spreadsheet owner’s Google account. Copy `backups/Backup.gs` into the project. In Project Settings → Script Properties configure `SHEET_ID`, `TEMP_FOLDER_ID`, `S3_BUCKET`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY`. Keep script project editor access restricted because editors can read its properties. Scope and rotate the AWS credential. Keep backup data and credentials out of Git, the deployed bundle, and chat.
3. Set the Apps Script project time zone. Run `installDailyBackup` manually and approve its Google permissions. It makes an immediate backup and creates a daily trigger around 03:00. The job snapshots the workbook, uploads a private versioned JSON object with a 95-day compliance lock, reads that exact version back, and verifies its SHA-256 before writing a success timestamp to Settings. Enable Apps Script failure notifications. Check that the app’s last external backup advances and that S3 shows the expected retention, checksum and version ID.
4. Run a restore drill on a blank isolated deployment or browser profile. Download the exact private object version from S3, create a new app-owned test workbook, and use **Importar backup**. Check profile, base plan and overrides, workout counts including archived rows, nutrition and recovery, travel, and both checklists. Reconnect in a fresh browser and compare again. Switch the backup job’s source ID only after verifying production recovery. Keep the old workbook and its backups intact.

App JSON exports contain all app records, including pending local changes and archived workouts. Backup imports merge by ID on the cloud deployment and preserve existing log records. Use a fresh workbook for an exact restoration. The automatic backup includes already synchronized records. Downloaded JSON is private plaintext, so store exports in an encrypted location you control.

## Release verification

Run `node endurance-2027/smoke.cjs` and `node endurance-2027/sheets-smoke.cjs` with Playwright and Chromium available. The latter uses a synthetic Sheets/OAuth fixture. Run `node endurance-2027/backups/smoke.cjs` to verify backup control flow and failure handling with service doubles. Before storing real records, repeat offline entry, duplicate check, browser deletion, device replacement, and restore against the configured test workbook and actual private bucket. Also test updates to the PWA cache and confirm OAuth on the physical iPhone. Treat deployment and backup as pending until those checks pass.
