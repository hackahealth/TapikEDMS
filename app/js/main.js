'use strict';
/* boot, navigation, periodic sync */
addView('dash', '🏠 داشبورد', renderDash);
addView('docs', '📄 اسناد (DCC)', renderDocs);
addView('ctr', '📑 قراردادها', renderContracts);
addView('tasks', '✅ وظایف', renderTasks);
addView('fin', '💰 مالی', renderFinance);
addView('set', '⚙ تنظیمات', renderSettings);

async function boot() {
  if (location.protocol === 'file:') { serverDown(); return; }
  try {
    const data = await api('/api/db');
    const fresh = !data || typeof data !== 'object';
    const before = fresh ? '' : JSON.stringify([data.version, (data.meta || {}).seededYZM, (data.types || []).length]);
    db = migrate(fresh ? null : data); dbRev = fresh ? 0 : (data._rev || 0);
    if (fresh || before !== JSON.stringify([db.version, db.meta.seededYZM, db.types.length])) await persist();
    serverCfg = await api('/api/config');
    try { serverCfg.people = await api('/api/people'); } catch { serverCfg.people = []; }
  } catch (e) { if (!$('#fatal').classList.contains('show')) fatal(`<h3>خطا در بارگذاری اطلاعات</h3><p class="ltr">${esc(e.message)}</p>`); return; }
  $('#nav').innerHTML = VIEWS.map(v => `<button data-view="${v.key}">${v.label}</button>`).join('');
  $$('#nav button').forEach(b => b.onclick = () => go(b.dataset.view));
  if (S().company.logo) $('#brandLogo').innerHTML = `<img src="${S().company.logo}" alt="">`;
  if (serverCfg.canOpen) { $('#btnArchive').style.display = ''; $('#btnArchive').onclick = () => api('/api/open?mode=root', { method: 'POST', body: '' }).catch(e => toast(e.message, 'err')); }
  $('#userChip').textContent = serverCfg.user ? '👤 ' + serverCfg.user.name : '';
  $('#btnExit').onclick = async () => {
    if (!confirm('از حساب کاربری خارج شوید؟')) return;
    await saveChain; try { await api('/api/logout', { method: 'POST', body: '' }); } catch {}
    location.href = '/login';
  };
  if (serverCfg.user && serverCfg.user.mustChange) { location.hash = 'set/account'; setTimeout(() => toast('لطفاً رمز عبور موقت را تغییر دهید', 'err'), 400); }
  setSaveInd(db.meta.updated ? '✓ آماده' : '');
  if (!location.hash) { const h = lsGet('lastHash', ''); if (h && h !== '#') { location.hash = h; } else route(); } else route();
  setInterval(pollRev, 15000);
  window.addEventListener('beforeunload', e => { if (saving) { e.preventDefault(); e.returnValue = ''; } });
}
boot();
