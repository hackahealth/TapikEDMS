# CLAUDE.md — working notes for this repository

TAPIK Online: document control (DCC), contracts, finance and customer portal for TAPIK (an engineering / third-party inspection / QC company in Iran). UI language is **Persian (RTL)**, dates are **Jalali** in the UI and ISO `YYYY-MM-DD` (Gregorian) in data. Users are non-developers: keep UI text Persian, concise, and consistent with existing wording.

## Hard constraints
- **No dependencies.** Server uses only Node built-ins (http, fs, crypto, vm, zlib, net, tls, child_process). No npm packages, no build step, no frameworks. Browser code is plain ES2020 scripts loaded with `<script>` tags (no modules, no bundler). The only vendored lib is `app/js/vendor/exceljs.min.js` (lazy-loaded via `xlLoad()`).
- Must keep working on: Windows one-click (`START-Windows.bat`), Ubuntu VPS behind nginx (`deploy/`), Docker.
- Never commit `data/` or `Archive/` contents (customer data, password hashes, SMTP password).
- `app/js/ts-data.js` is generated — edit `tools/build_ts.py`, then run `python3 tools/build_ts.py` (needs python-docx, pdfplumber).

## Run & test
```bash
node server/server.js                      # port 8765; env PORT, HOST, TAPIK_DATA, ADMIN_PASSWORD
bash tests/e2e/run.sh                      # Playwright e2e (python), each test on a fresh copy, port 8800, admin/Admin#12345
node --check app/js/<file>.js              # quick syntax check after edits (no linter configured)
```
After any change, run `node --check` on edited files and at least the relevant e2e test. Tests print `ERRORS [...]` collected from page errors — must be empty.

## Architecture
- **One shared engine, two runtimes.** `app/js/*.js` are browser scripts; the server ALSO loads core.js, kinds.js, qc-data.js, dcc.js, finance.js, contracts.js, qc.js, tests.js, design.js, tasks.js into a `vm` context (with DOM stubs) and calls their functions through `E('name')`. So: top-level code in these files must not touch the DOM at load time; only define functions/constants. Functions used by the server must not use DOM.
- **Data = one JSON document** (`data/db.json`), whole-document save. Staff client holds `db` in memory and `persist()` POSTs the full db with header `X-Base-Rev`; server answers 409 on revision conflict and the client reloads (`reloadDb`). Daily backups in `data/backups`.
- **`migrate(d)`** (core.js) normalises/upgrades any loaded db (adds new fields with defaults) and calls `applyKindSettings`. When you add a field, default it in `migrate` and in `newContract` (qc-data.js).
- **Customers never get the full db.** `buildView(user)` in server.js returns a filtered projection with the same shape (`projectContract` strips by permission). Customers change data only through `ACTIONS` (`POST /api/portal/action`), each gated by `ACTION_PERMS`. File access for customers is checked by `customerFileAllowed`. Any new customer-visible data needs: projection in `buildView`, permission in `ACTION_PERMS`, file rule if it has files.
- **Customer permissions** (`userPerms`, kinds.js): `tech, docs, req, contract, fin, approve`. Enforce on the server; the portal only hides UI.
- **Security:** scrypt passwords, HttpOnly cookie `tapik_sid`, CSRF header `X-TAPIK: 1` required for non-GET, login rate limit, archive path traversal check in `archivePath`.
- **Files** live under the archive root: `PRJ/TYP/DocNo/Rxx/…`; never overwritten; deletes move to `_Trash`. Portal uploads go to a staging folder and are moved by `adoptFiles`.
- **Email:** `server/mailer.js` (SMTP), queued in `queueMail`; client triggers customer mails with `notifyCustomer(c, perm, subject, text)` and user mails with `notifyUser`. Portal actions mail staff automatically via `activity()`.

## File map (app/js)
| file | content |
|---|---|
| core.js | utils, Jalali calendar, money/number format, `api`, `persist`, numbering (`renderNo`, `nextNumber`, client numbering `nextClientNumber/assignClientNo`), `createDoc`, defaults, `migrate`, modal/form helpers (`fld`, `inp`, `sel`, `jdInp`, `vOf`, `jOf`…), `printPage` |
| kinds.js | `CONTRACT_KINDS` (+ editable overrides `applyKindSettings`, `kindObligations`), pricing models, portal permissions, requests tab, docs tab, milestones, activity |
| qc-data.js | QC contract data (ITP, CL checklists, obligations, forms), `newContract`, seed contract |
| dcc.js | document list, document modal, revisions, reviews, transmittals |
| finance.js | invoices, receipts, cheques, customer ledger (`ledgerLines`, `customerBalance`, `contractAccount` — contract amount is a receivable from contract start) |
| fin-charts.js | revenue analytics + small SVG chart helpers |
| contracts.js | contract list/workspace tabs, info, obligations, deadlines (`ctrDeadlines`) |
| qc.js / qc-print.js | QC forms and their prints |
| tests.js | test-sheet engine (templates = `TS_TPL` + user templates in `settings.tsUser`), PM plan |
| design.js | MDR (Excel import with column mapping), CBS, pricing valuation (`mdrValue`, `mdrProgress`), timesheet, interim payment certificates (IPC) + Excel, DRQ negotiation |
| admin.js | settings editors for contract kinds and templates, contract text/print, contract-file analyzer |
| tasks.js | task manager (staff) + unified items (tasks, requests, RFIs) |
| settings.js | dashboard, settings tabs, users & permissions, SMTP |
| main.js | boot & navigation |
| portal/portal.js | customer portal UI (uses the shared engine read-only + `act()` for changes) |

## Conventions
- Views: `addView(key, label, renderFn)`; routing is hash-based (`#ctr/<id>/<tab>`, `#set/<tab>`); `route()` re-renders.
- Contract workspace tabs are wired in `renderWorkspace` (contracts.js); portal tabs in `pContract` (portal.js).
- Money is integer Rial; format with `fmtMoney`, parse with `parseMoney`. Dates: store ISO, show `jStr(iso)`, read inputs with `jOf(id)` (returns `null` on invalid, `''` on empty).
- Always `esc()` user text in HTML templates.
- Prints: build HTML and call `printPage(title, html, {code, landscape})`.
- Keep changes surgical; the code style is compact one-line template strings — follow it.
