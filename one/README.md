# TAPIK One (v2) — core

Identity, companies, org units, people, roles (one person can hold several roles in several companies) and a hash-chained audit log. Node 22+, built-ins only (`node:sqlite`), no npm.

```bash
node one/server/main.js                 # :8770, data in one/data (env TAPIK_DATA, PORT, HOST, ADMIN_PASSWORD)
node --test one/test/core.test.js
```

First run creates user `admin`; its password is in `INITIAL-ADMIN-PASSWORD.txt` in the data folder (change forced at first login). All non-GET requests need header `X-TAPIK: 1` and `X-CSRF`; the active company goes in `X-Company`.
