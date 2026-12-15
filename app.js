/* TABLES – אפליקציית ניהול. כל הנתונים נשמרים בגיליון Google של העסק דרך Apps Script.
   הקוד הזה ציבורי ואין בו שום נתון או סוד. */
'use strict';

/* ================= כלים ================= */
const $ = s => document.querySelector(s);
const TBD = '<span class="tbd">טרם הוגדר</span>';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = v => { const n = Number(String(v ?? '').replace(/[^\d.\-]/g, '')); return isFinite(n) ? n : 0; };
const has = v => !(v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0));
const money = v => '₪' + Math.round(num(v)).toLocaleString('he-IL');
const money2 = v => (num(v) < 0 ? '−' : '') + money(Math.abs(num(v)));
const uid = p => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => ymd(new Date());
const parseD = s => { if (!s) return null; const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return y ? new Date(y, m - 1, d) : null; };
const addDays = (s, n) => { const d = parseD(s); if (!d) return ''; d.setDate(d.getDate() + n); return ymd(d); };
const DAYS = ['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
const fmtD = s => { const d = parseD(s); return d ? `יום ${DAYS[d.getDay()]}, ${d.getDate()}.${d.getMonth() + 1}.${String(d.getFullYear()).slice(2)}` : ''; };
const shortD = s => { const d = parseD(s); return d ? `${d.getDate()}.${d.getMonth() + 1}` : ''; };
const weekStart = s => { const d = parseD(s) || new Date(); d.setDate(d.getDate() - d.getDay()); return ymd(d); };
const val = id => { const el = document.getElementById(id); return el ? el.value.trim() : ''; };
const show = (v, f) => has(v) ? (f ? f(v) : esc(v)) : TBD;

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ================= אחסון וסנכרון ================= */
const LS = { url: 'tables.api', code: 'tables.code', data: 'tables.data', queue: 'tables.queue' };
const COLS = ['workshops','settings','quotes','bookings','tasks','inquiries','ideas','equipment','marketing','inbox'];
const DEFAULT_SETTINGS = { id: 'main', depositPct: 30, balanceDaysBefore: 0, freeCancelHours: 48, lateCancelFeePct: 50,
  policyLegalNote: 'התנאים כפופים להוראות הדין ולזכויות הביטול הקבועות בחוק.', businessName: 'TABLES', businessDetails: '',
  followupDaysAfter: 1, followupMsg: 'היי, היה לנו כיף להתארח אצלכם אתמול! 🤍\n\nנשמח לשמוע איך הייתה החוויה שלכם בסדנה, מה אהבתם ואם יש משהו שהייתם מציעים לנו לשפר.\n\nתודה שבחרתם ב-TABLES, נשמח להיפגש שוב סביב השולחן!\n\nTABLES | Culinary Workshops' };

let DB = loadLocal();
let queue = JSON.parse(localStorage.getItem(LS.queue) || '[]');
let syncing = false, lastError = '';

function loadLocal() {
  let d = {}; try { d = JSON.parse(localStorage.getItem(LS.data) || '{}'); } catch (e) {}
  COLS.forEach(c => { if (!Array.isArray(d[c])) d[c] = []; });
  return d;
}
function persist() {
  localStorage.setItem(LS.data, JSON.stringify(DB));
  localStorage.setItem(LS.queue, JSON.stringify(queue));
}
const cfg = () => ({ url: localStorage.getItem(LS.url) || '', code: localStorage.getItem(LS.code) || '' });
const S = () => Object.assign({}, DEFAULT_SETTINGS, DB.settings.find(s => s.id === 'main') || {});
const waPhone = p => String(p || '').replace(/\D/g, '').replace(/^0/, '972');
const waLink = (phone, text) => 'https://wa.me/' + waPhone(phone) + '?text=' + encodeURIComponent(text || '');
const followupBtns = (b, cls) => `<a class="btn ${cls || 'sm'}" href="${esc(waLink(b.phone, S().followupMsg))}" target="_blank" rel="noopener">לשלוח בוואטסאפ${b.phone ? '' : ' (אין טלפון)'}</a><button class="btn ghost ${cls || 'sm'}" data-act="copyFollowup">העתקת ההודעה</button>`;

async function api(action, payload, override) {
  const c = override || cfg();
  if (!c.url) throw new Error('no_url');
  const res = await fetch(c.url, { method: 'POST', redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ code: c.code, action }, payload || {})) });
  const txt = await res.text();
  let j; try { j = JSON.parse(txt); } catch (e) { throw new Error('bad_response'); }
  if (!j.ok) throw new Error(j.error || 'error');
  return j;
}
const ERRORS = {
  wrong_code: 'קוד הכניסה לא נכון.', locked: 'יותר מדי ניסיונות שגויים. אפשר לנסות שוב בעוד רבע שעה.',
  no_code_set: 'עוד לא הוגדר קוד כניסה בסקריפט (ACCESS_CODE, לפחות 6 תווים).',
  bad_response: 'הכתובת לא החזירה תשובה מהסקריפט. כדאי לבדוק שהעתקת את כתובת הפריסה (מסתיימת ב-exec) ושהגישה מוגדרת ל-Anyone.',
  no_url: 'עוד לא הוזנה כתובת חיבור.', 'Failed to fetch': 'אין חיבור לסקריפט. כדאי לבדוק שיש אינטרנט, שהכתובת היא כתובת הפריסה שמסתיימת ב-exec, ושבפריסה מוגדר Who has access: Anyone.',
  'Load failed': 'אין חיבור לסקריפט. כדאי לבדוק שיש אינטרנט, שהכתובת היא כתובת הפריסה שמסתיימת ב-exec, ושבפריסה מוגדר Who has access: Anyone.'
};
const errText = e => ERRORS[e && e.message] || ('שגיאה: ' + (e && e.message || e));

function setSync(text, err) { const el = $('#sync'); if (el) { el.textContent = text; el.classList.toggle('err', !!err); } }

async function pull() {
  if (!cfg().url) return;
  setSync('מסנכרן…');
  try {
    await flush();
    const j = await api('getAll');
    COLS.forEach(c => { DB[c] = j.data[c] || []; });
    // פעולות שעוד ממתינות נשארות מוחלות מקומית
    queue.forEach(applyLocal);
    persist(); lastError = '';
    setSync(queue.length ? `${queue.length} ממתינים לשמירה` : 'מסונכרן');
    if (!document.querySelector('form[data-editing]')) rerender();
    processInbox();
  } catch (e) { lastError = errText(e); setSync('לא מסונכרן', true); if (e.message === 'wrong_code' || e.message === 'locked') { render(); } }
}
function applyLocal(op) {
  const arr = DB[op.collection];
  if (op.type === 'upsert') { const i = arr.findIndex(x => x.id === op.item.id); if (i >= 0) arr[i] = op.item; else arr.push(op.item); }
  else { const i = arr.findIndex(x => x.id === op.id); if (i >= 0) arr.splice(i, 1); }
}
async function flush() {
  if (syncing || !queue.length || !cfg().url) return;
  syncing = true;
  try {
    while (queue.length) {
      const op = queue[0];
      if (op.type === 'upsert') await api('upsert', { collection: op.collection, item: op.item });
      else await api('remove', { collection: op.collection, id: op.id });
      queue.shift(); persist();
    }
    setSync('מסונכרן'); lastError = '';
  } catch (e) { lastError = errText(e); setSync(`${queue.length} ממתינים לשמירה`, true); }
  finally { syncing = false; }
}
function save(collection, item) {
  item = JSON.parse(JSON.stringify(item));
  const op = { type: 'upsert', collection, item };
  queue = queue.filter(q => !(q.type === 'upsert' && q.collection === collection && q.item.id === item.id));
  queue.push(op); applyLocal(op); persist(); flush();
  return item;
}
function removeItem(collection, id) {
  queue = queue.filter(q => !(q.type === 'upsert' && q.collection === collection && q.item.id === id));
  const op = { type: 'remove', collection, id }; queue.push(op); applyLocal(op); persist(); flush();
}
const byId = (c, id) => DB[c].find(x => x.id === id);
window.addEventListener('online', () => flush());
document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });

/* ================= חישובים ================= */
const TIERS = [{ k: 't10', max: 10, label: 'עד 10 משתתפים' }, { k: 't20', max: 20, label: '11–20 משתתפים' }, { k: 't30', max: 30, label: '21–30 משתתפים' }];
const workshops = () => DB.workshops.slice().sort((a, b) => num(a.order) - num(b.order));
function tierFor(n) { n = num(n); if (n < 1) return null; return TIERS.find(t => n <= t.max) || null; }
function catalogPrice(w, n) { const t = tierFor(n); if (!w || !t) return null; const p = (w.prices || {})[t.k]; return has(p) ? num(p) : null; }

function quoteCalc(q) {
  const base = num(q.basePrice);
  const addons = (q.addons || []).reduce((s, a) => s + num(a.price) * (num(a.qty) || 1), 0);
  const travel = num(q.travel);
  const disc = q.discountType === 'pct' ? Math.round((base + addons) * num(q.discount) / 100) : num(q.discount);
  const computed = base + addons + travel - disc;
  const total = has(q.manualTotal) ? num(q.manualTotal) : computed;
  const pol = q.policy || S();
  const deposit = Math.round(total * num(pol.depositPct) / 100);
  return { base, addons, travel, disc, computed, total, deposit, balance: total - deposit,
    balanceDue: q.eventDate ? addDays(q.eventDate, -num(pol.balanceDaysBefore)) : '' };
}
const balWhen = (days, date) => num(days) === 0 ? ' ביום האירוע' : (date ? ' עד ' + shortD(date) : '');
function policySnapshot() { const s = S(); return { depositPct: num(s.depositPct), balanceDaysBefore: num(s.balanceDaysBefore), freeCancelHours: num(s.freeCancelHours), lateCancelFeePct: num(s.lateCancelFeePct), policyLegalNote: s.policyLegalNote || '' }; }
function policyLines(p) {
  return [
    `מקדמה בשיעור ${num(p.depositPct)}% בעת סגירת ההזמנה.`,
    'שריון התאריך נעשה רק לאחר קבלת המקדמה.',
    num(p.balanceDaysBefore) === 0 ? 'יתרת התשלום ביום האירוע, לפני תחילת הסדנה.' : `יתרת התשלום עד ${num(p.balanceDaysBefore)} ימים לפני האירוע.`,
    `ביטול יותר מ־${num(p.freeCancelHours)} שעות לפני האירוע: החזר מלא, ללא דמי ביטול.`,
    `ביטול בתוך ${num(p.freeCancelHours)} שעות לפני האירוע: דמי ביטול בשיעור ${num(p.lateCancelFeePct)}% מסכום ההזמנה הכולל.`,
  ].concat(has(p.policyLegalNote) ? [p.policyLegalNote] : []);
}
const paidOf = b => (b.payments || []).reduce((s, p) => s + num(p.amount), 0);
function bookingStatus(b) {
  if (b.status === 'cancelled') return { k: 'cancelled', t: 'בוטלה', c: 'gray' };
  if (b.status === 'done') return { k: 'done', t: 'התקיימה', c: 'gray' };
  const paid = paidOf(b);
  if (paid >= num(b.total) && num(b.total) > 0) return { k: 'paid', t: 'שולמה במלואה', c: 'ok' };
  if (paid >= num(b.deposit) && num(b.deposit) > 0) return { k: 'reserved', t: 'תאריך משוריין', c: 'ok' };
  return { k: 'pending', t: 'ממתינה למקדמה', c: 'warn' };
}
function costEstimate(w, n) {
  if (!w || !has(w.costPerParticipant) && !has(w.fixedCost)) return null;
  return num(w.costPerParticipant) * num(n) + num(w.fixedCost);
}
function cancelCalc(b, whenISO) {
  const p = b.policy || policySnapshot();
  const ev = new Date(`${b.eventDate}T${b.eventTime || '00:00'}`);
  const when = whenISO ? new Date(whenISO) : new Date();
  const hours = (ev - when) / 36e5;
  const total = num(b.total), paid = paidOf(b);
  const late = hours <= num(p.freeCancelHours);
  const fee = late ? Math.round(total * num(p.lateCancelFeePct) / 100) : 0;
  return { hours, late, fee, paid, refund: paid - fee };
}

/* ================= ראוטר ================= */
const routes = [];
const route = (re, fn) => routes.push([re, fn]);
function render() {
  const app = $('#app');
  const hash = (location.hash.replace(/^#/, '') || '/home').split('?')[0];
  if (!cfg().url || !cfg().code) { app.innerHTML = viewLogin(); bindLogin(); markTab(''); return; }
  for (const [re, fn] of routes) {
    const m = hash.match(re);
    if (m) { const html = fn(...m.slice(1)); if (typeof html === 'string') app.innerHTML = html; markTab(hash.split('/')[1]); afterRender(); return; }
  }
  location.hash = '#/home';
}
function markTab(t) {
  const map = { home: 'home', tasks: 'tasks', quotes: 'quotes', quote: 'quotes', bookings: 'bookings', booking: 'bookings' };
  const on = map[t] || (t ? 'more' : '');
  document.querySelectorAll('#tabbar a').forEach(a => a.classList.toggle('on', a.dataset.tab === on));
}
let afterHooks = [];
const after = fn => afterHooks.push(fn);
function afterRender() { const h = afterHooks; afterHooks = []; h.forEach(f => f()); window.scrollTo(0, window._keepScroll || 0); window._keepScroll = 0; }
const rerender = () => {
  const a = document.activeElement, fid = a && a.id, sel = a && a.selectionStart != null && a.type !== 'number' ? a.selectionStart : null;
  window._keepScroll = window.scrollY; render();
  if (fid) { const el = document.getElementById(fid); if (el) { el.focus({ preventScroll: true }); try { if (sel != null) el.setSelectionRange(sel, sel); } catch (e) {} } }
};
window.addEventListener('hashchange', render);

/* פעולות מהממשק: data-act="name" data-id="..." */
const ACTS = {};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = ACTS[el.dataset.act]; if (!fn) return;
  e.preventDefault(); fn(el.dataset, el);
});

/* ================= כניסה וחיבור ================= */
function viewLogin(msg) {
  const c = cfg();
  return `<div class="login">
    <img class="logo" src="brand/logo.png" alt="TABLES – חוויה קולינרית">
    <p class="sub" style="text-align:center;margin:0 0 20px">כניסה לניהול העסק</p>
    <form class="card" id="loginForm" data-editing="1">
      <label class="f"><span>כתובת החיבור לגיליון</span>
        <input type="url" id="lUrl" dir="ltr" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(c.url)}" required></label>
      <label class="f"><span>קוד כניסה</span>
        <input type="password" id="lCode" dir="ltr" autocomplete="current-password" value="" required></label>
      <div id="lMsg">${msg ? `<div class="note bad">${esc(msg)}</div>` : ''}</div>
      <button class="btn primary block" type="submit">כניסה</button>
      <p class="small muted" style="margin:12px 0 0">הכתובת והקוד נשמרים רק במכשיר הזה. הנתונים עצמם נמצאים בגיליון שלך ב-Google Drive.</p>
    </form></div>`;
}
function bindLogin() {
  const f = $('#loginForm'); if (!f) return;
  f.onsubmit = async e => {
    e.preventDefault();
    const url = val('lUrl'), code = $('#lCode').value;
    if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) { $('#lMsg').innerHTML = '<div class="note bad">הכתובת צריכה להתחיל ב-https://script.google.com/</div>'; return; }
    $('#lMsg').innerHTML = '<div class="note info">בודק חיבור…</div>';
    try {
      await api('ping', {}, { url, code });
      localStorage.setItem(LS.url, url); localStorage.setItem(LS.code, code);
      location.hash = '#/home'; await pull(); render();
    } catch (err) { $('#lMsg').innerHTML = `<div class="note bad">${esc(errText(err))}</div>`; }
  };
}
ACTS.logout = () => {
  if (!confirm('לצאת מהמכשיר הזה? הנתונים בגיליון לא יימחקו.')) return;
  if (queue.length && !confirm(`יש ${queue.length} שינויים שעוד לא נשמרו בגיליון ויאבדו. לצאת בכל זאת?`)) return;
  Object.values(LS).forEach(k => localStorage.removeItem(k)); DB = loadLocal(); queue = []; render();
};
ACTS.sync = () => pull().then(() => toast(lastError || 'מסונכרן'));

/* ================= בית ================= */
route(/^\/home$/, () => {
  const t = today();
  const open = DB.tasks.filter(x => !x.done);
  const todays = open.filter(x => x.date === t);
  const overdue = open.filter(x => x.date && x.date < t).sort((a, b) => a.date.localeCompare(b.date));
  const hero = todays[0] || overdue[0];
  const rest = todays.concat(overdue).filter(x => x !== hero);
  const upcoming = DB.bookings.filter(b => b.status !== 'cancelled' && b.status !== 'done' && b.eventDate >= t)
    .sort((a, b) => (a.eventDate + (a.eventTime || '')).localeCompare(b.eventDate + (b.eventTime || ''))).slice(0, 5);
  const follow = DB.inquiries.filter(i => i.followUp && i.followUp <= t && !['closed','lost'].includes(i.status));
  const dueMoney = DB.bookings.filter(b => b.status !== 'cancelled' && b.status !== 'done').map(b => {
    const paid = paidOf(b), st = bookingStatus(b);
    if (st.k === 'pending') return { b, what: 'מקדמה', amount: num(b.deposit) - paid, date: b.createdAt ? b.createdAt.slice(0, 10) : t };
    if (paid < num(b.total) && b.balanceDue && b.balanceDue <= addDays(t, 7)) return { b, what: 'יתרה', amount: num(b.total) - paid, date: b.balanceDue };
    return null; }).filter(Boolean);
  const mk = DB.marketing.filter(m => m.date === t && m.status !== 'done');
  return `
  ${lastError ? `<div class="note bad">${esc(lastError)} <a href="#" data-act="sync">לנסות שוב</a></div>` : ''}
  <h1>${fmtD(t)}</h1>
  ${DB.inbox.filter(x => x.status === 'new' && !(x.workshopId && byId('workshops', x.workshopId))).map(x => `<a class="card link" href="#/inbox/${x.id}"><b>הזמנה חדשה ממתינה להשלמה</b><div class="small muted">${shortD(x.eventDate)} · ${esc(x.participants)} משתתפים · ${money(x.total)}. צריך לבחור סוג סדנה.</div></a>`).join('')}
  ${hero ? `<div class="card hero"><div class="small muted">${hero.date === t ? 'משימת היום' : 'משימה שהיה לה מועד ' + shortD(hero.date)}</div>
      <div class="row" style="margin-top:6px"><button class="chk" data-act="toggleTask" data-id="${hero.id}" aria-label="סימון כבוצע"></button>
      <div class="grow" style="font-size:19px;font-weight:700">${esc(hero.title)}</div></div>
      ${hero.note ? `<div class="small muted" style="margin-top:6px">${esc(hero.note)}</div>` : ''}
      ${hero.autoKey === 'followup' && byId('bookings', hero.bookingId) ? `<div class="actions" style="margin-bottom:0">${followupBtns(byId('bookings', hero.bookingId))}</div>` : ''}</div>`
    : `<div class="card"><div class="muted">אין משימות להיום.</div><div class="actions" style="margin-bottom:0"><a class="btn sm" href="#/tasks/new">+ משימה להיום</a></div></div>`}
  ${rest.length ? `<div class="card"><h3>עוד להיום ${overdue.length ? `<span class="pill warn">${overdue.length} באיחור</span>` : ''}</h3><ul class="list">${rest.map(taskLi).join('')}</ul></div>` : ''}
  ${dueMoney.length ? `<h2>תשלומים לגבייה</h2>${dueMoney.map(d => `<a class="card link" href="#/booking/${d.b.id}"><div class="row between"><div><b>${esc(d.b.clientName)}</b> · ${d.what}<div class="small muted">${esc(d.b.workshopName)} · ${shortD(d.b.eventDate)}</div></div><div style="font-weight:700">${money(d.amount)}</div></div></a>`).join('')}` : ''}
  ${follow.length ? `<h2>פניות למעקב</h2>${follow.map(inqCard).join('')}` : ''}
  ${mk.length ? `<h2>שיווק היום</h2>${mk.map(m => `<a class="card link" href="#/marketing"><b>${esc(m.channel || 'פרסום')}</b> · ${esc(m.content)}</a>`).join('')}` : ''}
  <h2>אירועים קרובים</h2>
  ${upcoming.length ? upcoming.map(bookingCard).join('') : '<div class="card empty">אין אירועים קרובים.</div>'}
  <div class="actions"><a class="btn" href="#/quote/new">+ הצעת מחיר</a><a class="btn" href="#/inquiry/new">+ פנייה</a><a class="btn" href="#/ideas">+ רעיון</a></div>`;
});

/* ================= משימות שבועיות ================= */
function taskLi(x) {
  const b = x.bookingId ? byId('bookings', x.bookingId) : null;
  return `<li class="${x.done ? 'done' : ''}"><button class="chk ${x.done ? 'on' : ''}" data-act="toggleTask" data-id="${x.id}" aria-label="סימון">${x.done ? '✓' : ''}</button>
   <div class="grow"><div class="t">${esc(x.title)}</div>
   <div class="small muted">${x.auto ? '<span class="pill clay">אוטומטית</span> ' : ''}${b ? `<a href="#/booking/${b.id}">${esc(b.clientName)}</a> ` : ''}${x.note ? esc(x.note) : ''}</div>
   ${x.autoKey === 'followup' && b && !x.done ? `<div class="actions" style="margin:6px 0 0">${followupBtns(b)}</div>` : ''}</div>
   <a class="btn ghost sm" href="#/tasks/${x.id}" aria-label="עריכה">✎</a></li>`;
}
ACTS.toggleTask = d => { const x = byId('tasks', d.id); if (!x) return; x.done = !x.done; x.doneAt = x.done ? new Date().toISOString() : ''; save('tasks', x); rerender(); };
route(/^\/tasks(?:\/week\/([\d-]+))?$/, ws => {
  const t = today(); ws = weekStart(ws || t);
  const days = [...Array(7)].map((_, i) => addDays(ws, i));
  const open = DB.tasks.filter(x => !x.done);
  const overdue = open.filter(x => x.date && x.date < t);
  const todayList = DB.tasks.filter(x => x.date === t).sort((a, b) => a.done - b.done);
  const undated = open.filter(x => !x.date);
  const isThis = ws === weekStart(t);
  return `<h1>משימות</h1>
  ${isThis ? `<div class="card day today"><h3>היום <span class="small muted">${fmtD(t)}</span></h3>
    ${todayList.length ? `<ul class="list">${todayList.map(taskLi).join('')}</ul>` : '<div class="muted">אין משימות להיום.</div>'}
    ${overdue.length ? `<h3 style="margin-top:12px">ממועדים קודמים</h3><ul class="list">${overdue.map(taskLi).join('')}</ul>` : ''}</div>` : ''}
  <div class="weeknav"><a class="btn sm" href="#/tasks/week/${addDays(ws, -7)}">› שבוע קודם</a>
    <b>${shortD(ws)}–${shortD(addDays(ws, 6))}</b>
    <a class="btn sm" href="#/tasks/week/${addDays(ws, 7)}">שבוע הבא ‹</a></div>
  ${days.filter(d => d !== t || !isThis).map(d => { const l = DB.tasks.filter(x => x.date === d).sort((a, b) => a.done - b.done);
    return `<div class="card day"><h3>יום ${DAYS[parseD(d).getDay()]} <span class="small muted">${shortD(d)}</span></h3>
     ${l.length ? `<ul class="list">${l.map(taskLi).join('')}</ul>` : '<div class="small muted">—</div>'}</div>`; }).join('')}
  ${undated.length ? `<div class="card"><h3>בלי תאריך</h3><ul class="list">${undated.map(taskLi).join('')}</ul></div>` : ''}
  <a class="fab" href="#/tasks/new" aria-label="משימה חדשה">+</a>`;
});
route(/^\/tasks\/(new|[\w-]+)$/, id => {
  const x = id === 'new' ? { id: uid('t'), title: '', date: today(), note: '', done: false } : byId('tasks', id);
  if (!x) return '<div class="empty">המשימה לא נמצאה.</div>';
  after(() => { $('#tForm').onsubmit = e => { e.preventDefault(); const title = val('tTitle'); if (!title) return toast('צריך לכתוב משימה');
    Object.assign(x, { title, date: val('tDate'), note: val('tNote') }); save('tasks', x); toast('נשמר'); history.back(); }; });
  return `<h1>${id === 'new' ? 'משימה חדשה' : 'עריכת משימה'}</h1>
  <form class="card" id="tForm" data-editing="1">
    <label class="f"><span>מה צריך לעשות</span><input type="text" id="tTitle" value="${esc(x.title)}" required></label>
    <label class="f"><span>תאריך</span><input type="date" id="tDate" value="${esc(x.date)}"></label>
    <label class="f"><span>הערה</span><textarea id="tNote">${esc(x.note)}</textarea></label>
    <div class="actions"><button class="btn primary" type="submit">שמירה</button>
    ${id !== 'new' ? `<button class="btn danger" type="button" data-act="del" data-c="tasks" data-id="${x.id}" data-back="1">מחיקה</button>` : ''}</div>
  </form>`;
});
ACTS.del = d => { if (!confirm('למחוק? אי אפשר לשחזר.')) return; removeItem(d.c, d.id); toast('נמחק'); if (d.back) history.back(); else rerender(); };

/* ================= הצעות מחיר ================= */
const QSTAT = { draft: ['טיוטה', 'gray'], sent: ['נשלחה', 'clay'], approved: ['אושרה', 'ok'], rejected: ['לא אושרה', 'bad'] };
function nextQuoteNo() { return DB.quotes.reduce((m, q) => Math.max(m, num(q.number)), 1000) + 1; }
route(/^\/quotes$/, () => {
  const list = DB.quotes.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return `<h1>הצעות מחיר</h1>
  ${list.length ? list.map(q => { const s = QSTAT[q.status || 'draft']; return `<a class="card link" href="#/quote/${q.id}">
    <div class="row between"><div class="grow"><b>${esc(q.clientName || 'ללא שם')}</b> <span class="small muted">#${esc(q.number)}</span>
    <div class="small muted">${esc(q.workshopName || '')}${q.participants ? ' · ' + esc(q.participants) + ' משתתפים' : ''}${q.eventDate ? ' · ' + shortD(q.eventDate) : ''}</div></div>
    <div style="text-align:end"><div style="font-weight:700">${money(quoteCalc(q).total)}</div><span class="pill ${s[1]}">${s[0]}</span></div></div></a>`; }).join('')
    : '<div class="card empty">עוד אין הצעות מחיר.</div>'}
  <a class="fab" href="#/quote/new" aria-label="הצעת מחיר חדשה">+</a>`;
});

function newQuote(from) {
  const w = workshops()[0];
  const q = { id: uid('q'), number: nextQuoteNo(), status: 'draft', createdAt: new Date().toISOString(),
    clientName: '', phone: '', workshopId: w ? w.id : '', participants: '', eventDate: '', eventTime: '', address: '',
    travel: '', addons: [], discount: '', discountType: 'amount', manualTotal: '', notes: '', inquiryId: '' };
  if (from) Object.assign(q, from);
  return q;
}
// מחיר הבסיס מתעדכן מהמחירון רק בטיוטה, ורק כשמשנים סדנה או מספר משתתפים
function refreshFromCatalog(q) {
  const w = byId('workshops', q.workshopId);
  q.workshopName = w ? w.name : '';
  const t = tierFor(q.participants);
  q.tierLabel = t ? t.label : (num(q.participants) > 30 ? 'מעל 30 משתתפים – הצעה מותאמת' : '');
  const p = catalogPrice(w, q.participants);
  q.custom = num(q.participants) > 30 || (q.participants && p === null);
  if (!q.custom) q.basePrice = p === null ? '' : p;
  q.catalogPrice = p === null ? '' : p;
  q.content = w && Array.isArray(w.content) ? w.content.slice() : [];
  q.duration = w ? (w.duration || '') : '';
  q.quoteTemplate = w ? (w.quoteTemplate || '') : '';
  q.policy = policySnapshot();
}

let QDRAFT = null;
route(/^\/quote\/(new|[\w-]+)$/, id => {
  let q;
  if (id === 'new') {
    const inq = new URLSearchParams(location.hash.split('?')[1] || '');
    q = QDRAFT && QDRAFT._new ? QDRAFT : newQuote();
    if (!(QDRAFT && QDRAFT._new)) { q._new = true; const i = inq.get('inq') && byId('inquiries', inq.get('inq'));
      if (i) Object.assign(q, { clientName: i.name || '', phone: i.phone || '', workshopId: i.workshopId || q.workshopId, participants: i.participants || '', eventDate: i.eventDate || '', inquiryId: i.id });
      refreshFromCatalog(q); }
  } else {
    const saved = byId('quotes', id); if (!saved) return '<div class="empty">ההצעה לא נמצאה.</div>';
    q = QDRAFT && QDRAFT.id === id ? QDRAFT : JSON.parse(JSON.stringify(saved));
  }
  QDRAFT = q;
  const locked = q.status && q.status !== 'draft';
  return locked ? viewQuoteLocked(q) : viewQuoteEdit(q);
});
window.addEventListener('hashchange', () => { if (!/^#\/quote\//.test(location.hash)) QDRAFT = null; });

function calcBox(q) {
  const c = quoteCalc(q);
  return `<div class="calc">
    <div class="l"><span>מחיר בסיס${q.tierLabel ? ' (' + esc(q.tierLabel) + ')' : ''}</span><span>${has(q.basePrice) ? money(c.base) : '—'}</span></div>
    ${(q.addons || []).filter(a => a.name || a.price).map(a => `<div class="l"><span>${esc(a.name || 'תוספת')}${num(a.qty) > 1 ? ' × ' + num(a.qty) : ''}</span><span>${money(num(a.price) * (num(a.qty) || 1))}</span></div>`).join('')}
    ${c.travel ? `<div class="l"><span>נסיעה</span><span>${money(c.travel)}</span></div>` : ''}
    ${c.disc ? `<div class="l neg"><span>הנחה${q.discountType === 'pct' ? ' ' + num(q.discount) + '%' : ''}</span><span>−${money(c.disc)}</span></div>` : ''}
    ${has(q.manualTotal) ? `<div class="l"><span class="muted">לפי החישוב</span><span class="muted">${money(c.computed)}</span></div>` : ''}
    <div class="l tot"><span>מחיר סופי${has(q.manualTotal) ? ' (נקבע ידנית)' : ''}</span><span>${money(c.total)}</span></div>
    <div class="l small"><span>מקדמה ${num((q.policy || S()).depositPct)}%</span><span>${money(c.deposit)}</span></div>
    <div class="l small"><span>יתרה${balWhen((q.policy || S()).balanceDaysBefore, c.balanceDue)}</span><span>${money(c.balance)}</span></div>
  </div>`;
}
function viewQuoteEdit(q) {
  const w = byId('workshops', q.workshopId);
  const cur = catalogPrice(w, q.participants);
  const stale = !q._new && !q.custom && cur !== null && has(q.catalogPrice) && num(cur) !== num(q.catalogPrice);
  const wAddons = (w && w.addons || []).filter(a => a.name);
  after(bindQuoteEdit);
  return `<h1>${q._new ? 'הצעת מחיר חדשה' : 'הצעת מחיר #' + esc(q.number)}</h1>
  ${stale ? `<div class="note">המחירון של הסדנה השתנה מאז שההצעה נוצרה (${money(q.catalogPrice)} ← ${money(cur)}). <a href="#" data-act="qRefresh">עדכון לפי המחירון הנוכחי</a></div>` : ''}
  <form id="qForm" data-editing="1">
  <div class="card">
    <label class="f"><span>שם הלקוח</span><input type="text" id="q_clientName" value="${esc(q.clientName)}"></label>
    <label class="f"><span>טלפון</span><input type="tel" id="q_phone" dir="ltr" value="${esc(q.phone)}"></label>
    <label class="f"><span>סוג הסדנה</span><select id="q_workshopId">${workshops().map(x => `<option value="${x.id}" ${x.id === q.workshopId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <div class="grid2">
      <label class="f"><span>מספר משתתפים</span><input type="number" inputmode="numeric" min="1" id="q_participants" value="${esc(q.participants)}"></label>
      <label class="f"><span>תאריך האירוע</span><input type="date" id="q_eventDate" value="${esc(q.eventDate)}"></label>
      <label class="f"><span>שעה</span><input type="time" id="q_eventTime" value="${esc(q.eventTime)}"></label>
      <label class="f"><span>עלות נסיעה (₪)</span><input type="number" inputmode="numeric" min="0" id="q_travel" value="${esc(q.travel)}"></label>
    </div>
    <label class="f"><span>כתובת האירוע</span><input type="text" id="q_address" value="${esc(q.address)}"></label>
  </div>
  ${q.custom ? `<div class="note">${num(q.participants) > 30 ? 'מעל 30 משתתפים נדרשת הצעת מחיר מותאמת.' : 'למדרגה הזו עוד לא הוגדר מחיר בסדנה.'} אפשר להזין מחיר בסיס ידנית.</div>
    <div class="card"><label class="f"><span>מחיר בסיס מותאם (₪)</span><input type="number" inputmode="numeric" id="q_basePrice" value="${esc(q.basePrice)}"></label></div>` : ''}
  <div class="card"><h3>תוספות בתשלום</h3>
    ${wAddons.length ? `<div class="row wrap" style="margin-bottom:8px">${wAddons.map((a, i) => `<button type="button" class="btn sm" data-act="qAddCat" data-i="${i}">+ ${esc(a.name)} ${has(a.price) ? money(a.price) : ''}</button>`).join('')}</div>` : '<div class="small muted" style="margin-bottom:8px">לסדנה הזו עוד לא הוגדרו תוספות בקטלוג. אפשר להוסיף שורה ידנית.</div>'}
    <div id="qAddons">${(q.addons || []).map((a, i) => `<div class="rowedit"><input type="text" placeholder="תוספת" data-ai="${i}" data-k="name" value="${esc(a.name)}"><input type="number" inputmode="numeric" placeholder="מחיר" style="max-width:96px" data-ai="${i}" data-k="price" value="${esc(a.price)}"><input type="number" inputmode="numeric" placeholder="כמות" style="max-width:66px" data-ai="${i}" data-k="qty" value="${esc(a.qty || 1)}"><button type="button" class="x" data-act="qDelAddon" data-i="${i}" aria-label="הסרה">✕</button></div>`).join('')}</div>
    <button type="button" class="btn sm" data-act="qAddAddon">+ שורת תוספת</button>
  </div>
  <div class="card"><h3>הנחה ומחיר סופי</h3>
    <div class="grid2">
      <label class="f"><span>הנחה</span><input type="number" inputmode="decimal" min="0" id="q_discount" value="${esc(q.discount)}"></label>
      <label class="f"><span>סוג הנחה</span><select id="q_discountType"><option value="amount" ${q.discountType !== 'pct' ? 'selected' : ''}>₪ סכום</option><option value="pct" ${q.discountType === 'pct' ? 'selected' : ''}>% אחוז</option></select></label>
    </div>
    <label class="f"><span>מחיר סופי ידני (לא חובה)</span><input type="number" inputmode="numeric" id="q_manualTotal" placeholder="ריק = לפי החישוב" value="${esc(q.manualTotal)}"></label>
    <div id="qCalc">${calcBox(q)}</div>
  </div>
  <div class="card"><label class="f" style="margin:0"><span>הערות</span><textarea id="q_notes">${esc(q.notes)}</textarea></label></div>
  <div class="actions">
    <button class="btn primary" type="submit">שמירה</button>
    ${!q._new ? `<a class="btn" href="#/quote/${q.id}/print">תצוגת הצעה</a>
      <button type="button" class="btn clay" data-act="qSent">סימון כנשלחה</button>
      <button type="button" class="btn danger" data-act="del" data-c="quotes" data-id="${q.id}" data-back="1">מחיקה</button>` : ''}
  </div>
  <p class="small muted">כל עוד ההצעה טיוטה אפשר לשנות אותה. אחרי סימון כנשלחה המחירים בה ננעלים, ושינוי במחירון לא ישפיע עליה.</p>
  </form>`;
}
function readQuoteForm() {
  const q = QDRAFT; if (!q) return;
  ['clientName','phone','participants','eventDate','eventTime','travel','address','discount','discountType','manualTotal','notes','basePrice'].forEach(k => {
    const el = document.getElementById('q_' + k); if (el) q[k] = el.value.trim(); });
  document.querySelectorAll('#qAddons [data-ai]').forEach(el => { q.addons[el.dataset.ai][el.dataset.k] = el.value.trim(); });
}
function bindQuoteEdit() {
  const f = $('#qForm'); if (!f) return;
  f.addEventListener('input', e => {
    const id = e.target.id; const before = { w: QDRAFT.workshopId, p: QDRAFT.participants };
    readQuoteForm();
    if (id === 'q_workshopId' || id === 'q_participants') {
      QDRAFT.workshopId = $('#q_workshopId').value;
      const wasCustom = QDRAFT.custom;
      refreshFromCatalog(QDRAFT);
      if (wasCustom !== QDRAFT.custom || before.w !== QDRAFT.workshopId) { rerender(); return; }
    }
    $('#qCalc').innerHTML = calcBox(QDRAFT);
  });
  f.addEventListener('change', e => { if (e.target.id === 'q_workshopId') { QDRAFT.workshopId = e.target.value; refreshFromCatalog(QDRAFT); rerender(); } });
  f.onsubmit = e => { e.preventDefault(); readQuoteForm(); saveQuote(QDRAFT); toast('ההצעה נשמרה'); location.hash = '#/quote/' + QDRAFT.id; QDRAFT = null; render(); };
}
function saveQuote(q) {
  const c = quoteCalc(q);
  q.total = c.total; q.deposit = c.deposit; q.balance = c.balance;
  const clean = Object.assign({}, q); delete clean._new;
  save('quotes', clean);
}
ACTS.qAddAddon = () => { readQuoteForm(); QDRAFT.addons.push({ name: '', price: '', qty: 1 }); rerender(); };
ACTS.qDelAddon = d => { readQuoteForm(); QDRAFT.addons.splice(+d.i, 1); rerender(); };
ACTS.qAddCat = d => { readQuoteForm(); const w = byId('workshops', QDRAFT.workshopId); const a = (w.addons || []).filter(a => a.name)[+d.i]; QDRAFT.addons.push({ name: a.name, price: a.price, qty: 1 }); rerender(); };
ACTS.qRefresh = () => { readQuoteForm(); refreshFromCatalog(QDRAFT); rerender(); toast('עודכן לפי המחירון'); };
ACTS.qSent = () => {
  readQuoteForm(); const q = QDRAFT;
  if (!q.clientName || !has(q.basePrice) && !has(q.manualTotal)) return toast('חסר שם לקוח או מחיר');
  if (!confirm('לסמן שההצעה נשלחה? המחירים בה יינעלו.')) return;
  q.status = 'sent'; q.sentAt = new Date().toISOString(); saveQuote(q); QDRAFT = null; rerender();
};
function viewQuoteLocked(q) {
  const s = QSTAT[q.status]; const bk = DB.bookings.find(b => b.quoteId === q.id);
  return `<h1>הצעת מחיר #${esc(q.number)} <span class="pill ${s[1]}">${s[0]}</span></h1>
  <div class="card"><dl class="kv">
    <dt>לקוח</dt><dd>${show(q.clientName)}</dd><dt>טלפון</dt><dd dir="ltr" style="text-align:right">${show(q.phone)}</dd>
    <dt>סדנה</dt><dd>${show(q.workshopName)}</dd><dt>משתתפים</dt><dd>${show(q.participants)}</dd>
    <dt>מועד</dt><dd>${q.eventDate ? fmtD(q.eventDate) + (q.eventTime ? ' · ' + esc(q.eventTime) : '') : TBD}</dd><dt>כתובת</dt><dd>${show(q.address)}</dd>
    ${q.notes ? `<dt>הערות</dt><dd>${esc(q.notes)}</dd>` : ''}
  </dl></div>
  <div class="card">${calcBox(q)}</div>
  <div class="actions">
    <a class="btn" href="#/quote/${q.id}/print">תצוגת הצעה</a>
    ${q.status === 'sent' ? `<button class="btn primary" data-act="qApprove">הלקוח אישר: פתיחת הזמנה</button><button class="btn" data-act="qStatus" data-s="rejected">לא אושרה</button>` : ''}
    ${bk ? `<a class="btn primary" href="#/booking/${bk.id}">להזמנה</a>` : ''}
    <button class="btn" data-act="qDup">שכפול כטיוטה חדשה</button>
    ${q.status !== 'approved' ? `<button class="btn ghost sm" data-act="qStatus" data-s="draft">החזרה לטיוטה</button>` : ''}
  </div>
  <p class="small muted">ההצעה נעולה, והמחירים בה נשמרו כפי שהיו בעת השליחה.</p>`;
}
ACTS.qStatus = d => { const q = byId('quotes', QDRAFT.id); if (d.s === 'draft' && !confirm('להחזיר לטיוטה? אפשר יהיה לערוך את המחירים שוב.')) return; q.status = d.s; save('quotes', q); QDRAFT = null; rerender(); };
ACTS.qDup = () => { const src = byId('quotes', QDRAFT.id); const q = newQuote(Object.assign({}, src, { id: uid('q'), number: nextQuoteNo(), status: 'draft', createdAt: new Date().toISOString(), sentAt: '' }));
  refreshFromCatalog(q); save('quotes', q); QDRAFT = null; location.hash = '#/quote/' + q.id; toast('נוצרה טיוטה חדשה לפי המחירון הנוכחי'); };
ACTS.qApprove = () => {
  const q = byId('quotes', QDRAFT.id);
  if (!q.eventDate) return toast('חסר תאריך אירוע בהצעה. אפשר להחזיר לטיוטה ולהוסיף אותו.');
  const b = createBooking(q); q.status = 'approved'; save('quotes', q); QDRAFT = null;
  if (q.inquiryId) { const i = byId('inquiries', q.inquiryId); if (i) { i.status = 'closed'; save('inquiries', i); } }
  location.hash = '#/booking/' + b.id; toast('נפתחה הזמנה ונוצרו משימות גבייה');
};

/* ================= מסמכים על דף הלוגו ================= */
const LH_FOOTER = 'TABLES  |  חוויה קולינרית';
function letterhead(back, title, meta, body, warn) {
  return `<div class="actions no-print"><button class="btn primary" onclick="window.print()">הדפסה / שמירה כ-PDF</button><a class="btn" href="${back}">חזרה</a></div>
  ${warn ? `<div class="note no-print">${warn}</div>` : ''}
  <table class="lh"><thead><tr><td><div class="lh-head"><img src="brand/logo.png" alt="TABLES – חוויה קולינרית"></div></td></tr></thead>
  <tfoot><tr><td><div class="lh-foot">${esc(LH_FOOTER)}</div></td></tr></tfoot>
  <tbody><tr><td><div class="doc"><div class="dtitle">${title}</div>${meta ? `<div class="dmeta">${meta}</div>` : '<div style="height:12px"></div>'}${body}
  ${has(S().businessDetails) ? `<p class="small muted" style="margin-top:22px;white-space:pre-line">${esc(S().businessDetails)}</p>` : ''}</div></td></tr></tbody></table>`;
}
// במסמך ללקוח מציגים רק שדות שהוגדרו
const kvDoc = rows => `<dl class="kv">${rows.filter(r => has(r[1])).map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('')}</dl>`;
const when = x => x.eventDate ? fmtD(x.eventDate) + (x.eventTime ? ' · ' + esc(x.eventTime) : '') : '';
const policyDoc = p => `<h2>תשלומים וביטולים</h2><ul class="bul policy">${policyLines(p).map(l => `<li>${esc(l)}</li>`).join('')}</ul>`;

route(/^\/quote\/([\w-]+)\/print$/, id => {
  const q = byId('quotes', id); if (!q) return '<div class="empty">ההצעה לא נמצאה.</div>';
  return letterhead('#/quote/' + q.id, 'הצעת מחיר', `<span>מס׳ ${esc(q.number)}</span><span>${shortD((q.sentAt || q.createdAt || '').slice(0, 10))}</span>`,
    `<h2>${esc(q.workshopName)}</h2>
    ${kvDoc([['עבור', esc(q.clientName)], ['מועד', when(q)], ['משתתפים', esc(q.participants)], ['מקום', esc(q.address)], ['משך', esc(q.duration)]])}
    ${has(q.quoteTemplate) ? `<p style="white-space:pre-line">${esc(q.quoteTemplate)}</p>` : ''}
    ${has(q.content) ? `<h2>מה כולל</h2><ul class="bul">${q.content.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    <h2>פירוט מחיר</h2>${calcBox(q)}
    <p class="small muted">המחיר הוא לקבוצה ולא למשתתף.</p>
    ${policyDoc(q.policy || policySnapshot())}`,
    q.status === 'draft' ? 'זו טיוטה. כדאי לסמן כנשלחה אחרי השליחה ללקוח, כדי לנעול את המחירים.' : '');
});
route(/^\/workshop\/([\w-]+)\/print$/, id => {
  const w = byId('workshops', id); if (!w) return '<div class="empty">הסדנה לא נמצאה.</div>';
  const prices = TIERS.filter(t => has((w.prices || {})[t.k]));
  const addons = (w.addons || []).filter(a => a.name);
  return letterhead('#/workshop/' + w.id, esc(w.name), '',
    `${w.image ? `<img src="${esc(w.image)}" alt="" style="width:100%;max-height:300px;object-fit:cover;border-radius:10px;margin-bottom:12px">` : ''}
    ${has(w.description) ? `<p style="white-space:pre-line">${esc(w.description)}</p>` : ''}
    ${kvDoc([['קהל יעד', esc(w.audience)], ['משך', esc(w.duration)]])}
    ${has((w.content || []).filter(Boolean)) ? `<h2>מה כולל</h2><ul class="bul">${w.content.filter(Boolean).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${prices.length ? `<h2>מחירון</h2><table class="tbl">${prices.map(t => `<tr><td>${t.label}</td><td class="num">${money(w.prices[t.k])}</td></tr>`).join('')}<tr><td>מעל 30 משתתפים</td><td class="num">הצעה מותאמת</td></tr></table><p class="small muted">המחיר הוא לקבוצה ולא למשתתף.</p>` : ''}
    ${addons.length ? `<h2>תוספות בתשלום</h2><table class="tbl">${addons.map(a => `<tr><td>${esc(a.name)}</td><td class="num">${has(a.price) ? money(a.price) : ''}</td></tr>`).join('')}</table>` : ''}
    ${has((w.venueRequirements || []).filter(Boolean)) ? `<h2>מה צריך במקום האירוע</h2><ul class="bul">${w.venueRequirements.filter(Boolean).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${policyDoc(S())}`);
});
route(/^\/booking\/([\w-]+)\/print$/, id => {
  const b = byId('bookings', id); if (!b) return '<div class="empty">ההזמנה לא נמצאה.</div>';
  const paid = paidOf(b), p = b.policy || policySnapshot(), st = bookingStatus(b);
  return letterhead('#/booking/' + b.id, 'אישור הזמנה', `<span>הזמנה לפי הצעה ${esc(b.quoteNumber)}</span><span>${shortD(today())}</span>`,
    `<h2>${esc(b.workshopName)}</h2>
    ${kvDoc([['עבור', esc(b.clientName)], ['מועד', when(b)], ['משתתפים', esc(b.participants)], ['מקום', esc(b.address)]])}
    <h2>תשלום</h2><div class="calc">
      <div class="l"><span>סכום ההזמנה</span><span>${money(b.total)}</span></div>
      <div class="l"><span>מקדמה ${num(p.depositPct)}%</span><span>${money(b.deposit)}</span></div>
      <div class="l"><span>התקבל עד היום</span><span>${money(paid)}</span></div>
      <div class="l tot"><span>יתרה לתשלום${b.balanceDue && paid < num(b.total) ? balWhen(p.balanceDaysBefore, b.balanceDue) : ''}</span><span>${money(Math.max(num(b.total) - paid, 0))}</span></div></div>
    <p class="small">${st.k === 'pending' ? 'התאריך ישוריין לאחר קבלת המקדמה.' : 'התאריך משוריין עבורכם.'}</p>
    ${policyDoc(p)}`,
    b.status === 'cancelled' ? 'ההזמנה הזו בוטלה.' : '');
});
route(/^\/booking\/([\w-]+)\/lists$/, id => {
  const b = byId('bookings', id); if (!b) return '<div class="empty">ההזמנה לא נמצאה.</div>';
  const w = byId('workshops', b.workshopId);
  const prep = (w && w.prep || []).filter(x => x.text);
  return letterhead('#/booking/' + b.id, 'רשימות לאירוע', `<span>${esc(b.clientName)} · ${esc(b.participants)} משתתפים</span><span>${shortD(b.eventDate)}</span>`,
    `<h2>${esc(b.workshopName)}</h2>
    <h2>רשימת קניות</h2>${scaledList(w && w.ingredients, b.participants, 'מצרך')}
    <h2>ציוד והעמסה</h2>${eqForWorkshop(w, b.participants)}
    <h2>דרישות ממקום האירוע</h2>${listOrTbd(w && w.venueRequirements)}
    <h2>הכנות מוקדמות</h2>${prep.length ? `<table class="tbl">${prep.map(x => `<tr><td>${esc(x.text)}</td><td class="num">${shortD(addDays(b.eventDate, -num(x.daysBefore)))}</td></tr>`).join('')}</table>` : TBD}`);
});

/* ================= מסמך תנאים לחתימה ================= */
const termsUrl = () => new URL('terms.html', location.href.split('#')[0]).href;
route(/^\/terms(?:\/([\w-]+))?$/, bid => {
  const b = bid ? byId('bookings', bid) : null;
  const o = b ? { name: b.clientName, order: b.quoteNumber, date: '' } : {};
  const msg = 'תנאי ההתקשרות ומדיניות הביטולים של TABLES: ' + termsUrl();
  const wa = waLink(b && b.phone, msg);
  return `<div class="actions no-print">
    <button class="btn primary" onclick="window.print()">הדפסה / שמירה כ-PDF</button>
    <a class="btn" href="docs/TABLES_terms.docx" download="TABLES_terms.docx">קובץ Word</a>
    <button class="btn" data-act="shareTerms">שיתוף קישור</button>
    <a class="btn" href="${esc(wa)}" target="_blank" rel="noopener">וואטסאפ${b && b.phone ? ' ל' + esc(b.clientName) : ''}</a>
    ${b ? `<a class="btn ghost" href="#/booking/${b.id}">חזרה</a>` : ''}</div>
  ${b ? '' : '<p class="small muted no-print">בהדפסה מתוך הזמנה, שם המזמין ומספר ההזמנה ממולאים מראש. הקישור ששולחים ללקוח פותח את המסמך בלי פרטים ובלי צורך בקוד כניסה.</p>'}
  <table class="lh"><thead><tr><td><div class="lh-head"><img src="brand/logo.png" alt="TABLES – חוויה קולינרית"></div></td></tr></thead>
  <tfoot><tr><td><div class="lh-foot">${esc(LH_FOOTER)}</div></td></tr></tfoot>
  <tbody><tr><td>${window.renderTablesTerms(o)}</td></tr></tbody></table>`;
});
ACTS.shareTerms = async () => {
  const url = termsUrl();
  try { if (navigator.share) { await navigator.share({ title: 'TABLES – תנאי התקשרות', url }); return; } } catch (e) { return; }
  try { await navigator.clipboard.writeText(url); toast('הקישור הועתק'); } catch (e) { prompt('הקישור למסמך:', url); }
};

/* ================= הזמנות ותשלומים ================= */
function createBooking(q) {
  const c = quoteCalc(q);
  const b = { id: uid('b'), quoteId: q.id, quoteNumber: q.number, createdAt: new Date().toISOString(), status: 'open',
    clientName: q.clientName, phone: q.phone || '', workshopId: q.workshopId, workshopName: q.workshopName,
    participants: q.participants, eventDate: q.eventDate, eventTime: q.eventTime || '', address: q.address || '',
    total: c.total, deposit: c.deposit, balanceDue: c.balanceDue, travel: c.travel,
    priceBreakdown: { base: c.base, addons: q.addons || [], travel: c.travel, discount: c.disc, manual: has(q.manualTotal) },
    policy: q.policy || policySnapshot(), payments: [], notes: q.notes || '', cancellation: null };
  save('bookings', b);
  makeAutoTasks(b);
  return b;
}
function makeAutoTasks(b) {
  const exist = DB.tasks.filter(t => t.bookingId === b.id);
  const put = (key, title, date, note) => {
    let t = exist.find(x => x.autoKey === key);
    if (t) { if (t.done) return; Object.assign(t, { title, date, note }); }
    else t = { id: uid('t'), title, date, note: note || '', done: false, auto: true, autoKey: key, bookingId: b.id };
    save('tasks', t);
  };
  const st = bookingStatus(b), paid = paidOf(b);
  if (st.k === 'pending') put('deposit', `גביית מקדמה ${money(num(b.deposit) - paid)} – ${b.clientName}`, today(), 'התאריך משוריין רק אחרי קבלת המקדמה');
  if (paid < num(b.total) && b.balanceDue) put('balance', `גביית יתרה ${money(num(b.total) - Math.max(paid, num(b.deposit)))} – ${b.clientName}`, b.balanceDue);
  const w = byId('workshops', b.workshopId);
  (w && w.prep || []).filter(p => p.text).forEach((p, i) => put('prep' + i, `${p.text} – ${b.clientName}`, addDays(b.eventDate, -num(p.daysBefore))));
  if (b.eventDate && has(S().followupMsg)) put('followup', `הודעת תודה ומשוב – ${b.clientName}`, addDays(b.eventDate, num(S().followupDaysAfter) || 1), 'ההודעה מוכנה לשליחה בוואטסאפ');
}
ACTS.copyFollowup = async () => { const m = S().followupMsg; try { await navigator.clipboard.writeText(m); toast('ההודעה הועתקה'); } catch (e) { prompt('ההודעה:', m); } };
function closeAutoTasks(b, keys, note) {
  DB.tasks.filter(t => t.bookingId === b.id && t.auto && !t.done && (!keys || keys.includes(t.autoKey))).forEach(t => {
    t.done = true; t.doneAt = new Date().toISOString(); if (note) t.note = note; save('tasks', t); });
}
/* הוספה מהירה של הזמנה שכבר סוכמה, בלי לעבור דרך הצעת מחיר. קישור עם נתונים ממלא את הטופס מראש. */
const b64uDecode = x => { try { return JSON.parse(decodeURIComponent(escape(atob(x.replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { return null; } };
function quickAdd(x, note) {
  const q = newQuote({ workshopId: x.w, eventDate: x.d, eventTime: x.t || '', participants: x.n, clientName: x.name || 'טרם הוגדר', phone: x.phone || '', address: x.address || '' });
  refreshFromCatalog(q);
  if (num(x.total) !== num(q.basePrice)) q.manualTotal = num(x.total);
  q.status = 'approved'; q.sentAt = new Date().toISOString(); q.notes = note || 'נוסף בהוספה מהירה של הזמנה שכבר סוכמה';
  save('quotes', q);
  const b = createBooking(q);
  if (num(x.paid) > 0) { b.payments = [{ id: uid('p'), date: today(), amount: num(x.paid), method: '', note: 'שולם לפני ההוספה לאפליקציה' }]; save('bookings', b); syncPaymentTasks(b); makeAutoTasks(b); }
  return b;
}
const inboxRow = it => ({ w: it.workshopId, d: it.eventDate, t: it.eventTime, n: num(it.participants), total: it.total, paid: num(it.paid), name: it.clientName, phone: it.phone, address: it.address });
// הזמנות ש-Claude הוסיף לתיקייה ב-Drive נפתחות כאן אוטומטית. הזמנה בלי סוג סדנה מחכה להשלמה במסך הבית.
let inboxBusy = false;
async function processInbox() {
  if (inboxBusy) return; inboxBusy = true;
  try {
    for (const it of DB.inbox.filter(x => x.status === 'new' && x.workshopId && byId('workshops', x.workshopId))) {
      let c; try { c = await api('claimInbox', { id: it.id }); } catch (e) { continue; }
      if (!c || !c.ok) continue;
      const b = quickAdd(inboxRow(it), 'נוסף אוטומטית מהזמנה ש-Claude רשם' + (it.notes ? ': ' + it.notes : ''));
      Object.assign(it, { status: 'done', bookingId: b.id }); save('inbox', it);
      toast('נוספה הזמנה: ' + (b.workshopName || '') + ' ' + shortD(b.eventDate));
    }
  } finally { inboxBusy = false; }
  if (!document.querySelector('form[data-editing]')) rerender();
}
route(/^\/inbox\/([\w-]+)$/, id => {
  const it = byId('inbox', id); if (!it) return '<div class="empty">ההזמנה לא נמצאה.</div>';
  if (it.status === 'done') return `<div class="card">ההזמנה כבר נוספה. <a href="#/bookings">להזמנות</a></div>`;
  return quickForm([inboxRow(it)], id);
});
route(/^\/booking\/quick(?:\/([\w-]+))?$/, data => quickForm(data ? b64uDecode(data) : null));
function quickForm(rows, inboxId) {
  if (!Array.isArray(rows) || !rows.length) rows = [{}];
  const ws = workshops();
  const fld = (i, k, label, type, v, extra) => `<label class="f"><span>${label}</span><input type="${type}" id="k${i}_${k}" value="${esc(v == null ? '' : v)}" ${extra || ''}></label>`;
  after(() => { $('#quickForm').onsubmit = e => { e.preventDefault();
    const items = rows.map((_, i) => ({ w: val(`k${i}_w`), d: val(`k${i}_d`), t: val(`k${i}_t`), n: num(val(`k${i}_n`)), name: val(`k${i}_name`), phone: val(`k${i}_phone`), address: val(`k${i}_address`), total: val(`k${i}_total`), paid: num(val(`k${i}_paid`)) }));
    const bad = items.findIndex(x => !x.w || !x.d || !x.n || !has(x.total));
    if (bad > -1) return toast(`בהזמנה ${bad + 1} חסרים סדנה, תאריך, משתתפים או מחיר`);
    items.forEach(x => quickAdd(x));
    if (inboxId) { const ib = byId('inbox', inboxId); if (ib) { ib.status = 'done'; save('inbox', ib); } }
    toast(items.length > 1 ? `נוספו ${items.length} הזמנות` : 'ההזמנה נוספה'); location.hash = '#/bookings'; }; });
  return `<h1>הוספת הזמנה שכבר סוכמה</h1><p class="sub">נפתחת הזמנה עם משימות גבייה והכנה, בלי לשלוח הצעת מחיר.</p>
  <form id="quickForm" data-editing="1">${rows.map((r, i) => `<div class="card">${rows.length > 1 ? `<h3>הזמנה ${i + 1}</h3>` : ''}
    <label class="f"><span>סדנה</span><select id="k${i}_w"><option value="">בחרי סדנה</option>${ws.map(w => `<option value="${esc(w.id)}" ${w.id === r.w ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>
    <div class="grid2">${fld(i, 'd', 'תאריך', 'date', r.d)}${fld(i, 't', 'שעה', 'time', r.t)}</div>
    <div class="grid2">${fld(i, 'n', 'משתתפים', 'number', r.n, 'inputmode="numeric"')}${fld(i, 'total', 'מחיר שסוכם (₪)', 'number', r.total, 'inputmode="numeric"')}</div>
    ${fld(i, 'paid', 'כבר שולם (₪)', 'number', r.paid || '', 'inputmode="numeric" placeholder="0"')}
    ${fld(i, 'name', 'שם הלקוח', 'text', r.name, 'placeholder="טרם הוגדר"')}
    <div class="grid2">${fld(i, 'phone', 'טלפון', 'tel', r.phone)}${fld(i, 'address', 'כתובת', 'text', r.address)}</div></div>`).join('')}
  <button class="btn primary" type="submit">${rows.length > 1 ? 'הוספת ההזמנות' : 'הוספת ההזמנה'}</button></form>`;
}
function bookingCard(b) {
  const st = bookingStatus(b);
  return `<a class="card link" href="#/booking/${b.id}"><div class="row between"><div class="grow"><b>${esc(b.clientName)}</b>
    <div class="small muted">${esc(b.workshopName)} · ${esc(b.participants)} משתתפים</div>
    <div class="small">${fmtD(b.eventDate)}${b.eventTime ? ' · ' + esc(b.eventTime) : ''}</div></div>
    <div style="text-align:end"><div style="font-weight:700">${money(b.total)}</div><span class="pill ${st.c}">${st.t}</span></div></div></a>`;
}
route(/^\/bookings(?:\/(past))?$/, past => {
  const t = today();
  const list = DB.bookings.filter(b => past ? (b.eventDate < t || b.status === 'cancelled' || b.status === 'done') : (b.eventDate >= t && b.status !== 'cancelled' && b.status !== 'done'))
    .sort((a, b) => past ? b.eventDate.localeCompare(a.eventDate) : a.eventDate.localeCompare(b.eventDate));
  return `<div class="row between"><h1>הזמנות</h1><a class="btn sm" href="#/booking/quick">+ הזמנה שכבר סוכמה</a></div>
  <div class="seg"><a href="#/bookings" class="${past ? '' : 'on'}">קרובות</a><a href="#/bookings/past" class="${past ? 'on' : ''}">עבר ומבוטלות</a></div>
  ${list.length ? list.map(bookingCard).join('') : `<div class="card empty">${past ? 'אין הזמנות קודמות.' : 'אין הזמנות קרובות. כל הזמנה נפתחת מהצעת מחיר שהלקוח אישר.'}</div>`}
  <a class="fab" href="#/quote/new" aria-label="הצעת מחיר חדשה">+</a>`;
});
function scaledList(rows, n, kind) {
  rows = (rows || []).filter(r => r.item);
  if (!rows.length) return TBD;
  return `<table class="tbl"><tr><th>${kind}</th><th class="num">כמות</th></tr>${rows.map(r => {
    const per = r.per === 'participant'; const q = has(r.qty) ? (per ? num(r.qty) * num(n) : num(r.qty)) : '';
    return `<tr><td>${esc(r.item)}${per ? ' <span class="small muted">(' + esc(r.qty) + ' למשתתף)</span>' : ''}</td><td class="num">${q === '' ? '<span class="tbd">טרם הוגדר</span>' : Math.round(q * 100) / 100 + ' ' + esc(r.unit || '')}</td></tr>`; }).join('')}</table>`;
}
route(/^\/booking\/([\w-]+)$/, id => {
  const b = byId('bookings', id); if (!b) return '<div class="empty">ההזמנה לא נמצאה.</div>';
  const st = bookingStatus(b), paid = paidOf(b), w = byId('workshops', b.workshopId), p = b.policy || policySnapshot();
  const cost = costEstimate(w, b.participants);
  const cc = b.status !== 'cancelled' ? cancelCalc(b) : null;
  after(() => { const f = $('#payForm'); if (f) f.onsubmit = e => { e.preventDefault(); const amount = num(val('payAmount')); if (!amount) return toast('צריך סכום');
    b.payments = (b.payments || []).concat([{ id: uid('p'), date: val('payDate') || today(), amount, method: val('payMethod'), note: val('payNote') }]);
    save('bookings', b); syncPaymentTasks(b); toast('התשלום נרשם'); rerender(); }; });
  return `<h1>${esc(b.clientName)} <span class="pill ${st.c}">${st.t}</span></h1>
  <div class="sub">${esc(b.workshopName)} · הצעה #${esc(b.quoteNumber)}</div>
  ${st.k === 'pending' ? '<div class="note">התאריך עוד לא משוריין. הוא ישוריין אחרי קבלת המקדמה.</div>' : ''}
  <div class="card"><dl class="kv">
    <dt>מועד</dt><dd>${fmtD(b.eventDate)}${b.eventTime ? ' · ' + esc(b.eventTime) : ''}</dd>
    <dt>משתתפים</dt><dd>${esc(b.participants)}</dd><dt>כתובת</dt><dd>${show(b.address)}</dd>
    <dt>טלפון</dt><dd dir="ltr" style="text-align:right">${b.phone ? `<a href="tel:${esc(b.phone)}">${esc(b.phone)}</a>` : TBD}</dd>
    ${b.notes ? `<dt>הערות</dt><dd>${esc(b.notes)}</dd>` : ''}
  </dl><div class="actions" style="margin-bottom:0"><a class="btn sm" href="#/booking/${b.id}/edit">עריכת פרטים</a><a class="btn sm" href="#/quote/${b.quoteId}">ההצעה</a><a class="btn sm" href="#/booking/${b.id}/print">אישור הזמנה</a><a class="btn sm" href="#/terms/${b.id}">תנאים לחתימה</a><a class="btn sm" href="${esc(waLink(b.phone, S().followupMsg))}" target="_blank" rel="noopener">הודעת תודה</a><a class="btn sm" href="#/booking/${b.id}/lists">רשימות להדפסה</a></div></div>

  <h2>תשלומים</h2>
  <div class="card"><div class="calc">
    <div class="l"><span>סכום ההזמנה</span><span>${money(b.total)}</span></div>
    <div class="l"><span>מקדמה (${num(p.depositPct)}%)</span><span>${money(b.deposit)} ${paid >= num(b.deposit) ? '<span class="pill ok">התקבלה</span>' : ''}</span></div>
    <div class="l"><span>יתרה${balWhen(p.balanceDaysBefore, b.balanceDue)}</span><span>${money(num(b.total) - num(b.deposit))}</span></div>
    <div class="l"><span>שולם עד עכשיו</span><span>${money(paid)}</span></div>
    <div class="l tot"><span>נותר לתשלום</span><span>${money2(num(b.total) - paid)}</span></div>
  </div>
  ${(b.payments || []).length ? `<ul class="list" style="margin-top:8px">${b.payments.map(x => `<li><div class="grow">${money(x.amount)} <span class="small muted">${shortD(x.date)}${x.method ? ' · ' + esc(x.method) : ''}${x.note ? ' · ' + esc(x.note) : ''}</span></div><button class="btn ghost sm" data-act="delPay" data-b="${b.id}" data-id="${x.id}" aria-label="מחיקת תשלום">✕</button></li>`).join('')}</ul>` : ''}
  ${b.status !== 'cancelled' ? `<details class="sec" style="margin:12px 0 0"><summary>רישום תשלום</summary><form class="in" id="payForm" data-editing="1">
    <div class="grid2"><label class="f"><span>סכום (₪)</span><input type="number" inputmode="numeric" id="payAmount" value="${paid < num(b.deposit) ? num(b.deposit) - paid : Math.max(num(b.total) - paid, 0)}"></label>
    <label class="f"><span>תאריך</span><input type="date" id="payDate" value="${today()}"></label></div>
    <label class="f"><span>אמצעי תשלום</span><input type="text" id="payMethod" placeholder="העברה, ביט, מזומן…"></label>
    <label class="f"><span>הערה</span><input type="text" id="payNote"></label>
    <button class="btn primary" type="submit">רישום</button></form></details>` : ''}
  </div>

  <h2>הכנות לאירוע</h2>
  <details class="sec"><summary>רשימת קניות</summary><div class="in">${scaledList(w && w.ingredients, b.participants, 'מצרך')}</div></details>
  <details class="sec"><summary>ציוד והעמסה</summary><div class="in">${eqForWorkshop(w, b.participants)}</div></details>
  <details class="sec"><summary>דרישות ממקום האירוע</summary><div class="in">${listOrTbd(w && w.venueRequirements)}</div></details>
  <details class="sec"><summary>רווחיות משוערת</summary><div class="in">${cost === null ? `<p>${TBD}: עלות חומרי הגלם של הסדנה עוד לא הוזנה בקטלוג.</p>` :
    `<div class="calc"><div class="l"><span>הכנסה (בלי נסיעה)</span><span>${money(num(b.total) - num(b.travel))}</span></div><div class="l neg"><span>עלות משוערת</span><span>−${money(cost)}</span></div><div class="l tot"><span>רווח משוער</span><span>${money2(num(b.total) - num(b.travel) - cost)}</span></div></div><p class="small muted">הערכה לפי העלויות שבקטלוג היום.</p>`}</div></details>
  <div class="actions"><button class="btn sm" data-act="regenTasks" data-id="${b.id}">עדכון משימות אוטומטיות</button></div>

  <h2>סטטוס וביטול</h2>
  ${b.status === 'cancelled' ? `<div class="card"><b>ההזמנה בוטלה</b> ב-${shortD((b.cancellation || {}).at || '')}.
     <div class="calc" style="margin-top:8px"><div class="l"><span>דמי ביטול</span><span>${money((b.cancellation || {}).fee)}</span></div><div class="l"><span>${num((b.cancellation || {}).refund) >= 0 ? 'החזר ללקוח' : 'הלקוח צריך להשלים'}</span><span>${money(Math.abs(num((b.cancellation || {}).refund)))}</span></div></div>
     ${(b.cancellation || {}).note ? `<p class="small">${esc(b.cancellation.note)}</p>` : ''}</div>`
  : `<div class="actions">${b.eventDate <= today() && b.status !== 'done' ? `<button class="btn" data-act="bDone" data-id="${b.id}">סימון שהאירוע התקיים</button>` : ''}
     <a class="btn danger" href="#/booking/${b.id}/cancel">ביטול הזמנה…</a></div>
     ${cc ? `<p class="small muted">אם תבוטל עכשיו: ${cc.late ? `בתוך ${num(p.freeCancelHours)} שעות, דמי ביטול ${money(cc.fee)}` : 'החזר מלא, ללא דמי ביטול'}.</p>` : ''}`}
  `;
});
const listOrTbd = l => has((l || []).filter(Boolean)) ? `<ul class="bul">${l.filter(Boolean).map(x => `<li>${esc(typeof x === 'string' ? x : x.text)}</li>`).join('')}</ul>` : TBD;
function syncPaymentTasks(b) {
  const paid = paidOf(b);
  if (paid >= num(b.deposit)) closeAutoTasks(b, ['deposit']);
  if (paid >= num(b.total)) closeAutoTasks(b, ['balance']);
}
ACTS.delPay = d => { const b = byId('bookings', d.b); if (!confirm('למחוק את רישום התשלום?')) return; b.payments = b.payments.filter(x => x.id !== d.id); save('bookings', b); rerender(); };
ACTS.regenTasks = d => { const b = byId('bookings', d.id); makeAutoTasks(b); syncPaymentTasks(b); toast('המשימות עודכנו'); rerender(); };
ACTS.bDone = d => { const b = byId('bookings', d.id); b.status = 'done'; save('bookings', b); rerender(); };

route(/^\/booking\/([\w-]+)\/edit$/, id => {
  const b = byId('bookings', id); if (!b) return '<div class="empty">ההזמנה לא נמצאה.</div>';
  after(() => { $('#bForm').onsubmit = e => { e.preventDefault();
    const dateChanged = val('b_eventDate') !== b.eventDate;
    ['clientName','phone','eventDate','eventTime','address','notes'].forEach(k => b[k] = val('b_' + k));
    if (dateChanged) b.balanceDue = addDays(b.eventDate, -num((b.policy || {}).balanceDaysBefore));
    save('bookings', b); if (dateChanged) makeAutoTasks(b); toast('נשמר'); location.hash = '#/booking/' + b.id; }; });
  return `<h1>עריכת הזמנה</h1><form class="card" id="bForm" data-editing="1">
    <label class="f"><span>שם הלקוח</span><input type="text" id="b_clientName" value="${esc(b.clientName)}"></label>
    <label class="f"><span>טלפון</span><input type="tel" dir="ltr" id="b_phone" value="${esc(b.phone)}"></label>
    <div class="grid2"><label class="f"><span>תאריך</span><input type="date" id="b_eventDate" value="${esc(b.eventDate)}"></label>
    <label class="f"><span>שעה</span><input type="time" id="b_eventTime" value="${esc(b.eventTime)}"></label></div>
    <label class="f"><span>כתובת</span><input type="text" id="b_address" value="${esc(b.address)}"></label>
    <label class="f"><span>הערות</span><textarea id="b_notes">${esc(b.notes)}</textarea></label>
    <p class="small muted">הסכומים נשמרו מההצעה שאושרה ולא משתנים כאן. לשינוי מחיר כדאי ליצור הצעה חדשה.</p>
    <div class="actions"><button class="btn primary" type="submit">שמירה</button><a class="btn" href="#/booking/${b.id}">ביטול</a></div></form>`;
});

route(/^\/booking\/([\w-]+)\/cancel$/, id => {
  const b = byId('bookings', id); if (!b || b.status === 'cancelled') return '<div class="empty">אין מה לבטל.</div>';
  const p = b.policy || policySnapshot();
  const nowLocal = (() => { const d = new Date(); return ymd(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); })();
  const upd = () => { const c = cancelCalc(b, val('cWhen'));
    $('#cCalc').innerHTML = `<div class="calc">
      <div class="l"><span>זמן עד האירוע</span><span>${c.hours < 0 ? 'אחרי מועד האירוע' : Math.floor(c.hours) + ' שעות'}</span></div>
      <div class="l"><span>סכום ההזמנה</span><span>${money(b.total)}</span></div>
      <div class="l"><span>שולם</span><span>${money(c.paid)}</span></div>
      <div class="l"><span>דמי ביטול ${c.late ? num(p.lateCancelFeePct) + '%' : '(ללא)'}</span><span>${money(c.fee)}</span></div>
      <div class="l tot"><span>${c.refund >= 0 ? 'החזר ללקוח' : 'הלקוח צריך להשלים'}</span><span>${money(Math.abs(c.refund))}</span></div></div>
      ${!b.eventTime ? '<p class="small muted">להזמנה לא הוזנה שעה, אז החישוב הוא לפי תחילת יום האירוע.</p>' : ''}`;
    $('#cFee').value = c.fee; };
  after(() => { upd(); $('#cWhen').oninput = upd;
    $('#cForm').onsubmit = e => { e.preventDefault();
      if (!$('#cOk').checked) return toast('צריך לסמן אישור ידני');
      const fee = num(val('cFee')); const paid = paidOf(b);
      b.status = 'cancelled'; b.cancellation = { at: val('cWhen') || nowLocal, fee, refund: paid - fee, computedFee: cancelCalc(b, val('cWhen')).fee, note: val('cNote'), confirmedAt: new Date().toISOString() };
      save('bookings', b); closeAutoTasks(b, null, 'בוטל עם ההזמנה'); toast('ההזמנה סומנה כמבוטלת'); location.hash = '#/booking/' + b.id; }; });
  return `<h1>ביטול הזמנה</h1><div class="sub">${esc(b.clientName)} · ${fmtD(b.eventDate)}</div>
  <form class="card" id="cForm" data-editing="1">
    <label class="f"><span>מועד הודעת הביטול</span><input type="datetime-local" id="cWhen" value="${nowLocal}"></label>
    <div id="cCalc"></div>
    <label class="f" style="margin-top:12px"><span>דמי ביטול סופיים (אפשר לשנות)</span><input type="number" inputmode="numeric" id="cFee"></label>
    <label class="f"><span>הערה</span><input type="text" id="cNote"></label>
    <p class="small muted">${esc(p.policyLegalNote || '')}</p>
    <label class="row" style="margin:10px 0 14px"><input type="checkbox" id="cOk" style="width:22px;height:22px"> <span>בדקתי ואני מאשרת את הביטול ואת הסכומים</span></label>
    <div class="actions"><button class="btn danger" type="submit">אישור ביטול</button><a class="btn" href="#/booking/${b.id}">חזרה</a></div>
  </form>`;
});

/* ================= קטלוג סדנאות ================= */
route(/^\/workshops$/, () => `<h1>קטלוג סדנאות</h1><p class="sub">המחירים הם לקבוצה, לא למשתתף. מעל 30 משתתפים נדרשת הצעה מותאמת.</p>
  ${workshops().map(w => `<a class="card link" href="#/workshop/${w.id}">
    ${w.image ? `<img class="ws-img" src="${esc(w.image)}" alt="" loading="lazy">` : ''}
    <h3>${esc(w.name)}</h3>
    <div class="row wrap small">${TIERS.map(t => `<span class="pill gray">${t.label.replace(' משתתפים', '')}: ${has((w.prices || {})[t.k]) ? money(w.prices[t.k]) : 'טרם הוגדר'}</span>`).join('')}</div></a>`).join('') || '<div class="card empty">הקטלוג ייטען אחרי החיבור לגיליון.</div>'}
  <div class="card"><h3>מחירון רשמי</h3><table class="tbl"><tr><th>משתתפים</th>${workshops().map(w => `<th class="num">${esc(w.name.replace('סדנת ', ''))}</th>`).join('')}</tr>
    ${TIERS.map(t => `<tr><td>${t.label.replace(' משתתפים', '')}</td>${workshops().map(w => `<td class="num">${has((w.prices || {})[t.k]) ? money(w.prices[t.k]) : '—'}</td>`).join('')}</tr>`).join('')}</table></div>`);

const WS_LISTS = {
  content: { title: 'תכולת הסדנה', kind: 'text' },
  addons: { title: 'תוספות אפשריות בתשלום', kind: 'rows', cols: [['name', 'תוספת', 'text'], ['price', 'מחיר ₪', 'number']] },
  ingredients: { title: 'רשימת מצרכים וכמויות', kind: 'rows', cols: [['item', 'מצרך', 'text'], ['qty', 'כמות', 'number'], ['unit', 'יחידה', 'text'], ['per', '', 'per']] },
  equipment: { title: 'רשימת ציוד והעמסה', kind: 'rows', cols: [['item', 'פריט', 'text'], ['qty', 'כמות', 'number'], ['per', '', 'per']] },
  venueRequirements: { title: 'דרישות ממקום האירוע', kind: 'text' },
  prep: { title: 'רשימת הכנות מוקדמות', kind: 'rows', cols: [['text', 'הכנה', 'text'], ['daysBefore', 'ימים לפני', 'number']] },
};
function rowsTable(rows, cols) {
  rows = (rows || []).filter(r => r && Object.values(r).some(has));
  if (!rows.length) return TBD;
  return `<table class="tbl"><tr>${cols.map(c => `<th>${c[2] === 'per' ? 'לפי' : c[1]}</th>`).join('')}</tr>${rows.map(r => `<tr>${cols.map(c => `<td>${
    c[2] === 'per' ? (r.per === 'participant' ? 'משתתף' : 'אירוע') : c[0] === 'price' && has(r.price) ? money(r.price) : show(r[c[0]])}</td>`).join('')}</tr>`).join('')}</table>`;
}
route(/^\/workshop\/([\w-]+)$/, id => {
  const w = byId('workshops', id); if (!w) return '<div class="empty">הסדנה לא נמצאה.</div>';
  const sec = (title, body, open) => `<details class="sec" ${open ? 'open' : ''}><summary>${title}</summary><div class="in">${body}</div></details>`;
  const prof = TIERS.map(t => { const price = (w.prices || {})[t.k]; const cost = costEstimate(w, t.max);
    return `<tr><td>${t.label.replace(' משתתפים', '')}</td><td class="num">${has(price) ? money(price) : '—'}</td><td class="num">${cost === null ? '<span class="tbd">טרם הוגדר</span>' : money(cost)}</td><td class="num">${cost === null || !has(price) ? '—' : money2(num(price) - cost)}</td></tr>`; }).join('');
  return `<div class="row between"><h1>${esc(w.name)}</h1><div class="row"><a class="btn sm" href="#/workshop/${w.id}/print">דף סדנה</a><a class="btn sm" href="#/workshop/${w.id}/edit">עריכה</a></div></div>
  ${w.image ? `<img class="ws-img" src="${esc(w.image)}" alt="">` : `<div class="ws-img"><img src="brand/logo-sm.webp" alt="" style="width:60%;height:auto"></div>`}
  <div class="card"><dl class="kv"><dt>תיאור</dt><dd>${show(w.description)}</dd><dt>קהל יעד</dt><dd>${show(w.audience)}</dd><dt>משך</dt><dd>${show(w.duration)}</dd></dl></div>
  ${sec('מחירון לפי כמות משתתפים', `<table class="tbl">${TIERS.map(t => `<tr><td>${t.label}</td><td class="num">${has((w.prices || {})[t.k]) ? money(w.prices[t.k]) : TBD}</td></tr>`).join('')}<tr><td>מעל 30</td><td class="num">הצעה מותאמת</td></tr></table><p class="small muted">מחיר לקבוצה.</p>`, true)}
  ${sec('תכולת הסדנה' + (w.contentNote ? ` <span class="pill clay">${esc(w.contentNote)}</span>` : ''), listOrTbd(w.content))}
  ${sec('תוספות אפשריות בתשלום', rowsTable(w.addons, WS_LISTS.addons.cols))}
  ${sec('עלויות חומרי גלם', `<dl class="kv"><dt>למשתתף</dt><dd>${has(w.costPerParticipant) ? money(w.costPerParticipant) : TBD}</dd><dt>קבועות לאירוע</dt><dd>${has(w.fixedCost) ? money(w.fixedCost) : TBD}</dd></dl>`)}
  ${sec('רשימת מצרכים וכמויות', rowsTable(w.ingredients, WS_LISTS.ingredients.cols))}
  ${sec('רשימת ציוד והעמסה', eqChecklist(eqFor(w.id)) + `<p class="small muted">הרשימה מגיעה מ<a href="#/equipment">רשימת הציוד</a>.</p>` + ((w.equipment || []).filter(r => r.item).length ? '<h3 class="eqg">ציוד נוסף לסדנה</h3>' + rowsTable(w.equipment, WS_LISTS.equipment.cols) : ''))}
  ${sec('דרישות ממקום האירוע', listOrTbd(w.venueRequirements))}
  ${sec('רשימת הכנות מוקדמות', rowsTable(w.prep, WS_LISTS.prep.cols))}
  ${sec('תבנית הצעת מחיר', has(w.quoteTemplate) ? `<p style="white-space:pre-line;margin:0">${esc(w.quoteTemplate)}</p>` : TBD)}
  ${sec('חישוב רווחיות', `<table class="tbl"><tr><th>מדרגה</th><th class="num">מחיר</th><th class="num">עלות*</th><th class="num">רווח</th></tr>${prof}</table><p class="small muted">*עלות לפי המקסימום במדרגה: עלות למשתתף × משתתפים + עלויות קבועות. בלי נסיעה.</p>`)}`;
});
route(/^\/workshop\/([\w-]+)\/edit$/, id => {
  const w = byId('workshops', id); if (!w) return '<div class="empty">הסדנה לא נמצאה.</div>';
  const W = JSON.parse(JSON.stringify(w));
  const rowsEd = key => { const d = WS_LISTS[key]; const rows = (W[key] || []).length ? W[key] : [{}];
    return `<div data-rows="${key}">${rows.map(r => `<div class="rowedit">${d.cols.map(c => c[2] === 'per'
      ? `<select data-k="per" style="max-width:96px"><option value="event" ${r.per !== 'participant' ? 'selected' : ''}>לאירוע</option><option value="participant" ${r.per === 'participant' ? 'selected' : ''}>למשתתף</option></select>`
      : `<input type="${c[2]}" ${c[2] === 'number' ? 'inputmode="decimal" style="max-width:84px"' : ''} placeholder="${c[1]}" data-k="${c[0]}" value="${esc(r[c[0]])}">`).join('')}<button type="button" class="x" data-act="rowDel" aria-label="הסרה">✕</button></div>`).join('')}</div>
      <button type="button" class="btn sm" data-act="rowAdd" data-key="${key}">+ שורה</button>`; };
  const textEd = key => `<textarea id="w_${key}" placeholder="כל שורה – פריט">${esc((W[key] || []).join('\n'))}</textarea>`;
  after(() => { $('#wForm').onsubmit = e => { e.preventDefault();
    ['name','image','description','audience','duration','quoteTemplate','costPerParticipant','fixedCost','contentNote'].forEach(k => W[k] = val('w_' + k));
    W.prices = { t10: val('w_t10'), t20: val('w_t20'), t30: val('w_t30') };
    Object.keys(WS_LISTS).forEach(k => {
      if (WS_LISTS[k].kind === 'text') W[k] = val('w_' + k).split('\n').map(s => s.trim()).filter(Boolean);
      else W[k] = [...document.querySelectorAll(`[data-rows="${k}"] .rowedit`)].map(r => { const o = {}; r.querySelectorAll('[data-k]').forEach(i => o[i.dataset.k] = i.value.trim()); return o; })
        .filter(o => Object.entries(o).some(([kk, v]) => kk !== 'per' && v));
    });
    if (!W.name) return toast('צריך שם לסדנה');
    save('workshops', W); toast('הסדנה נשמרה. הצעות שכבר נשלחו לא משתנות.'); location.hash = '#/workshop/' + W.id; }; });
  return `<h1>עריכת סדנה</h1><form id="wForm" data-editing="1">
  <div class="card">
    <label class="f"><span>שם הסדנה</span><input type="text" id="w_name" value="${esc(W.name)}"></label>
    <label class="f"><span>קישור לתמונה</span><input type="url" dir="ltr" id="w_image" value="${esc(W.image)}" placeholder="https://…"></label>
    <label class="f"><span>תיאור הסדנה</span><textarea id="w_description">${esc(W.description)}</textarea></label>
    <label class="f"><span>קהל יעד</span><input type="text" id="w_audience" value="${esc(W.audience)}"></label>
    <label class="f"><span>משך הפעילות</span><input type="text" id="w_duration" value="${esc(W.duration)}"></label>
  </div>
  <div class="card"><h3>מחירון לקבוצה (₪)</h3><div class="grid3">
    ${TIERS.map(t => `<label class="f"><span>${t.label.replace(' משתתפים', '')}</span><input type="number" inputmode="numeric" id="w_${t.k}" value="${esc((W.prices || {})[t.k])}"></label>`).join('')}</div>
    <p class="small muted" style="margin:0">שינוי מחיר משפיע רק על הצעות חדשות וטיוטות. הצעות שנשלחו והזמנות שנסגרו נשארות כמו שהיו.</p></div>
  <div class="card"><h3>תכולת הסדנה</h3>${textEd('content')}
    <label class="f" style="margin-top:8px"><span>הערה לתכולה (למשל: טיוטה ראשונית)</span><input type="text" id="w_contentNote" value="${esc(W.contentNote)}"></label></div>
  <div class="card"><h3>תוספות אפשריות בתשלום</h3>${rowsEd('addons')}</div>
  <div class="card"><h3>עלויות חומרי גלם</h3><div class="grid2">
    <label class="f"><span>עלות למשתתף (₪)</span><input type="number" inputmode="decimal" id="w_costPerParticipant" value="${esc(W.costPerParticipant)}"></label>
    <label class="f"><span>עלויות קבועות לאירוע (₪)</span><input type="number" inputmode="decimal" id="w_fixedCost" value="${esc(W.fixedCost)}"></label></div></div>
  <div class="card"><h3>רשימת מצרכים וכמויות</h3>${rowsEd('ingredients')}</div>
  <div class="card"><h3>ציוד נוסף לסדנה</h3><p class="small muted">הציוד הקבוע של הסדנה מנוהל ב<a href="#/equipment">רשימת הציוד</a>. כאן מוסיפים רק ציוד שתלוי בכמות המשתתפים.</p>${rowsEd('equipment')}</div>
  <div class="card"><h3>דרישות ממקום האירוע</h3>${textEd('venueRequirements')}</div>
  <div class="card"><h3>רשימת הכנות מוקדמות</h3><p class="small muted" style="margin-top:0">כל הכנה הופכת למשימה אוטומטית בכל הזמנה, לפי מספר הימים לפני האירוע.</p>${rowsEd('prep')}</div>
  <div class="card"><h3>תבנית הצעת מחיר</h3><textarea id="w_quoteTemplate" placeholder="פסקת פתיחה שתופיע בהצעת המחיר">${esc(W.quoteTemplate)}</textarea></div>
  <div class="actions"><button class="btn primary" type="submit">שמירה</button><a class="btn" href="#/workshop/${W.id}">ביטול</a></div>
  </form>`;
});
ACTS.rowDel = (d, el) => { const box = el.closest('[data-rows]'); const r = el.closest('.rowedit'); if (box.querySelectorAll('.rowedit').length > 1) r.remove(); else r.querySelectorAll('input').forEach(i => i.value = ''); };
ACTS.rowAdd = (d, el) => { const box = document.querySelector(`[data-rows="${d.key}"]`); const last = box.lastElementChild; const n = last.cloneNode(true);
  n.querySelectorAll('input').forEach(i => i.value = ''); box.appendChild(n); n.querySelector('input').focus(); };

/* ================= עוד ================= */
route(/^\/more$/, () => {
  const t = today();
  const fu = DB.inquiries.filter(i => i.followUp && i.followUp <= t && !['closed','lost'].includes(i.status)).length;
  return `<h1>עוד</h1><div class="card menu">
    <a href="#/workshops">קטלוג סדנאות ומחירון <span class="muted">${DB.workshops.length} סדנאות</span></a>
    <a href="#/inquiries">פניות <span class="muted">${fu ? fu + ' למעקב היום' : DB.inquiries.filter(i => !['closed','lost'].includes(i.status)).length + ' פתוחות'}</span></a>
    <a href="#/marketing">לוח שיווק שבועי <span class="muted">‹</span></a>
    <a href="#/ideas">בנק רעיונות <span class="muted">${DB.ideas.length}</span></a>
    <a href="#/equipment">רשימת ציוד <span class="muted">${DB.equipment.length} פריטים</span></a>
    <a href="#/terms">מסמך תנאים לחתימה <span class="muted">לשליחה ללקוח</span></a>
    <a href="#/settings">מדיניות תשלומים וביטולים <span class="muted">‹</span></a>
    <a href="#/connection">חיבור וסנכרון <span class="muted">${queue.length ? queue.length + ' ממתינים' : 'מסונכרן'}</span></a>
  </div>`;
});

/* ================= פניות ================= */
const ISTAT = { new: ['חדשה', 'clay'], working: ['בטיפול', 'warn'], quoted: ['נשלחה הצעה', 'ok'], closed: ['נסגרה הזמנה', 'gray'], lost: ['לא רלוונטית', 'gray'] };
function inqCard(i) { const s = ISTAT[i.status || 'new']; const w = byId('workshops', i.workshopId); const late = i.followUp && i.followUp < today() && !['closed','lost'].includes(i.status);
  return `<a class="card link" href="#/inquiry/${i.id}"><div class="row between"><div class="grow"><b>${esc(i.name || 'ללא שם')}</b>
   <div class="small muted">${w ? esc(w.name) : ''}${i.participants ? ' · ' + esc(i.participants) + ' משתתפים' : ''}${i.eventDate ? ' · ' + shortD(i.eventDate) : ''}</div>
   ${i.followUp ? `<div class="small ${late ? '' : 'muted'}" style="${late ? 'color:var(--bad)' : ''}">מעקב: ${shortD(i.followUp)}</div>` : ''}</div>
   <span class="pill ${s[1]}">${s[0]}</span></div></a>`; }
route(/^\/inquiries$/, () => {
  const open = DB.inquiries.filter(i => !['closed','lost'].includes(i.status)).sort((a, b) => (a.followUp || '9').localeCompare(b.followUp || '9'));
  const closed = DB.inquiries.filter(i => ['closed','lost'].includes(i.status));
  return `<h1>פניות</h1>${open.length ? open.map(inqCard).join('') : '<div class="card empty">אין פניות פתוחות.</div>'}
  ${closed.length ? `<details class="sec"><summary>סגורות (${closed.length})</summary><div class="in">${closed.map(inqCard).join('')}</div></details>` : ''}
  <a class="fab" href="#/inquiry/new" aria-label="פנייה חדשה">+</a>`;
});
route(/^\/inquiry\/(new|[\w-]+)$/, id => {
  const i = id === 'new' ? { id: uid('i'), createdAt: today(), status: 'new', name: '', phone: '', source: '', workshopId: '', participants: '', eventDate: '', followUp: addDays(today(), 2), notes: '' } : byId('inquiries', id);
  if (!i) return '<div class="empty">הפנייה לא נמצאה.</div>';
  after(() => { $('#iForm').onsubmit = e => { e.preventDefault();
    ['name','phone','source','workshopId','participants','eventDate','followUp','notes','status'].forEach(k => i[k] = val('i_' + k));
    save('inquiries', i); toast('נשמר'); if (e.submitter && e.submitter.dataset.quote) location.hash = '#/quote/new?inq=' + i.id; else location.hash = '#/inquiries'; }; });
  return `<h1>${id === 'new' ? 'פנייה חדשה' : esc(i.name || 'פנייה')}</h1><form class="card" id="iForm" data-editing="1">
    <label class="f"><span>שם</span><input type="text" id="i_name" value="${esc(i.name)}"></label>
    <label class="f"><span>טלפון</span><input type="tel" dir="ltr" id="i_phone" value="${esc(i.phone)}"></label>
    ${i.phone && id !== 'new' ? `<div class="actions" style="margin-top:-4px"><a class="btn sm" href="tel:${esc(i.phone)}">חיוג</a></div>` : ''}
    <label class="f"><span>מאיפה הגיעה הפנייה</span><input type="text" id="i_source" value="${esc(i.source)}" placeholder="אינסטגרם, המלצה, וואטסאפ…"></label>
    <label class="f"><span>סדנה מבוקשת</span><select id="i_workshopId"><option value="">לא ידוע</option>${workshops().map(w => `<option value="${w.id}" ${w.id === i.workshopId ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>
    <div class="grid2"><label class="f"><span>משתתפים</span><input type="number" inputmode="numeric" id="i_participants" value="${esc(i.participants)}"></label>
    <label class="f"><span>תאריך אירוע</span><input type="date" id="i_eventDate" value="${esc(i.eventDate)}"></label>
    <label class="f"><span>תאריך מעקב</span><input type="date" id="i_followUp" value="${esc(i.followUp)}"></label>
    <label class="f"><span>סטטוס</span><select id="i_status">${Object.entries(ISTAT).map(([k, v]) => `<option value="${k}" ${k === i.status ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label></div>
    <label class="f"><span>הערות</span><textarea id="i_notes">${esc(i.notes)}</textarea></label>
    <div class="actions"><button class="btn primary" type="submit">שמירה</button><button class="btn" type="submit" data-quote="1">שמירה ויצירת הצעת מחיר</button>
    ${id !== 'new' ? `<button class="btn danger" type="button" data-act="del" data-c="inquiries" data-id="${i.id}" data-back="1">מחיקה</button>` : ''}</div></form>`;
});

/* ================= רשימות פשוטות: רעיונות וציוד ================= */
function simpleList(c, title, fields, empty) {
  const items = DB[c].slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  after(() => { $('#sForm').onsubmit = e => { e.preventDefault(); const o = { id: uid(c[0]), createdAt: new Date().toISOString() };
    fields.forEach(f => o[f[0]] = val('s_' + f[0])); if (!o[fields[0][0]]) return toast('השדה הראשון ריק'); save(c, o); toast('נוסף'); rerender(); }; });
  return `<h1>${title}</h1>
  <form class="card" id="sForm" data-editing="1">${fields.map(f => f[2] === 'area' ? `<label class="f"><span>${f[1]}</span><textarea id="s_${f[0]}" style="min-height:64px"></textarea></label>`
    : `<label class="f"><span>${f[1]}</span><input type="${f[2] || 'text'}" id="s_${f[0]}"></label>`).join('')}<button class="btn primary" type="submit">הוספה</button></form>
  ${items.length ? `<div class="card"><ul class="list">${items.map(o => `<li><div class="grow"><div><b>${esc(o[fields[0][0]])}</b></div>
    <div class="small muted">${fields.slice(1).map(f => o[f[0]] ? esc(o[f[0]]) : '').filter(Boolean).join(' · ')}</div></div>
    <button class="btn ghost sm" data-act="del" data-c="${c}" data-id="${o.id}" aria-label="מחיקה">✕</button></li>`).join('')}</ul></div>` : `<div class="card empty">${empty}</div>`}`;
}
route(/^\/ideas$/, () => simpleList('ideas', 'בנק רעיונות', [['text', 'רעיון', 'area'], ['category', 'נושא (סדנה, שיווק, מוצר…)']], 'עוד אין רעיונות.'));

/* ================= רשימת ציוד ================= */
const eqScope = e => String(e.scope || 'all').trim() || 'all';
const eqFor = wid => DB.equipment.filter(e => e.item && (eqScope(e) === 'all' || eqScope(e).split(/\s+/).includes(wid)));
const eqScopeLabel = e => eqScope(e) === 'all' ? 'כל הסדנאות' : eqScope(e).split(/\s+/).map(id => (byId('workshops', id) || {}).name || id).join(', ');
function eqGroups(items) {
  const g = new Map();
  items.slice().sort((a, b) => num(a.sort) - num(b.sort)).forEach(e => { const k = e.group || 'כללי'; if (!g.has(k)) g.set(k, []); g.get(k).push(e); });
  return [...g.entries()];
}
const eqQty = e => [has(e.qty) ? esc(e.qty) : '', e.note ? esc(e.note) : ''].filter(Boolean).join(' · ');
function eqChecklist(items) {
  if (!items.length) return TBD;
  return eqGroups(items).map(([g, list]) => `<h3 class="eqg">${esc(g)}</h3><ul class="checks">${list.map(e =>
    `<li><span class="box"></span><span class="grow">${esc(e.item)}</span><span class="small muted">${eqQty(e)}</span></li>`).join('')}</ul>`).join('');
}
function eqForWorkshop(w, n) {
  const extra = (w && w.equipment || []).filter(r => r.item);
  return eqChecklist(w ? eqFor(w.id) : []) + (extra.length ? `<h3 class="eqg">ציוד נוסף לסדנה</h3>${scaledList(extra, n, 'פריט')}` : '');
}
route(/^\/equipment$/, () => {
  const groups = eqGroups(DB.equipment.filter(e => e.item));
  return `<div class="row between"><h1>רשימת ציוד</h1><div class="row"><a class="btn sm" href="#/equipment/print">הדפסה</a><a class="btn sm primary" href="#/equipment/new">+ פריט</a></div></div>
  <p class="sub">כל הזמנה מקבלת אוטומטית את הציוד של הסדנה שלה, ברשימות להדפסה.</p>
  ${groups.length ? groups.map(([g, list]) => `<div class="card"><h3>${esc(g)} <span class="small muted">${esc(eqScopeLabel(list[0]))}</span></h3><ul class="list">${list.map(e =>
    `<li><div class="grow"><b>${esc(e.item)}</b>${eqQty(e) || e.location ? `<div class="small muted">${[eqQty(e), e.location ? 'נמצא ב: ' + esc(e.location) : ''].filter(Boolean).join(' · ')}</div>` : ''}</div>
    <a class="btn ghost sm" href="#/equipment/${e.id}" aria-label="עריכה">✎</a></li>`).join('')}</ul></div>`).join('') : '<div class="card empty">עוד אין ציוד ברשימה.</div>'}`;
});
route(/^\/equipment\/print$/, () => letterhead('#/equipment', 'רשימת ציוד לסדנאות', '',
  eqGroups(DB.equipment.filter(e => e.item)).map(([g, list]) => `<h3 class="eqg">${esc(g)} <span class="small muted">${esc(eqScopeLabel(list[0]))}</span></h3><ul class="checks">${list.map(e =>
    `<li><span class="box"></span><span class="grow">${esc(e.item)}</span><span class="small muted">${eqQty(e)}</span></li>`).join('')}</ul>`).join('') || TBD));
route(/^\/equipment\/([\w-]+)$/, id => {
  const isNew = id === 'new';
  const e = isNew ? { id: uid('e'), item: '', group: '', scope: 'all', qty: '', location: '', note: '', sort: Math.max(0, ...DB.equipment.map(x => num(x.sort))) + 10 } : byId('equipment', id);
  if (!e) return '<div class="empty">הפריט לא נמצא.</div>';
  const sc = eqScope(e).split(/\s+/), ws = DB.workshops.slice().sort((a, b) => num(a.order) - num(b.order));
  const groups = [...new Set(DB.equipment.map(x => x.group).filter(Boolean))];
  after(() => {
    const all = $('#e_all'); const sync = () => document.querySelectorAll('.e_ws').forEach(c => c.disabled = all.checked); all.onchange = sync; sync();
    $('#eForm').onsubmit = ev => { ev.preventDefault(); const item = val('e_item'); if (!item) return toast('צריך שם פריט');
      const picked = [...document.querySelectorAll('.e_ws:checked')].map(c => c.value);
      Object.assign(e, { item, group: val('e_group'), qty: val('e_qty'), location: val('e_location'), note: val('e_note'), scope: all.checked || !picked.length ? 'all' : picked.join(' ') });
      save('equipment', e); toast('נשמר'); location.hash = '#/equipment'; };
  });
  return `<h1>${isNew ? 'פריט חדש' : 'עריכת פריט'}</h1><form class="card" id="eForm" data-editing="1">
    <label class="f"><span>פריט</span><input type="text" id="e_item" value="${esc(e.item)}"></label>
    <label class="f"><span>קבוצה</span><input type="text" id="e_group" list="e_groups" value="${esc(e.group)}" placeholder="למשל: סדנת פיצה"><datalist id="e_groups">${groups.map(g => `<option value="${esc(g)}">`).join('')}</datalist></label>
    <div class="f"><span>לאילו סדנאות</span>
      <label class="row"><input type="checkbox" id="e_all" ${eqScope(e) === 'all' ? 'checked' : ''}> כל הסדנאות</label>
      ${ws.map(w => `<label class="row"><input type="checkbox" class="e_ws" value="${esc(w.id)}" ${sc.includes(w.id) ? 'checked' : ''}> ${esc(w.name)}</label>`).join('')}</div>
    <div class="grid2"><label class="f"><span>כמות</span><input type="text" id="e_qty" value="${esc(e.qty)}"></label>
    <label class="f"><span>איפה נמצא</span><input type="text" id="e_location" value="${esc(e.location)}"></label></div>
    <label class="f"><span>הערה</span><input type="text" id="e_note" value="${esc(e.note)}"></label>
    <div class="actions"><button class="btn primary" type="submit">שמירה</button>
    ${isNew ? '' : `<button class="btn danger" type="button" data-act="del" data-c="equipment" data-id="${e.id}" data-back="1">מחיקה</button>`}</div></form>`;
});


/* ================= לוח שיווק שבועי ================= */
route(/^\/marketing(?:\/week\/([\d-]+))?$/, ws => {
  ws = weekStart(ws || today()); const days = [...Array(7)].map((_, i) => addDays(ws, i));
  after(() => { $('#mForm').onsubmit = e => { e.preventDefault(); const o = { id: uid('m'), date: val('m_date'), channel: val('m_channel'), content: val('m_content'), status: 'planned' };
    if (!o.content) return toast('מה מפרסמים?'); save('marketing', o); toast('נוסף ללוח'); rerender(); }; });
  return `<h1>לוח שיווק</h1>
  <div class="weeknav"><a class="btn sm" href="#/marketing/week/${addDays(ws, -7)}">› קודם</a><b>${shortD(ws)}–${shortD(addDays(ws, 6))}</b><a class="btn sm" href="#/marketing/week/${addDays(ws, 7)}">הבא ‹</a></div>
  ${days.map(d => { const l = DB.marketing.filter(m => m.date === d);
    return `<div class="card day ${d === today() ? 'today' : ''}"><h3>יום ${DAYS[parseD(d).getDay()]} <span class="small muted">${shortD(d)}</span></h3>
    ${l.length ? `<ul class="list">${l.map(m => `<li class="${m.status === 'done' ? 'done' : ''}"><button class="chk ${m.status === 'done' ? 'on' : ''}" data-act="mToggle" data-id="${m.id}" aria-label="בוצע">${m.status === 'done' ? '✓' : ''}</button>
      <div class="grow"><div class="t">${esc(m.content)}</div>${m.channel ? `<span class="pill">${esc(m.channel)}</span>` : ''}</div>
      <button class="btn ghost sm" data-act="del" data-c="marketing" data-id="${m.id}" aria-label="מחיקה">✕</button></li>`).join('')}</ul>` : '<div class="small muted">—</div>'}</div>`; }).join('')}
  <form class="card" id="mForm" data-editing="1"><h3>הוספה ללוח</h3>
    <div class="grid2"><label class="f"><span>יום</span><input type="date" id="m_date" value="${days.includes(today()) ? today() : ws}"></label>
    <label class="f"><span>ערוץ</span><input type="text" id="m_channel" placeholder="אינסטגרם, פייסבוק…"></label></div>
    <label class="f"><span>תוכן</span><textarea id="m_content" style="min-height:64px"></textarea></label>
    <button class="btn primary" type="submit">הוספה</button></form>`;
});
ACTS.mToggle = d => { const m = byId('marketing', d.id); m.status = m.status === 'done' ? 'planned' : 'done'; save('marketing', m); rerender(); };

/* ================= מדיניות ================= */
route(/^\/settings$/, () => {
  const s = S();
  after(() => { $('#pForm').onsubmit = e => { e.preventDefault();
    const o = Object.assign({}, s, { depositPct: num(val('p_depositPct')), balanceDaysBefore: num(val('p_balanceDaysBefore')), freeCancelHours: num(val('p_freeCancelHours')),
      lateCancelFeePct: num(val('p_lateCancelFeePct')), policyLegalNote: val('p_policyLegalNote'), businessName: val('p_businessName') || 'TABLES', businessDetails: val('p_businessDetails'),
      followupMsg: val('p_followupMsg'), followupDaysAfter: num(val('p_followupDaysAfter')) || 1 });
    save('settings', o); toast('נשמר. הצעות והזמנות קיימות שומרות את המדיניות שהייתה בהן.'); rerender(); }; });
  return `<h1>מדיניות תשלומים וביטולים</h1><p class="sub">אחידה לכל הסדנאות. מופיעה בכל הצעת מחיר.</p>
  <form id="pForm" data-editing="1">
  <div class="card"><h3>תשלומים</h3><div class="grid2">
    <label class="f"><span>מקדמה (%)</span><input type="number" inputmode="numeric" id="p_depositPct" value="${esc(s.depositPct)}"></label>
    <label class="f"><span>יתרה עד כמה ימים לפני (0 = ביום האירוע)</span><input type="number" inputmode="numeric" id="p_balanceDaysBefore" value="${esc(s.balanceDaysBefore)}"></label></div></div>
  <div class="card"><h3>ביטולים</h3><div class="grid2">
    <label class="f"><span>ביטול ללא דמים עד (שעות לפני)</span><input type="number" inputmode="numeric" id="p_freeCancelHours" value="${esc(s.freeCancelHours)}"></label>
    <label class="f"><span>דמי ביטול מאוחר (%)</span><input type="number" inputmode="numeric" id="p_lateCancelFeePct" value="${esc(s.lateCancelFeePct)}"></label></div>
    <label class="f"><span>הערה משפטית</span><textarea id="p_policyLegalNote" style="min-height:60px">${esc(s.policyLegalNote)}</textarea></label></div>
  <div class="card"><h3>כך זה יופיע בהצעה</h3><ul class="bul small">${policyLines(s).map(l => `<li>${esc(l)}</li>`).join('')}</ul></div>
  <div class="card"><h3>פרטי העסק בהצעת מחיר</h3>
    <label class="f"><span>שם העסק</span><input type="text" id="p_businessName" value="${esc(s.businessName)}"></label>
    <label class="f"><span>פרטי קשר בתחתית ההצעה</span><textarea id="p_businessDetails" style="min-height:60px" placeholder="טרם הוגדר">${esc(s.businessDetails)}</textarea></label></div>
  <div class="card"><h3>הודעת תודה אחרי סדנה</h3><p class="small muted">נכנסת כמשימה אוטומטית לכל הזמנה, עם כפתור לשליחה בוואטסאפ.</p>
    <label class="f"><span>כמה ימים אחרי הסדנה</span><input type="number" inputmode="numeric" id="p_followupDaysAfter" value="${esc(s.followupDaysAfter)}"></label>
    <label class="f"><span>נוסח ההודעה</span><textarea id="p_followupMsg" style="min-height:170px">${esc(s.followupMsg)}</textarea></label></div>
  <button class="btn primary" type="submit">שמירה</button></form>`;
});
route(/^\/connection$/, () => `<h1>חיבור וסנכרון</h1>
  <div class="card"><dl class="kv"><dt>מצב</dt><dd>${lastError ? `<span style="color:var(--bad)">${esc(lastError)}</span>` : 'מחובר'}</dd>
    <dt>ממתינים לשמירה</dt><dd>${queue.length}</dd><dt>כתובת</dt><dd dir="ltr" class="small" style="word-break:break-all;text-align:right">${esc(cfg().url)}</dd></dl>
  <div class="actions"><button class="btn primary" data-act="sync">סנכרון עכשיו</button><button class="btn danger" data-act="logout">יציאה מהמכשיר</button></div></div>
  <p class="small muted">השינויים נשמרים קודם במכשיר ואז בגיליון. אם אין רשת, הם יישלחו בסנכרון הבא.</p>`);

/* ================= הפעלה ================= */
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
render();
pull();
setInterval(() => { if (!document.hidden) flush(); }, 30000);
