# Writing a TAPIK One module

Read `server/kernel.js`, `server/modules/a4.js`, `web/modules/a4.js`, `test/a4.test.js` and `test/helper.js` first; copy their shape.

## Rules
- Node 22 built-ins only (`node:sqlite`, `crypto`, `https`, `net`, `tls`, `zlib`…). No npm, no build step. Browser code is plain ES2020 run by the shell (`window.UI`).
- One module = `server/modules/<key>.js` + `web/modules/<key>.js` + `test/<key>.test.js` + `docs/modules/<key>.md`. Keys are lowercase catalog codes (`a2`, `d5`…). Tables are prefixed `<key>_`. Never edit another module's files or the kernel/shell (`server/main.js`, `kernel.js`, `auth.js`, `db.js`, `web/app.js`, `test/helper.js`) unless your brief says so.
- Every table with business data has `company_id`; every query filters by `k.company(ctx)`. Check ids belong to the company before use.
- Declare permissions in `perms` (`area.read`, `area.write`, `area.approve`…), use them on routes. Admin (`*`) passes all.
- Validate every input with `k.V`. Money is integer Rial (`V.money`). Dates are ISO `YYYY-MM-DD`; the UI shows Jalali (`UI.jd`, `Jalali` lib in `web/lib/jalali.js`, also `k.Jalali` on the server).
- Writes go inside `k.tx(() => …)` (synchronous only) and call `k.audit(ctx, action, entity)`.
- Work for a person goes to the unified inbox with `k.inbox(company, person, kind, ref, title, {due, from})` and is closed with `k.closeInbox(kind, ref)`. `ref` is `<key>:<id>[:sub]` so the inbox opens `#/<key>/<id>`. Use `k.notify` for FYI messages. Numbers come from `k.next(company, '<key>.<series>')`.
- Files: the client uploads with `UI.upload(file)` (→ `/api/files`, returns id); store the id; register `k.fileGuards.push((ctx, f) => …)` so people allowed to see your record can download its files.
- UI text is Persian, short, consistent. Always `UI.esc()` user text in HTML.
- External systems (◆ in the catalog: SMS gateway, Bale bot, Moadian, Sayad, bank files, MikroTik, Issabel, AI providers, attendance devices, Exchange/LDAP…): implement the real protocol client with configurable endpoint/credentials stored via `k.setSetting`, and test it against a fake local server in the test. Never claim it was verified against the live service.
- Do not invent law numbers or rates: legal parameters (tax brackets, insurance rates, minimum wage…) are settings the user enters each year, with the current values as editable defaults only where you are sure.

## Cross-module events (`k.emit` / `k.on`)
- `acct.post` `{companyId, date, ref, desc, lines:[{account, debit, credit, party?, project?, costCenter?}]}` — any module that creates a financial effect emits this; D5 turns it into a voucher (accounts are codes from D5's chart; unknown codes produce a draft voucher for review).
- `notification` and `inbox.created` — emitted by the kernel; A6 delivers them to channels.
- Other events are named `<key>.<event>`; list what you emit and listen to in your `docs/modules/<key>.md`.
- Optional services from other modules are reached with `k.module('<key>')` and must be guarded (`if (k.module('e1'))`), since installs can omit modules.

## Done means
- Each catalog option of the module (see `/mnt/project-files/proposal/src-needs-v2/data.js`) is implemented, or listed in `docs/modules/<key>.md` as partial/not done with the reason. Be honest; no empty promises.
- `node --check` on every file, `node --test one/test/*.test.js` passes, tests cover permissions, company isolation and the main flow.
