'use strict';
// SPDX-License-Identifier: Apache-2.0
// A4 Meetings and resolutions: agenda, attendees, minutes, resolutions with owner and due date, follow-up in the inbox.
module.exports = {
  key: 'a4', name: 'جلسات و مصوبات',
  perms: { 'meetings.read': 'مشاهده جلسات', 'meetings.write': 'ثبت جلسه و مصوبه' },
  migrations: [`
    CREATE TABLE a4_meeting(id INTEGER PRIMARY KEY, company_id INTEGER NOT NULL, no INTEGER NOT NULL, title TEXT NOT NULL, date TEXT NOT NULL, place TEXT, agenda TEXT, minutes TEXT, status TEXT NOT NULL DEFAULT 'planned', chair INTEGER, created_by INTEGER NOT NULL, UNIQUE(company_id, no));
    CREATE TABLE a4_attendee(meeting_id INTEGER NOT NULL REFERENCES a4_meeting(id), person_id INTEGER NOT NULL REFERENCES person(id), present INTEGER, PRIMARY KEY(meeting_id, person_id));
    CREATE TABLE a4_resolution(id INTEGER PRIMARY KEY, meeting_id INTEGER NOT NULL REFERENCES a4_meeting(id), text TEXT NOT NULL, owner INTEGER NOT NULL REFERENCES person(id), due TEXT, status TEXT NOT NULL DEFAULT 'open', result TEXT, closed INTEGER);`],
  setup(k) {
    const { db, V } = k;
    const get = (c, id) => db.prepare('SELECT * FROM a4_meeting WHERE id=? AND company_id=?').get(id, c) || k.fail(404, 'not_found');
    k.route('GET', '/api/a4/meetings', 'meetings.read', ctx => db.prepare('SELECT * FROM a4_meeting WHERE company_id=? ORDER BY date DESC, id DESC').all(k.company(ctx)));
    k.route('GET', '/api/a4/meetings/:id', 'meetings.read', ctx => {
      const m = get(k.company(ctx), V.int(ctx.params.id));
      return { ...m, attendees: db.prepare('SELECT a.*, p.name FROM a4_attendee a JOIN person p ON p.id=a.person_id WHERE meeting_id=?').all(m.id), resolutions: db.prepare('SELECT r.*, p.name owner_name FROM a4_resolution r JOIN person p ON p.id=r.owner WHERE meeting_id=? ORDER BY id').all(m.id) };
    });
    k.route('POST', '/api/a4/meetings', 'meetings.write', ctx => k.tx(() => {
      const c = k.company(ctx), b = ctx.b, no = k.next(c, 'a4.meeting');
      const id = Number(db.prepare('INSERT INTO a4_meeting(company_id,no,title,date,place,agenda,chair,created_by) VALUES(?,?,?,?,?,?,?,?)').run(c, no, V.str(b.title), V.date(b.date), V.str(b.place, 200, true), V.text(b.agenda), V.int(b.chair, true), ctx.s.person_id).lastInsertRowid);
      for (const p of b.attendees || []) { db.prepare('INSERT INTO a4_attendee(meeting_id,person_id) VALUES(?,?)').run(id, V.int(p)); k.notify(c, V.int(p), 'دعوت به جلسه: ' + b.title, { link: '#/a4/' + id, body: k.Jalali.fmt(b.date) }); }
      k.audit(ctx, 'a4.meeting.create', 'a4_meeting:' + id); return { id, no };
    }));
    k.route('POST', '/api/a4/meetings/:id/minutes', 'meetings.write', ctx => k.tx(() => {
      const c = k.company(ctx), m = get(c, V.int(ctx.params.id));
      db.prepare("UPDATE a4_meeting SET minutes=?, status='held' WHERE id=?").run(V.text(ctx.b.minutes, 100000), m.id);
      for (const p of ctx.b.present || []) db.prepare('UPDATE a4_attendee SET present=1 WHERE meeting_id=? AND person_id=?').run(m.id, V.int(p));
      k.audit(ctx, 'a4.minutes', 'a4_meeting:' + m.id);
    }));
    k.route('POST', '/api/a4/meetings/:id/resolutions', 'meetings.write', ctx => k.tx(() => {
      const c = k.company(ctx), m = get(c, V.int(ctx.params.id)), owner = V.int(ctx.b.owner), text = V.str(ctx.b.text, 2000);
      const id = Number(db.prepare('INSERT INTO a4_resolution(meeting_id,text,owner,due) VALUES(?,?,?,?)').run(m.id, text, owner, V.date(ctx.b.due, true)).lastInsertRowid);
      k.inbox(c, owner, 'a4.resolution', 'a4:' + m.id + ':' + id, 'مصوبه: ' + text.slice(0, 80), { due: ctx.b.due, from: ctx.s.person_id });
      k.audit(ctx, 'a4.resolution.create', 'a4_resolution:' + id); return { id };
    }));
    // The owner (or a meetings writer) reports the result; this closes the inbox item.
    k.route('POST', '/api/a4/resolutions/:id/close', null, ctx => k.tx(() => {
      const c = k.company(ctx), r = db.prepare('SELECT r.* FROM a4_resolution r JOIN a4_meeting m ON m.id=r.meeting_id WHERE r.id=? AND m.company_id=?').get(V.int(ctx.params.id), c) || k.fail(404, 'not_found');
      if (r.owner !== ctx.s.person_id && !k.personsWithPerm(c, 'meetings.write').includes(ctx.s.person_id)) k.fail(403, 'forbidden');
      db.prepare("UPDATE a4_resolution SET status='done', result=?, closed=? WHERE id=?").run(V.text(ctx.b.result), Date.now(), r.id);
      k.closeInbox('a4.resolution', 'a4:' + r.meeting_id + ':' + r.id);
      k.audit(ctx, 'a4.resolution.close', 'a4_resolution:' + r.id);
    }));
    // Overdue open resolutions, for dashboards (E2).
    k.route('GET', '/api/a4/overdue', 'meetings.read', ctx => db.prepare("SELECT r.*, m.title FROM a4_resolution r JOIN a4_meeting m ON m.id=r.meeting_id WHERE m.company_id=? AND r.status='open' AND r.due < ?").all(k.company(ctx), k.today()));
  },
};
