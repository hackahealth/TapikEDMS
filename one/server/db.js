'use strict';
// SPDX-License-Identifier: Apache-2.0
// SQLite (node:sqlite, built in) with forward-only migrations. No npm packages.
const { DatabaseSync } = require('node:sqlite');
const MIGRATIONS = [
`CREATE TABLE company(id INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE org_unit(id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES company(id), parent_id INTEGER REFERENCES org_unit(id), name TEXT NOT NULL);
 CREATE TABLE person(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT, mobile TEXT, active INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE user(id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES person(id), username TEXT UNIQUE NOT NULL, pass_hash TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE role(id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL, name TEXT NOT NULL, perms TEXT NOT NULL);
 CREATE TABLE assignment(id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES person(id), company_id INTEGER NOT NULL REFERENCES company(id), role_id INTEGER NOT NULL REFERENCES role(id), unit_id INTEGER REFERENCES org_unit(id));
 CREATE UNIQUE INDEX assignment_uq ON assignment(person_id, company_id, role_id, IFNULL(unit_id, 0));
 CREATE TABLE session(id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES user(id), csrf TEXT NOT NULL, expires INTEGER NOT NULL);
 CREATE TABLE audit(seq INTEGER PRIMARY KEY, ts INTEGER NOT NULL, actor TEXT, action TEXT NOT NULL, entity TEXT, detail TEXT, prev TEXT NOT NULL, hash TEXT NOT NULL);`
];
function open(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  const v = db.prepare('PRAGMA user_version').get().user_version;
  for (let i = v; i < MIGRATIONS.length; i++) { db.exec('BEGIN'); db.exec(MIGRATIONS[i]); db.exec('PRAGMA user_version=' + (i + 1)); db.exec('COMMIT'); }
  return db;
}
module.exports = { open };
