'use strict';
/* =====================================================================
   Revenue analytics: past income (billed vs collected), future income
   (cheques by due date, invoices due, contract backlog), collection gap
   ===================================================================== */
const VZ = { s1: '#2a78d6', s2: '#eb6834', s3: '#1baf7a' };
const mKey = iso => { const j = isoToJ(iso); return j ? `${j.jy}/${pad(j.jm)}` : ''; };
function monthSeq(fromIso, n) { const out = []; let j = isoToJ(fromIso); let y = j.jy, m = j.jm; for (let i = 0; i < n; i++) { out.push({ k: `${y}/${pad(m)}`, label: i === 0 || m === 1 ? `${JMONTHS[m - 1]} ${String(y).slice(-2)}` : JMONTHS[m - 1], iso: jToIso(`${y}/${pad(m)}/01`) }); m++; if (m > 12) { m = 1; y++; } } return out; }
const monthsBack = n => { const j = isoToJ(todayIso()); let y = j.jy, m = j.jm - (n - 1); while (m < 1) { m += 12; y--; } return monthSeq(jToIso(`${y}/${pad(m)}/01`), n); };
const fmtShort = v => { const a = Math.abs(v); return a >= 1e9 ? (v / 1e9).toFixed(a >= 1e10 ? 0 : 1) + ' میلیارد' : a >= 1e6 ? Math.round(v / 1e6) + ' م' : fmtMoney(v); };
const recDate = r => r.method === 'cheque' && effective(r) ? (r.cheque.dueDate || r.date) : r.date;
function financeSeries() {
  const t = todayIso(), past = monthsBack(12), fut = monthSeq(todayIso(), 12), P = Object.fromEntries(past.map(x => [x.k, { billed: 0, coll: 0 }])), F = Object.fromEntries(fut.map(x => [x.k, { chq: 0, inv: 0, ctr: 0 }]));
  const cur = fut[0].k, last = fut[fut.length - 1].k, fk = iso => { const k = mKey(iso < t ? t : iso); return k > last ? null : k; };
  db.invoices.filter(v => v.kind === 'invoice' && v.status !== 'cancelled').forEach(v => { const k = mKey(v.date); if (P[k]) P[k].billed += calcInv(v).total; });
  db.receipts.filter(effective).forEach(r => { const k = mKey(recDate(r)); if (P[k]) P[k].coll += +r.amount; });
  db.receipts.filter(r => r.method === 'cheque' && !effective(r) && !deadCheque(r)).forEach(r => { const k = fk(r.cheque.dueDate || r.date); if (k) F[k].chq += +r.amount; });
  db.invoices.filter(v => v.kind === 'invoice' && v.status !== 'cancelled').forEach(v => { const p = invPayments(v); const open = Math.max(0, p.balance - p.pending); if (!open) return; const c = v.contractId && ctrById(v.contractId); const k = fk(v.due || addWorkdays(v.date, c ? +c.commercial.payDays || 10 : 10)); if (k) F[k].inv += open; });
  db.contracts.filter(c => ctrRecognised(c) && c.status !== 'closed').forEach(c => {
    let rest = contractAccount(c).unbilled; if (rest <= 0) return;
    (c.milestones || []).filter(x => x.due && !x.invoiceId).forEach(x => { const a = Math.min(rest, +x.amount || Math.round((+c.commercial.amount || 0) * (+x.pct || 0) / 100)); const k = fk(addWorkdays(x.due, +c.commercial.payDays || 10)); if (k && a) { F[k].ctr += a; rest -= a; } });
    if (rest <= 0) return; const end = ctrEnd(c); const months = fut.filter(m => !end || m.k <= mKey(end < t ? t : end)); const use = months.length ? months : [fut[0]];
    const per = rest / use.length; use.forEach(m => F[m.k].ctr += per);
  });
  return { past, fut, P, F, cur };
}
function barChart({ labels, series, stacked, h = 250, ttl = '' }) {
  const W = 760, L = 92, R = 10, T = 12, B = 34, n = labels.length, iw = W - L - R, ih = h - T - B;
  const tot = i => stacked ? sum(series, s => s.vals[i]) : Math.max(...series.map(s => s.vals[i]));
  const max = Math.max(1e6, ...labels.map((_, i) => tot(i))), step = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / step) * step;
  const y = v => T + ih - v / top * ih, gw = iw / n, bw = stacked ? Math.min(34, gw * .6) : Math.min(18, gw * .7 / series.length);
  let g = ''; for (let i = 0; i <= 4; i++) { const v = top * i / 4, yy = y(v); g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="currentColor" stroke-opacity=".12"/><text x="${L - 6}" y="${yy + 4}" text-anchor="end">${esc(fmtShort(v))}</text>`; }
  let bars = ''; labels.forEach((lb, i) => { const cx = L + gw * i + gw / 2; let acc = 0;
    series.forEach((s, si) => { const v = s.vals[i] || 0; if (!v) return; const x = stacked ? cx - bw / 2 : cx - (bw * series.length + 2 * (series.length - 1)) / 2 + si * (bw + 2); const y0 = stacked ? y(acc + v) : y(v), hh = Math.max(1, (stacked ? y(acc) : y(0)) - y0 - (stacked && acc ? 2 : 0));
      bars += `<rect x="${x.toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" rx="3" fill="${s.color}"><title>${esc(lb)} — ${esc(s.name)}: ${fmtMoney(v)} ${unit()}</title></rect>`; if (stacked) acc += v; });
    bars += `<text x="${cx}" y="${h - 14}" text-anchor="middle">${esc(lb)}</text>`; });
  return `<div class="legend">${series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div><svg class="chart" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(ttl)}">${g}<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="currentColor" stroke-opacity=".35"/>${bars}</svg>`;
}
function lineChart({ labels, vals, color, h = 200, name }) {
  const W = 760, L = 92, R = 10, T = 12, B = 34, iw = W - L - R, ih = h - T - B, n = labels.length;
  const mx = Math.max(1e6, ...vals), mn = Math.min(0, ...vals), step = Math.pow(10, Math.floor(Math.log10(Math.max(mx, -mn, 1)))), top = Math.ceil(mx / step) * step, bot = Math.floor(mn / step) * step;
  const y = v => T + ih - (v - bot) / ((top - bot) || 1) * ih, x = i => L + iw * (i + .5) / n;
  let g = ''; for (let i = 0; i <= 4; i++) { const v = bot + (top - bot) * i / 4; g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" stroke-opacity=".12"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${esc(fmtShort(v))}</text>`; }
  const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(name)}">${g}<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2"/>${vals.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${color}" stroke="var(--card,#fff)" stroke-width="2"><title>${esc(labels[i])}: ${fmtMoney(v)} ${unit()}</title></circle><text x="${x(i)}" y="${h - 14}" text-anchor="middle">${esc(labels[i])}</text>`).join('')}</svg>`;
}
function drawAnalytics(body) {
  const D = financeSeries(), t = todayIso();
  const billed = D.past.map(m => D.P[m.k].billed), coll = D.past.map(m => D.P[m.k].coll);
  let cumGap = 0; const gap = D.past.map((m, i) => (cumGap += billed[i] - coll[i]));
  const chq = D.fut.map(m => D.F[m.k].chq), inv = D.fut.map(m => D.F[m.k].inv), ctr = D.fut.map(m => D.F[m.k].ctr);
  const B = sum(billed), C = sum(coll), overdue = sum(db.invoices.filter(v => v.kind === 'invoice' && v.status !== 'cancelled').map(invPayments).filter(p => p.overdue), p => Math.max(0, p.balance));
  const backlog = sum(db.contracts.filter(c => ctrRecognised(c) && c.status !== 'closed'), c => contractAccount(c).unbilled);
  const tbl = (head, rows) => `<details class="mt"><summary class="sub">جدول داده‌ها</summary><table class="tbl mini"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((v, i) => `<td class="${i ? 'num' : ''}">${i ? fmtMoney(v) : esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></details>`;
  const cust = db.customers.map(cu => { const b = customerBalance(cu.id), inv2 = db.invoices.filter(v => v.customerId === cu.id && v.kind === 'invoice' && v.status !== 'cancelled').map(invPayments);
    return { cu, owe: b.balance, pend: b.pending, due: sum(inv2, p => Math.max(0, p.balance)), od: sum(inv2.filter(p => p.overdue), p => Math.max(0, p.balance)), unb: sum(db.contracts.filter(c => c.customerId === cu.id && ctrRecognised(c) && c.status !== 'closed'), c => contractAccount(c).unbilled) }; }).filter(x => x.owe || x.pend || x.due);
  body.innerHTML = `<div class="tiles">
    <div class="tile"><div class="v ltr">${fmtMoney(B)}</div><div class="l">صورت‌حساب‌شده ۱۲ ماه اخیر</div></div>
    <div class="tile"><div class="v ltr" style="color:var(--ok)">${fmtMoney(C)}</div><div class="l">وصول‌شده ۱۲ ماه اخیر · نرخ وصول ${B ? Math.round(C / B * 100) : 0}٪</div></div>
    <div class="tile bad"><div class="v ltr">${fmtMoney(B - C)}</div><div class="l">انحراف (وصول‌نشده) ۱۲ ماه · سررسید گذشته ${fmtMoney(overdue)}</div></div>
    <div class="tile warn"><div class="v ltr">${fmtMoney(sum(chq) + sum(inv) + sum(ctr))}</div><div class="l">درآمد پیش‌بینی ۱۲ ماه آینده</div></div>
    <div class="tile"><div class="v ltr">${fmtMoney(backlog)}</div><div class="l">مانده صورت‌حساب‌نشده قراردادها (Backlog)</div></div></div>
  <div class="two"><div class="card"><h3>درآمد گذشته — صورت‌حساب‌شده و وصول‌شده به تفکیک ماه</h3>${barChart({ labels: D.past.map(m => m.label), series: [{ name: 'صورت‌حساب‌شده', color: VZ.s2, vals: billed }, { name: 'وصول‌شده', color: VZ.s1, vals: coll }], ttl: 'درآمد گذشته' })}
    ${tbl(['ماه', 'صورت‌حساب‌شده', 'وصول‌شده', 'انحراف'], D.past.map((m, i) => [m.label, billed[i], coll[i], billed[i] - coll[i]]))}</div>
  <div class="card"><h3>درآمد آینده — سررسید چک‌ها، فاکتورها و قراردادها</h3>${barChart({ labels: D.fut.map(m => m.label), series: [{ name: 'چک‌های دریافتی (سررسید)', color: VZ.s1, vals: chq }, { name: 'فاکتورهای وصول‌نشده', color: VZ.s2, vals: inv }, { name: 'مانده قراردادها (مراحل / تا پایان قرارداد)', color: VZ.s3, vals: ctr }], stacked: true, ttl: 'درآمد آینده' })}
    ${tbl(['ماه', 'چک', 'فاکتور', 'قرارداد', 'جمع'], D.fut.map((m, i) => [m.label, chq[i], inv[i], ctr[i], chq[i] + inv[i] + ctr[i]]))}<div class="sub">سررسیدهای گذشته در ماه جاری منظور شده‌اند؛ مانده قرارداد پس از کسر مراحل دارای موعد، به‌طور مساوی تا پایان قرارداد توزیع می‌شود.</div></div></div>
  <div class="two"><div class="card"><h3>انحراف تجمعی درآمد وصول‌شده و نشده</h3>${lineChart({ labels: D.past.map(m => m.label), vals: gap, color: VZ.s2, name: 'مانده وصول‌نشده تجمعی' })}<div class="sub">صورت‌حساب‌شده منهای وصول‌شده، تجمعی از ۱۲ ماه قبل</div></div>
  <div class="card"><h3>مطالبات به تفکیک مشتری</h3>${cust.length ? `<table class="tbl mini"><thead><tr><th>مشتری</th><th>تراز</th><th>فاکتورهای باز</th><th>سررسید گذشته</th><th>چک در جریان</th><th>صورت‌حساب‌نشده</th></tr></thead><tbody>${cust.map(x => `<tr data-cu="${x.cu.id}" style="cursor:pointer"><td>${esc(x.cu.name)}</td><td class="num ${x.owe > 0 ? 'overdue' : ''}">${fmtMoney(-x.owe)}</td><td class="num">${fmtMoney(x.due)}</td><td class="num">${fmtMoney(x.od)}</td><td class="num">${fmtMoney(x.pend)}</td><td class="num">${fmtMoney(x.unb)}</td></tr>`).join('')}</tbody></table>` : '<div class="sub">—</div>'}</div></div>`;
  $$('[data-cu]', body).forEach(tr => tr.onclick = () => openCustomer(tr.dataset.cu, () => route()));
}
