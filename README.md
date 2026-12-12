# Spendbook
Expense tracker that reads bank and credit card statements (CSV, Excel or PDF) on your phone and sorts the spending into categories.
Open `index.html` through GitHub Pages and use Add to Home Screen. Statements are read in the browser and never uploaded.

- `logic.js`: statement reading, balance check, duplicates, payee names, categories (no page code, testable in Node)
- `lib/`: pdf.js 3.11.174 and SheetJS 0.18.5, both Apache-2.0 (see `lib/LICENSES.md`)

Run the logic tests with `node tests/logic.test.js`.
