'use strict';
/* Minimal SMTP client (no dependencies): SMTPS (465) or STARTTLS (587/25), AUTH LOGIN / PLAIN, UTF-8 multipart mail */
const net = require('net'), tls = require('tls'), os = require('os'), crypto = require('crypto');

const b64 = s => Buffer.from(String(s), 'utf8').toString('base64');
const encWord = s => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`;
const wrap = s => s.replace(/.{1,76}/g, '$&\r\n');
const addr = a => { const m = /^(.*)<(.+@.+)>\s*$/.exec(a); return m ? { name: m[1].trim().replace(/^"|"$/g, ''), email: m[2].trim() } : { name: '', email: String(a).trim() }; };
const fmtAddr = a => { const x = addr(a); return x.name ? `${encWord(x.name)} <${x.email}>` : x.email; };

function build({ from, to, subject, text, html, replyTo }) {
  const bnd = 'b_' + crypto.randomBytes(12).toString('hex'), host = (addr(from).email.split('@')[1] || 'localhost');
  const h = [`From: ${fmtAddr(from)}`, `To: ${to.map(fmtAddr).join(', ')}`, `Subject: ${encWord(subject || '')}`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomBytes(10).toString('hex')}@${host}>`, 'MIME-Version: 1.0', ...(replyTo ? [`Reply-To: ${fmtAddr(replyTo)}`] : []),
    `Content-Type: multipart/alternative; boundary="${bnd}"`];
  const part = (type, body) => `--${bnd}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64(body))}`;
  return `${h.join('\r\n')}\r\n\r\n${part('text/plain', text || '')}${part('text/html', html || `<div dir="rtl" style="font-family:Tahoma,Arial;white-space:pre-wrap">${String(text || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</div>`)}--${bnd}--\r\n`;
}

function session(sock) {
  let buf = '', waiting = null, lines = [], closedErr = null; const pending = [];
  const feed = d => { buf += d.toString('utf8'); let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); lines.push(l); if (/^\d{3} /.test(l) || /^\d{3}$/.test(l)) { const all = lines; lines = []; if (waiting) { const w = waiting; waiting = null; w.ok(all); } else pending.push(all); } } };
  const onErr = e => { closedErr = e; if (waiting) { const w = waiting; waiting = null; w.no(e); } };
  const attach = s => { s.on('data', feed); s.on('error', onErr); s.on('close', () => onErr(new Error('SMTP connection closed'))); };
  attach(sock);
  const read = () => new Promise((ok, no) => { if (pending.length) return ok(pending.shift()); if (closedErr) return no(closedErr); waiting = { ok, no }; });
  return {
    get sock() { return sock; },
    read,
    async cmd(line, expect) {
      if (line != null) sock.write(line + '\r\n');
      const r = await read(); const code = +r[r.length - 1].slice(0, 3);
      if (expect && !expect.includes(code)) { const e = new Error(`SMTP ${code}: ${r.join(' | ')}${line && /^AUTH|^[A-Za-z0-9+/=]{8,}$/.test(line) ? '' : line ? ' (after ' + line.split(' ')[0] + ')' : ''}`); e.code = code; throw e; }
      return { code, lines: r };
    },
    upgrade(host, rejectUnauthorized) {
      return new Promise((ok, no) => { sock.removeAllListeners('data'); sock.removeAllListeners('error'); sock.removeAllListeners('close');
        const t = tls.connect({ socket: sock, servername: host, rejectUnauthorized }, () => { sock = t; attach(t); ok(); }); t.once('error', no); });
    },
    end() { try { sock.end(); } catch {} },
  };
}

async function sendMail(cfg, msg) {
  if (!cfg || !cfg.host) throw new Error('SMTP تنظیم نشده است');
  const to = (Array.isArray(msg.to) ? msg.to : String(msg.to).split(/[,;]/)).map(s => s.trim()).filter(Boolean);
  if (!to.length) throw new Error('گیرنده ندارد');
  const port = +cfg.port || (cfg.secure ? 465 : 587), secure = cfg.secure === true || cfg.secure === 'ssl' || port === 465;
  const rejectUnauthorized = cfg.allowSelfSigned ? false : true, timeout = (+cfg.timeoutSec || 20) * 1000;
  const sock = await new Promise((ok, no) => {
    const s = secure ? tls.connect({ host: cfg.host, port, servername: cfg.host, rejectUnauthorized }, () => ok(s)) : net.connect({ host: cfg.host, port }, () => ok(s));
    s.setTimeout(timeout, () => { s.destroy(new Error('SMTP timeout')); }); s.once('error', no);
  });
  const S = session(sock), me = (cfg.heloName || os.hostname() || 'localhost').replace(/[^a-z0-9.-]/gi, '') || 'localhost';
  try {
    await S.cmd(null, [220]);
    let ehlo = await S.cmd('EHLO ' + me, [250]);
    const has = k => ehlo.lines.some(l => l.slice(4).toUpperCase().startsWith(k));
    if (!secure && has('STARTTLS') && cfg.starttls !== false) { await S.cmd('STARTTLS', [220]); await S.upgrade(cfg.host, rejectUnauthorized); ehlo = await S.cmd('EHLO ' + me, [250]); }
    else if (!secure && cfg.requireTls) throw new Error('سرور STARTTLS پشتیبانی نمی‌کند');
    if (cfg.user) {
      const auth = (ehlo.lines.find(l => /AUTH/i.test(l)) || '').toUpperCase();
      if (auth.includes('PLAIN') && !auth.includes('LOGIN')) await S.cmd('AUTH PLAIN ' + Buffer.from(`\0${cfg.user}\0${cfg.pass || ''}`).toString('base64'), [235]);
      else { await S.cmd('AUTH LOGIN', [334]); await S.cmd(b64(cfg.user), [334]); await S.cmd(b64(cfg.pass || ''), [235]); }
    }
    const from = cfg.fromName ? `${cfg.fromName} <${cfg.from || cfg.user}>` : (cfg.from || cfg.user);
    await S.cmd(`MAIL FROM:<${addr(from).email}>`, [250]);
    for (const r of to) await S.cmd(`RCPT TO:<${addr(r).email}>`, [250, 251]);
    await S.cmd('DATA', [354]);
    const body = build({ ...msg, from, to }).replace(/\r\n\./g, '\r\n..');
    await S.cmd(body + '\r\n.', [250]);
    await S.cmd('QUIT', [221]).catch(() => {});
    return { ok: true, to };
  } finally { S.end(); }
}
module.exports = { sendMail, build };
