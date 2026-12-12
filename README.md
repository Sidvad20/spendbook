# Spendbook
Expense tracker that reads bank and credit card statements (CSV, Excel or PDF) on your phone and sorts the spending into categories.
Open `index.html` through GitHub Pages and use Add to Home Screen. Statements are read in the browser and never uploaded.

- `logic.js`: statement reading, balance check, duplicates, payee names, categories, budgets, recurring payments, insights, encrypted backups and sync merging (no page code, testable in Node)
- `lib/`: pdf.js 3.11.174 and SheetJS 0.18.5, both Apache-2.0 (see `lib/LICENSES.md`)

Run the tests with `node tests/logic.test.js && node tests/plan.test.js`.

## Google Drive sync (optional)
Sync keeps phones in step through a hidden app folder in your own Google Drive (`drive.appdata` scope, file `spendbook-sync.v1.json`), encrypted with a passphrase. There is no server. It needs a Google OAuth client ID:

1. In Google Cloud Console, create a project, enable the Google Drive API, and set up the OAuth consent screen (External; add yourself as a test user).
2. Create credentials, OAuth client ID, type Web application. Add `https://sidvad20.github.io` under Authorized JavaScript origins.
3. The client ID for sidvad20.github.io is built in (`DEFAULT_CLIENT_ID` in `index.html`). A different one can be entered under More, Sync with Google Drive, Google client ID.

The same client ID can serve other apps on the same origin; each app uses its own file name in the shared app folder.
