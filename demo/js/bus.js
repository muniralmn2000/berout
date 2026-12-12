/* منظومة المستشفى — قلب الربط بين كل الشاشات (نفس فكرة منظومة البحرين)
   كل الشاشات تقرا وتكتب في نفس المخزن وتسمع للتغييرات لحظياً:
   المريض يحجز ← الاستقبال يشوفه ← الطبيب يناديه ← الشاشة تعلن رقمه ← المختبر والصيدلية والمحاسبة
   زر الطوارئ ← مركز الإسعاف ← السيارة تتحرك على الخريطة ← الطوارئ تجهز السرير قبل ما يوصل
   في التشغيل الفعلي هذا يتبدل بسيرفر وقاعدة بيانات، والواجهة البرمجية تبقى نفسها. */
(function () {
  'use strict';
  const KEY = 'hosp.bus.v1';
  const LISTS = ['bookings', 'sos', 'er', 'orders', 'rx', 'invoices', 'nurse', 'announce', 'events', 'notes', 'meals', 'visits', 'blood', 'tele', 'homecare', 'faults', 'feedback', 'incidents', 'checkups', 'dialysis', 'wa', 'care', 'fu', 'refs', 'assist', 'comp', 'refills', 'vax', 'ws', 'mar', 'pt', 'approvals', 'corr', 'posts', 'gate', 'visitors', 'tix', 'payv', 'je', 'bank', 'diffs', 'reqs', 'pos2', 'arch', 'contr', 'hai', 'adm', 'claims', 'preauth', 'medcerts', 'surgreq', 'meetings', 'admreq', 'drugreq', 'rounds', 'hhaud', 'fridge'];
  let mem = null;
  const norm = d => {
    d = d && typeof d === 'object' ? d : {};
    for (const k of LISTS) if (!Array.isArray(d[k])) d[k] = [];
    for (const k of ['beds', 'units', 'tickets', 'att', 'payroll', 'pedit', 'edu', 'recon', 'guests']) if (!d[k] || typeof d[k] !== 'object') d[k] = {};
    return d;
  };
  /* ===== المخزن المركزي: كل الأجهزة تقرا وتكتب في قاعدة بيانات السيرفر، والتغييرات توصل للكل لحظياً ===== */
  const SERVER = /^https?:$/.test(location.protocol) && !/[?&]local=1/.test(location.search);
  const CID = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const ser = v => JSON.stringify(v);
  const hasIds = v => Array.isArray(v) && v.every(it => it && typeof it === 'object' && it.id != null);
  let ver = 0, seen = 0, snap = {}, queue = [], sending = false; // seen = آخر تغيير من غيرنا وصل للشاشة
  let HOT = { days: 60, final: [] }; const ADOPT = new Map(), NEEDED = new Set(); // البيانات الحية والتاريخ (تحت: hist / need)
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  // نسخة من آخر حالة متزامنة: القوائم عنصر عنصر، والكائنات (الأسرّة، الحضور، الرواتب…) حقل حقل لمستويين
  function snapKey(k, v) {
    if (LISTS.includes(k) && hasIds(v)) { const m = new Map(); v.forEach(it => m.set(String(it.id), ser(it))); snap[k] = m; }
    else if (isObj(v)) { const o = { obj: true, sub: new Map(), nest: new Map() }; for (const [sk, sv] of Object.entries(v)) { o.sub.set(sk, ser(sv)); if (isObj(sv)) { const n = new Map(); for (const [k2, v2] of Object.entries(sv)) n.set(k2, ser(v2)); o.nest.set(sk, n); } } snap[k] = o; }
    else snap[k] = v === undefined ? undefined : ser(v);
  }
  /* حماية من حقن الكود (نفس قاعدة السيرفر): نص فيه وسم HTML ما يتحفظش كوسم */
  const SAFE = s => s.replace(/<(?=[A-Za-z\/!?])/g, '‹').replace(/"/g, '”');
  function clean(v) {
    if (typeof v === 'string') return SAFE(v);
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = clean(v[i]); return v; }
    if (v && typeof v === 'object') { for (const k of Object.keys(v)) v[k] = clean(v[k]); return v; }
    return v;
  }
  const setPath = (root, p, val) => { let x = root; for (const k of p.slice(0, -1)) { if (!isObj(x[k])) x[k] = {}; x = x[k]; } x[p[p.length - 1]] = val; };
  function cleanOps(d, ops) {
    for (const o of ops) {
      if (o.op === 'put' || o.op === 'list') clean(o.v);
      else if (o.op === 'set') { if (typeof o.v === 'string') { o.v = SAFE(o.v); d[o.c] = o.v; } else clean(o.v); }
      else if (o.op === 'merge') for (const ch of o.v) { if (typeof ch.v === 'string') { ch.v = SAFE(ch.v); if (isObj(d[o.c])) setPath(d[o.c], ch.p, ch.v); } else clean(ch.v); }
    }
  }
  function snapAll() { snap = {}; for (const k in mem) snapKey(k, mem[k]); }
  // التشغيل الفعلي: المرضى التجريبيين (من data.js) يختفوا — المرضى الحقيقيين بس اللي يتسجلوا في الاستقبال
  function liveMode() { if (mem && mem.seeded === 'live' && window.HD && HD.PATIENTS && HD.PATIENTS.length) HD.PATIENTS.splice(0); }
  function boot() {
    if (!SERVER) { try { mem = norm(JSON.parse(localStorage.getItem(KEY))); } catch { mem = norm(null); } return; }
    const x = new XMLHttpRequest(); x.open('GET', '/api/state', false);
    try { x.send(); } catch (e) { mem = norm(null); setTimeout(() => net(false), 0); return; }
    if (x.status === 401) { location.replace('/login.html?next=' + encodeURIComponent(location.pathname + location.search)); throw new Error('login'); }
    if (x.status === 403) { location.replace('/account.html'); throw new Error('password'); }
    const r = JSON.parse(x.responseText); window.ME = r.me; ver = seen = r.ver; if (r.hot) HOT = r.hot; mem = norm(r.state); snapAll(); liveMode();
  }
  function diff(d) {
    const ops = [];
    for (const k of new Set([...Object.keys(d), ...Object.keys(snap)])) {
      const v = d[k], old = snap[k];
      if (LISTS.includes(k) && hasIds(v) && old instanceof Map) {
        const seen = new Set();
        for (const it of v) { const id = String(it.id), s = ser(it); seen.add(id); if (old.get(id) !== s) ops.push({ c: k, op: 'put', id, v: it }); }
        for (const id of old.keys()) if (!seen.has(id)) ops.push({ c: k, op: 'del', id });
      } else if (LISTS.includes(k)) { if (old instanceof Map || ser(v || []) !== old) ops.push({ c: k, op: 'list', v: v || [] }); }
      else if (isObj(v) && old && old.obj) { // تعديل جزئي: الحقول اللي تغيّرت بس (جهازين يعدلوا سريرين مختلفين في نفس الوقت ← الاثنين يتحفظوا)
        const ch = [];
        for (const sk of new Set([...Object.keys(v), ...old.sub.keys()])) {
          const nv = v[sk];
          if (nv === undefined) { if (old.sub.has(sk)) ch.push({ p: [sk], d: 1 }); continue; }
          if (ser(nv) === old.sub.get(sk)) continue;
          const on = old.nest.get(sk);
          if (isObj(nv) && on) { for (const k2 of new Set([...Object.keys(nv), ...on.keys()])) { const v2 = nv[k2]; if (v2 === undefined) { if (on.has(k2)) ch.push({ p: [sk, k2], d: 1 }); } else if (ser(v2) !== on.get(k2)) ch.push({ p: [sk, k2], v: v2 }); } }
          else ch.push({ p: [sk], v: nv });
        }
        if (ch.length) ops.push({ c: k, op: 'merge', v: ch });
      }
      else { const s = v === undefined ? undefined : ser(v); if (s !== (old && old.obj ? '\u0000obj' : old)) ops.push({ c: k, op: 'set', v: v === undefined ? null : v }); }
    }
    return ops;
  }
  function applyOps(ops) {
    for (const o of ops) {
      if (o.op === 'set') { if (o.v == null) delete mem[o.c]; else mem[o.c] = o.v; }
      else if (o.op === 'list') mem[o.c] = o.v || [];
      else if (o.op === 'merge') { const r = isObj(mem[o.c]) ? mem[o.c] : (mem[o.c] = {}); for (const ch of o.v || []) { if (ch.d) { let x = r; for (const k of ch.p.slice(0, -1)) { if (!isObj(x[k])) { x = null; break; } x = x[k]; } if (x) delete x[ch.p[ch.p.length - 1]]; } else setPath(r, ch.p, ch.v); } }
      else { const a = Array.isArray(mem[o.c]) ? mem[o.c] : (mem[o.c] = []); const i = a.findIndex(x => x && String(x.id) === String(o.id)); if (o.op === 'del') { if (i >= 0) a.splice(i, 1); } else if (i >= 0) a[i] = o.v; else a.push(o.v); }
    }
    mem = norm(mem); new Set(ops.map(o => o.c)).forEach(k => snapKey(k, mem[k]));
  }
  async function flush() {
    if (sending || !queue.length) return; sending = true;
    try {
      const r = await fetch('/api/patch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(queue[0]) });
      if (r.status === 401) { location.replace('/login.html'); return; }
      if (r.status === 409) { queue.shift(); await resync(); }
      else if (!r.ok) throw new Error('http ' + r.status);
      else {
        queue.shift(); const j = await r.json(); ver = Math.max(ver, j.ver); net(true);
        if (j.fix && j.fix.length) { applyOps(j.fix); emit(); } // السيرفر عطى رقم مستند ثاني (الرقم المقترح كان مستخدم)
        if (j.dropped) { const w = (j.why || []).join(' • ') || 'تغيير خارج صلاحية الحساب'; console.warn('السيرفر رفض ' + j.dropped + ' تغيير: ' + w); try { if (window.UI && UI.toast) UI.toast('⛔ ما اتحفظش: ' + w); } catch (e) {} await resync(); }
      }
    } catch (e) { sending = false; net(false); return setTimeout(flush, 3000); }
    sending = false; if (queue.length) flush();
  }
  async function resync() {
    try {
      const r = await fetch('/api/state', { cache: 'no-store' }); if (!r.ok) return;
      const j = await r.json(), old = mem; ver = seen = j.ver; window.ME = j.me; if (j.hot) HOT = j.hot; mem = norm(j.state); snapAll(); liveMode(); reAdopt(old);
      queue.forEach(p => applyOps(p.ops)); emit();
    } catch (e) {}
  }
  function listen() {
    if (!SERVER || !window.EventSource) return;
    let down = false, live = false, polling = false; const es = new EventSource('/api/events');
    // التحديث الاحتياطي: بعض الشبكات والرابط العام ما يمرروش القناة اللحظية — نسألوا عن الجديد كل ثانيتين ونص
    async function poll() {
      if (polling || sending || queue.length || document.hidden) return; polling = true;
      try {
        const r = await fetch('/api/changes?since=' + seen, { cache: 'no-store' });
        if (r.ok) {
          const j = await r.json(); net(true);
          if (j.full) await resync();
          else if (!queue.length) { const ops = j.msgs.filter(m => m.cid !== CID).flatMap(m => m.ops); seen = j.ver; ver = Math.max(ver, j.ver); if (ops.length) { applyOps(ops); emit(); } }
        }
      } catch (e) {}
      polling = false;
    }
    setInterval(() => { if (!live) poll(); }, 2500);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
    es.onmessage = e => { const m = JSON.parse(e.data); if (m.reload) return location.reload(); live = true; if (m.hello !== undefined) { if (m.hello !== seen) poll(); return; } seen = m.ver; if (m.cid === CID) return; ver = m.ver; applyOps(m.ops); emit(); };
    es.onerror = () => { down = true; live = false; net(false); };
    es.onopen = () => { net(true); if (down) { down = false; resync(); } };
  }
  // شريط حالة الاتصال بالسيرفر
  function net(ok) {
    let b = document.getElementById('netbar');
    if (ok) { if (b) b.remove(); return; }
    if (!b && document.body) { b = document.createElement('div'); b.id = 'netbar'; b.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9999;background:#b42318;color:#fff;text-align:center;font:600 13px "IBM Plex Sans Arabic",sans-serif;padding:7px'; b.textContent = 'انقطع الاتصال بالسيرفر — شغلك محفوظ على الجهاز وينبعت أول ما يرجع الاتصال'; document.body.appendChild(b); }
  }
  /* ===== التاريخ: الشاشة تاخذ البيانات الحية بس (آخر شهرين + المفتوح) — القديم محفوظ كامل في السيرفر ويتجاب بالبحث والصفحات =====
     السجل القديم اللي يتجاب للشاشة "يتبنّى" في المخزن، فأي زر على السجل (إيصال، تسوية، تعديل) يشتغل عادي ويتحفظ */
  const isHot = it => !it || it.at == null || it.at >= Date.now() - HOT.days * 864e5 || (it.status != null && !HOT.final.includes(it.status));
  function adopt(c, items) {
    if (!SERVER || !mem) return 0; const a = Array.isArray(mem[c]) ? mem[c] : (mem[c] = []), ids = new Set(a.map(x => String(x && x.id))), S = ADOPT.get(c) || new Set(); ADOPT.set(c, S); let n = 0;
    for (const it0 of items || []) { if (!it0 || it0.id == null) continue; const it = Object.assign({}, it0); delete it._c; const id = String(it.id); S.add(id); if (ids.has(id)) continue; a.push(it); ids.add(id); n++; if (snap[c] instanceof Map) snap[c].set(id, ser(it)); else snapKey(c, a); }
    return n;
  }
  function reAdopt(old) { if (!old) return; for (const [c, S] of ADOPT) adopt(c, (old[c] || []).filter(x => x && S.has(String(x.id)))); }
  // بحث في التاريخ: { c: 'invoices' أو 'bookings,orders', q, mrns, mrn: 1 (بالملف بالضبط), from, to, eq: {status:'paid'}, ne: {...}, offset, limit, scope: 'old'|'all' }
  async function hist(p) {
    if (!SERVER) return { total: 0, items: [] };
    const q = new URLSearchParams(); for (const [k, v] of Object.entries(p || {})) if (k !== 'adopt' && v != null && v !== '' && !(Array.isArray(v) && !v.length)) q.set(k, Array.isArray(v) ? v.join(',') : typeof v === 'object' ? JSON.stringify(v) : String(v));
    const r = await fetch('/api/hist?' + q, { cache: 'no-store' }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'خطأ');
    if (p.adopt !== false) { const by = {}; j.items.forEach(it => { const c = it._c || p.c; (by[c] = by[c] || []).push(it); }); Object.entries(by).forEach(([c, L]) => adopt(c, L)); }
    return j;
  }
  // شاشات الحسابات والتقارير: تحتاج التاريخ كامل لقوائم معينة (أرصدة، سنة كاملة) — يتحمل مرة وحدة للشاشة هذي بس
  async function need(colls, extra) {
    if (!SERVER) return; const todo = [].concat(colls).filter(c => !NEEDED.has(c)); if (!todo.length) return; todo.forEach(c => NEEDED.add(c));
    for (const c of todo) { let off = 0; for (;;) { const j = await hist(Object.assign({ c, limit: 2000, offset: off, soft: 1 }, extra || {})); off += j.items.length; if (!j.items.length || off >= j.total) break; } }
    emit();
  }
  // الملف الطبي: كل تاريخ المريض (زيارات، تحاليل، وصفات، فواتير، تنويم…) مهما كان قديم
  const PAT_COLLS = ['bookings', 'orders', 'rx', 'invoices', 'adm', 'er', 'mar', 'tele', 'dialysis', 'vax', 'blood', 'refills', 'fu', 'refs', 'homecare', 'checkups', 'pt', 'arch', 'sos', 'care', 'feedback'];
  async function patientHistory(mrn) { if (!SERVER || !mrn) return; await hist({ c: PAT_COLLS.join(','), mrns: [mrn], mrn: 1, limit: 2000, soft: 1 }); emit(); }
  /* التشغيل الفعلي: سيارات الإسعاف وفرق الرعاية المنزلية من غير أسماء طواقم ولا لوحات مصطنعة (الطاقم يتحدد في الوردية) */
  let liveFixed = false;
  function liveFix(d) { if (liveFixed || !d || d.seeded !== 'live' || !window.HD) return d; liveFixed = true; const R = HD.CATALOG_REAL || []; // لو المستشفى دخّل سياراته وفرقه من شاشة القوائم تقعد زي ما هي
    if (!R.includes('units')) (HD.UNITS || []).forEach(u => { u.crew = []; u.plate = '—'; }); if (!R.includes('teams')) (HD.HOME_TEAMS || []).forEach(t => { t.crew = []; t.car = '—'; }); return d; }
  // حالة السيارة: لو سيارة جديدة انضافت من شاشة القوائم وما عندهاش حالة لسه، تبدا من نقطة تمركزها وجاهزة
  function uSt(d, id) { d.units = d.units || {}; const U = HD.UNITS.find(u => u.id === id) || { x: HD.HOSP_POS[0], y: HD.HOSP_POS[1] }; return d.units[id] || (d.units[id] = { status: 'free', x: U.x, y: U.y, mission: null }); }
  function read() { return liveFix(SERVER ? structuredClone(mem) : (() => { try { return norm(JSON.parse(localStorage.getItem(KEY))); } catch { return mem; } })()); }
  function write(d, opt) {
    // على السيرفر ما فيش أي قص: كل فاتورة وقيد وحجز يبقى محفوظ (القص القديم كان يمسح أقدم السجلات من قاعدة البيانات)
    if (!SERVER) { for (const k of LISTS) d[k] = (d[k] || []).slice(-500); try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { } mem = d; return emit(); }
    const ops = diff(d); cleanOps(d, ops); mem = d; new Set(ops.map(o => o.c)).forEach(k => snapKey(k, mem[k]));
    if (ops.length) { const p = { cid: CID, ops }; if (opt && opt.ifVer !== undefined) p.ifVer = opt.ifVer; if (opt && opt.seed) p.seed = 1; queue.push(p); flush(); }
    emit();
  }
  function update(fn) { const d = read(); const r = fn(d); write(d); return r; }
  const subs = [];
  const on = cb => { subs.push(cb); };
  function emit() { const d = read(); subs.forEach(f => { try { f(d); } catch (e) { console.error(e); } }); renderAlert(d); }
  if (!SERVER) addEventListener('storage', e => { if (e.key === KEY) emit(); });
  boot(); listen();

  const uid = p => (p || '') + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 5);
  const log = (d, icon, text, tag) => d.events.push({ id: uid('E'), at: Date.now(), icon, text, tag: tag || '' });
  const pad = n => String(n).padStart(2, '0');
  const fmt = t => { const x = new Date(t); return `${pad(x.getHours())}:${pad(x.getMinutes())}`; };
  const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'توا' : m < 60 ? `من ${m} د` : m < 1440 ? `من ${Math.floor(m / 60)} س` : `من ${Math.floor(m / 1440)} يوم`; };
  const todayKey = (t = Date.now()) => { const x = new Date(t); return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; };
  /* اليوم المالي: أي حركة بعد إقفال الخزينة تتحسب على اليوم اللي بعده (الإقفالات محفوظة في ls:hosp.fin.closed: اليوم الأخير + log)
     finDayOf(d)(t) ← مفتاح اليوم المالي للحركة • finToday(d)(t) ← الحركة من اليوم المالي الحالي؟ */
  const finCloses = d => { const c = (d || {})['ls:hosp.fin.closed']; if (!c) return {}; const L = Object.assign({}, c.log || {}); if (c.day && c.at) L[c.day] = c.at; return L; };
  const finDayOf = d => { const L = finCloses(d); return (t = Date.now()) => { const k = todayKey(t); return L[k] && t > L[k] ? todayKey(t + 864e5) : k; }; };
  const finToday = d => { const f = finDayOf(d), now = f(Date.now()); return t => f(t) === now; };
  const dayName = t => ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'][new Date(t).getDay()];
  const dateLabel = t => { const k = todayKey(t); if (k === todayKey()) return 'اليوم'; if (k === todayKey(Date.now() + 864e5)) return 'بكرة'; const x = new Date(t); return `${dayName(t)} ${x.getDate()}/${x.getMonth() + 1}`; };
  const patName = (d, mrn) => person(d, mrn).name;
  const person = (d, mrn) => Object.assign({}, HD.pat(mrn) || (d.guests || {})[mrn] || { mrn, name: 'مريض', age: '', sex: '', insurer: 'cash', allergies: [], chronic: [] }, (d.pedit || {})[mrn] || {});
  const docFor = (d, mrn, dept) => { d = d || read(); const b = (d.bookings || []).filter(x => x.mrn === mrn && x.doctor && HD.doc(x.doctor).id === x.doctor).sort((a, b) => (b.at || 0) - (a.at || 0))[0]; if (b) return b.doctor; const D = (dept && HD.DOCTORS.find(x => x.dept === dept)) || HD.DOCTORS[0]; return D ? D.id : ''; };
  // كل المرضى: اللي في data.js (يختفوا في التشغيل الفعلي) + اللي اتسجلوا من الاستقبال — أي قائمة اختيار مريض تاخذ منها
  const allPatients = d => { d = d || read(); const ids = new Set([...((window.HD && HD.PATIENTS) || []).map(p => p.mrn), ...Object.keys(d.guests || {})]); return [...ids].map(m => Object.assign({ phone: '', allergies: [], chronic: [] }, person(d, m))).sort((x, y) => String(x.name).localeCompare(String(y.name), 'ar')); };

  /* ===== الفواتير: فاتورة مفتوحة وحدة لكل مريض في اليوم وتتجمع فيها كل الخدمات ===== */
  // رقم المستند التالي (INV-2731، JE-5240…): الجهاز يقترح أكبر رقم + 1، والسيرفر يتأكد إنه ما تكررش ويصلحه لو جهازين اقترحوا نفس الرقم
  const nextNo = (list, prefix, base) => { let max = base; for (const x of list || []) { const s = String((x && (x.no || x.id)) || ''); if (s.startsWith(prefix)) { const n = +s.slice(prefix.length); if (Number.isFinite(n) && n > max) max = n; } } return prefix + (max + 1); };
  const invNo = i => i.no || i.id;
  // رقم ملف مريض جديد: الرقم اللي بعد أكبر رقم (كان عشوائي من 4 أرقام ← مريضين ياخذوا نفس الرقم وواحد يمسح الثاني). السيرفر يرفض لو اتسجل رقم مستخدم لمريض ثاني
  const newMrn = (d, pre) => { pre = pre || ''; let max = pre ? 1000 : 100700; for (const k of Object.keys(d.guests || {}).concat((HD.PATIENTS || []).map(p => p.mrn))) { if (pre ? String(k).startsWith(pre) : /^\d+$/.test(k)) { const n = +String(k).slice(pre.length); if (Number.isFinite(n) && n > max) max = n; } } return pre + (max + 1); }; // الفواتير القديمة رقمها في id، الجديدة في no
  function charge(d, mrn, name, amt, kind) {
    let inv = d.invoices.find(i => i.mrn === mrn && i.status === 'open' && todayKey(i.at) === todayKey());
    if (!inv) { inv = { id: uid('INV'), no: nextNo(d.invoices, 'INV-', 2600), mrn, at: Date.now(), items: [], status: 'open', insurer: person(d, mrn).insurer || 'cash' }; d.invoices.push(inv); }
    inv.items.push({ name, amt, kind: kind || 'other', at: Date.now() });
    return inv;
  }
  // فاتورة أدوية طلبات الغرف: تتحسب مرة وحدة عند استلام الممرض، بالكمية اللي وصلت فعلاً
  function chargeDrugReq(d, q) { if (!q || q.billed || !q.mrn) return; let n = 0; (q.items || []).forEach(i => { const qty = i.sent != null ? i.sent : i.qty, dr = (HD.DRUGS || []).find(x => x.name === i.drug); if (qty > 0 && dr && dr.price > 0) { charge(d, q.mrn, 'دواء: ' + i.drug + (qty > 1 ? ' × ' + qty : ''), dr.price * qty, 'pharmacy'); n++; } }); q.billed = Date.now(); if (n) log(d, 'receipt', 'أدوية الغرفة اتحسبت على فاتورة ' + patName(d, q.mrn), 'ward'); }
  // المرتجع ينقص حصة المريض بس (حصة التأمين تبقى زي ما هي، والمطالبات ما تتغيرش)
  const refunded = i => (i.refunds || []).reduce((s, r) => s + (+r.amt || 0), 0);
  const gross = i => i.items.reduce((s, x) => s + x.amt, 0);
  const invTotal = i => gross(i) - refunded(i);
  const invSplit = i => { const I = HD.ins(i.insurer), g = gross(i), c = Math.round(g * I.cover / 100), r = refunded(i); return { total: g - r, insurer: c, patient: g - c - r, refunded: r, I }; };
  /* ===== الدفع: مكان واحد لكل الشاشات — الخزينة بس تأكد الدفع (السيرفر يرفض غيرها)، والقيود المحاسبية تتسجل وحدها =====
     حصة المريض ← الخزينة أو المصرف • حصة التأمين ← ذمم شركات التأمين (فلوس للمستشفى عند الشركة) • المقابل ← إيرادات الخدمات الطبية */
  function pay(d, id, via, by) {
    const i = d.invoices.find(x => x.id === id); if (!i || i.status === 'paid' || i.status === 'void') return i;
    const s = invSplit(i), cash = /كاش|نقد/.test(via || 'كاش'), no = invNo(i);
    i.status = 'paid'; i.paidVia = via || 'كاش'; i.paidAt = Date.now(); i.paidBy = by || (window.ME && ME.name) || ''; delete i.payReq;
    d.bookings.forEach(b => { if (b.inv === i.id && !b.paid) { b.paid = true; b.paidAt = i.paidAt; } }); // الزيارة اندفعت ← الطبيب يقدر يدخل المريض
    if (s.patient) jentry(d, { desc: 'تحصيل فاتورة ' + no + ' — ' + patName(d, i.mrn), dr: cash ? 'الخزينة الرئيسية' : 'المصرف التجاري الوطني', cr: 'إيرادات الخدمات الطبية', amt: s.patient, src: no });
    if (s.insurer) jentry(d, { desc: 'حصة ' + s.I.name + ' من فاتورة ' + no + ' — ' + patName(d, i.mrn), dr: 'ذمم شركات التأمين', cr: 'إيرادات الخدمات الطبية', amt: s.insurer, src: no, insurer: i.insurer });
    log(d, 'banknote', `الخزينة: ${no} اندفعت ${i.paidVia} — ${s.patient} د.ل${s.insurer ? ` (+ ${s.insurer} د.ل على ${s.I.name})` : ''}`, 'billing');
    return i;
  }
  // الكشك وتطبيق المريض: ما يأكدوش دفع (ما فيش جهاز دفع مربوط) — يبعتوا طلب، والخزينة تأكده
  function payRequest(d, id, via, src) {
    const i = d.invoices.find(x => x.id === id); if (!i || i.status === 'paid' || i.status === 'void') return i;
    i.payReq = { via: via || 'بطاقة مصرفية', src: src || '', at: Date.now() };
    log(d, 'credit-card', `طلب دفع ${invNo(i)} (${i.payReq.via}) من ${i.payReq.src} — ${patName(d, i.mrn)} — بانتظار تأكيد الخزينة`, 'billing');
    return i;
  }

  /* ===== الحجوزات والطابور ===== */
  function book(d, o) {
    const D = HD.doc(o.doctor), b = { id: uid('B'), mrn: o.mrn, doctor: o.doctor, dept: D.dept, at: o.at || Date.now(), slot: o.slot || fmt(o.at || Date.now()), status: 'booked', source: o.source || 'reception', paid: !!o.paid, created: Date.now(), code: String(Math.floor(1000 + Math.random() * 9000)) };
    d.bookings.push(b);
    log(d, 'calendar-plus', `حجز جديد (${{ app: 'تطبيق المريض', whatsapp: 'الواتساب', reception: 'الاستقبال', kiosk: 'الكشك' }[b.source] || b.source}): ${patName(d, b.mrn)} عند ${D.name} — ${dateLabel(b.at)} ${b.slot}`, 'booking');
    return b;
  }
  function ticket(d, dept) { const L = HD.dept(dept).L; d.tickets[L] = (d.tickets[L] || 0) + 1; return `${L}-${pad(d.tickets[L]).padStart(3, '0')}`; }
  function checkin(d, id, via) {
    const b = d.bookings.find(x => x.id === id); if (!b || b.status !== 'booked') return b;
    b.status = 'waiting'; b.ticket = ticket(d, b.dept); b.arrived = Date.now();
    const D = HD.doc(b.doctor);
    if (!b.paid) { const inv = charge(d, b.mrn, `كشف ${HD.dept(b.dept).name} — ${D.name}`, D.fee, 'visit'); b.inv = inv.id; if (b.payReq && !inv.payReq) inv.payReq = b.payReq; } // الزيارة مربوطة بفاتورتها: الخزينة تدفعها بالـ QR، والطبيب يشوف إنها اندفعت (وطلب الدفع من التطبيق يوصل للخزينة)
    log(d, 'log-in', `${patName(d, b.mrn)} وصل (${via || 'الاستقبال'}) — رقمه ${b.ticket} لعيادة ${D.name}`, 'booking');
    return b;
  }
  /* ===== زيارة العيادة بالـ QR: الاستقبال يطلّع الإيصال ← الخزينة تمسحه وتدفع ← الطبيب يمسحه ويدخل المريض ===== */
  const visitQR = b => 'HSP-V:' + b.id;
  function findVisit(d, text) {
    const s0 = String(text || '').trim(), uv = /[?&]v=([^&#\s]+)/.exec(s0), s = uv ? 'HSP-V:' + decodeURIComponent(uv[1]) : s0; if (!s) return null; // الـ QR رابط تطبيق المريض وفيه رقم الزيارة
    const m = /^HSP-(?:V|TICKET):(.+)$/i.exec(s), isToday = x => todayKey(x.arrived || x.at) === todayKey(), up = s.toUpperCase();
    let b = d.bookings.find(x => x.id === (m ? m[1].trim() : s));
    if (!b) b = d.bookings.filter(isToday).find(x => String(x.ticket || '').toUpperCase() === up); // رقم الدور مكتوب باليد
    if (!b) { const inv = d.invoices.find(i => String(i.no || i.id).toUpperCase() === up); if (inv) b = d.bookings.find(x => x.inv === inv.id) || d.bookings.filter(isToday).find(x => x.mrn === inv.mrn); }
    return b || null;
  }
  const visitPaid = (d, b) => !!b && (!!b.paid || (!!b.inv && (d.invoices.find(i => i.id === b.inv) || {}).status === 'paid'));
  function callVisit(d, doctor, id) {
    const cur = d.bookings.find(x => x.doctor === doctor && x.status === 'in' && x.id !== id && todayKey(x.at) === todayKey()); if (cur) { cur.status = 'done'; cur.done = Date.now(); }
    const b = d.bookings.find(x => x.id === id); if (!b) return null;
    b.status = 'in'; b.called = Date.now(); b.scanned = Date.now(); const D = HD.doc(doctor);
    d.announce.push({ id: uid('Q'), no: b.ticket, room: D.room, doctor: D.name, dept: HD.dept(D.dept).name, at: Date.now() });
    log(d, 'scan-line', `${D.name} استقبل ${patName(d, b.mrn)} (${b.ticket}) بمسح الـ QR`, 'queue');
    return b;
  }
  function callNext(d, doctor) {
    const cur = d.bookings.find(x => x.doctor === doctor && x.status === 'in' && todayKey(x.at) === todayKey());
    if (cur) { cur.status = 'done'; cur.done = Date.now(); }
    const nx = d.bookings.filter(x => x.doctor === doctor && x.status === 'waiting').sort((a, b) => a.arrived - b.arrived)[0];
    if (!nx) return null;
    nx.status = 'in'; nx.called = Date.now();
    const D = HD.doc(doctor);
    d.announce.push({ id: uid('Q'), no: nx.ticket, room: D.room, doctor: D.name, dept: HD.dept(D.dept).name, at: Date.now() });
    log(d, 'megaphone', `${D.name} نادى الرقم ${nx.ticket} — ${patName(d, nx.mrn)}`, 'queue');
    return nx;
  }

  /* ===== المختبر والأشعة والوصفات ===== */
  function order(d, mrn, testId, doctor, urgent, noCharge) {
    const T = HD.test(testId); if (!T) return;
    const o = { id: uid('O'), no: (T.kind === 'lab' ? 'L' : 'X') + (5100 + d.orders.length), mrn, test: testId, kind: T.kind, doctor, at: Date.now(), status: 'ordered', urgent: !!urgent };
    d.orders.push(o); if (!noCharge) charge(d, mrn, T.name, T.price, T.kind);
    return o;
  }
  const RES = {
    cbc: () => { const v = (10.5 + Math.random() * 5.5).toFixed(1); return [`Hb ${v} g/dL • WBC ${(4 + Math.random() * 8).toFixed(1)} • PLT ${Math.round(160 + Math.random() * 240)}`, v < 12 ? 'low' : 'ok']; },
    fbs: () => { const v = Math.round(78 + Math.random() * 120); return [`${v} mg/dL`, v > 125 ? 'high' : v > 100 ? 'warn' : 'ok']; },
    hba1c: () => { const v = (5 + Math.random() * 4).toFixed(1); return [`${v}%`, v >= 6.5 ? 'high' : v >= 5.7 ? 'warn' : 'ok']; },
    kft: () => { const v = (0.6 + Math.random() * 1.4).toFixed(2); return [`Creatinine ${v} • Urea ${Math.round(18 + Math.random() * 40)}`, v > 1.3 ? 'high' : 'ok']; },
    lft: () => { const v = Math.round(12 + Math.random() * 70); return [`ALT ${v} • AST ${Math.round(10 + Math.random() * 50)}`, v > 56 ? 'high' : 'ok']; },
    lipid: () => { const v = Math.round(70 + Math.random() * 110); return [`LDL ${v} • HDL ${Math.round(35 + Math.random() * 30)} • TG ${Math.round(90 + Math.random() * 160)}`, v > 130 ? 'high' : v > 100 ? 'warn' : 'ok']; },
    tsh: () => { const v = (0.3 + Math.random() * 5).toFixed(2); return [`${v} mIU/L`, v > 4 || v < 0.4 ? 'high' : 'ok']; },
    vitd: () => { const v = Math.round(8 + Math.random() * 50); return [`${v} ng/mL`, v < 20 ? 'low' : v < 30 ? 'warn' : 'ok']; },
    urine: () => ['لا يوجد التهاب • سكر سلبي', 'ok'], crp: () => { const v = (0.5 + Math.random() * 30).toFixed(1); return [`${v} mg/L`, v > 5 ? 'high' : 'ok']; },
    trop: () => { const v = (Math.random() * .12).toFixed(3); return [`${v} ng/mL`, v > .04 ? 'high' : 'ok']; }, preg: () => ['سلبي', 'ok'],
  };
  const RADRES = { cxr: 'الرئتين سليمة، لا يوجد ارتشاح، القلب حجمه طبيعي', us: 'الكبد والكلى والمرارة سليمة، لا توجد حصوات', echo: 'وظيفة القلب 58%، الصمامات سليمة', ct: 'لا يوجد نزيف أو كتل، الفحص طبيعي', mri: 'انزلاق غضروفي بسيط L4-L5 بدون ضغط على الأعصاب', mammo: 'BI-RADS 1 — طبيعي', xbone: 'لا يوجد كسر، تورم بسيط في الأنسجة', dexa: 'T-score −1.4 — هشاشة بسيطة' };
  function result(o) { if (o.kind === 'rad') return { text: RADRES[o.test] || 'طبيعي', flag: o.test === 'mri' ? 'warn' : 'ok' }; const [text, flag] = (RES[o.test] || (() => ['طبيعي', 'ok']))(); return { text, flag }; }
  function prescribe(d, mrn, doctor, items) { const r = { id: uid('R'), no: nextNo(d.rx, 'RX-', 7299), mrn, doctor, items, at: Date.now(), status: 'new' }; d.rx.push(r); return r; }

  /* ===== الإسعاف وزر الطوارئ ===== */
  const SPEED = 30;                              // بكسل على الخريطة = دقيقة حقيقية تقريباً
  const DUR = { go: 50e3, scene: 35e3, back: 50e3, auto: 20e3, accept: 6e3 };  // العرض مسرّع: دقايق حقيقية تطلع ثواني
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function legPos(l, t = Date.now()) { if (!l) return null; const p = Math.min(1, Math.max(0, (t - l.t0) / l.dur)); const e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; return { x: l.fx + (l.tx - l.fx) * e, y: l.fy + (l.ty - l.fy) * e, p }; }
  function unitPos(d, id) { const u = uSt(d, id); const s = u.mission && d.sos.find(x => x.id === u.mission); if (s && s.leg && (s.status === 'enroute' || s.status === 'transport')) return legPos(s.leg); return { x: u.x, y: u.y, p: 0 }; }
  function etaMin(s) { if (!s.leg) return null; const lp = legPos(s.leg); return Math.max(1, Math.round((1 - lp.p) * s.leg.mins)); }
  /* موقع المريض الحقيقي (GPS من موبايله): يتحسب بعده الحقيقي عن المستشفى، ويتحط على الخريطة بالاتجاه والمسافة */
  const PX_KM = 45; // بكسل على الخريطة لكل كيلومتر
  function haversine(a, b) { const R = 6371, r = x => x * Math.PI / 180, dLa = r(b.lat - a.lat), dLo = r(b.lng - a.lng); const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
  function geoSet(d, s, g) {
    if (!s) return;
    if (!g || g.lat == null) { s.geoSt = 'none'; s.geoErr = (g && g.err) || 'unavailable'; if (!s.areaPicked) { s.area = 'الموقع غير محدد — اتصل بالمريض'; s.x = HD.HOSP_POS[0]; s.y = HD.HOSP_POS[1]; } log(d, 'map-pin-off', `${s.no}: موقع ${s.name} ما اتحددش من الـ GPS — لازم مكالمة`, 'sos'); return; }
    s.lat = +(+g.lat).toFixed(6); s.lng = +(+g.lng).toFixed(6); s.acc = Math.round(g.acc || 0); s.geoAt = g.at || Date.now(); s.geoSt = 'ok'; delete s.geoErr;
    const H = window.ME && window.ME.hosp;
    if (H) {
      s.km = +haversine(H, s).toFixed(1);
      const dx = (s.lng - H.lng) * 111.32 * Math.cos(H.lat * Math.PI / 180), dy = (s.lat - H.lat) * 110.57;
      s.x = Math.round(Math.max(20, Math.min(780, HD.HOSP_POS[0] + dx * PX_KM))); s.y = Math.round(Math.max(20, Math.min(480, HD.HOSP_POS[1] - dy * PX_KM)));
    }
    s.area = 'الموقع الحقيقي (GPS' + (s.acc ? ' • دقة ' + s.acc + 'م' : '') + ')' + (s.km != null ? ' • ' + s.km + ' كم من المستشفى' : '');
  }
  const mapsUrl = s => s && s.lat != null ? 'https://www.google.com/maps/search/?api=1&query=' + s.lat + ',' + s.lng : '';
  // سطر الموقع للإسعاف والطوارئ: رابط خرائط جوجل أو تنبيه "اتصل بالمريض"
  function geoHtml(s) {
    if (!s) return '';
    if (s.lat != null) return `<a href="${mapsUrl(s)}" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:5px;background:#e7f7ee;color:#0e7c4a;border-radius:9px;padding:3px 10px;font-weight:700;font-size:12.5px;text-decoration:none">📍 افتح الموقع في خرائط جوجل${s.acc ? ' (دقة ' + s.acc + 'م)' : ''}</a>`;
    if (s.geoSt === 'wait') return '<span style="display:inline-flex;gap:5px;background:#fff4e0;color:#9a5b00;border-radius:9px;padding:3px 10px;font-weight:700;font-size:12.5px">⏳ جاري تحديد موقع المريض…</span>';
    return `<span style="display:inline-flex;gap:5px;background:#fdecec;color:#b42318;border-radius:9px;padding:3px 10px;font-weight:700;font-size:12.5px">⚠ الموقع غير محدد — اتصل بالمريض${s.phone ? ' ' + s.phone : ''}</span>`;
  }
  function sos(d, o) {
    const A = o.area && HD.AREAS.find(a => a[0] === o.area);
    const s = { id: uid('S'), no: nextNo(d.sos, 'EM-', 900), mrn: o.mrn || null, name: o.name || patName(d, o.mrn), phone: o.phone || (HD.pat(o.mrn) || {}).phone || '', kind: o.kind || 'sos', reason: o.reason || 'زر الطوارئ', area: A ? A[0] + ' (اختارها المريض)' : 'جاري تحديد الموقع…', areaPicked: !!A, x: A ? A[1] : HD.HOSP_POS[0], y: A ? A[2] : HD.HOSP_POS[1], at: Date.now(), status: 'new', source: o.source || 'app', people: o.people || 1, notes: o.notes || '', geoSt: 'wait' };
    if (o.geo !== undefined) geoSet(d, s, o.geo);
    d.sos.push(s);
    log(d, 'siren', `${s.kind === 'sos' ? 'زر طوارئ' : 'طلب إسعاف'} من ${s.name} — ${s.area}: ${s.reason}`, 'sos');
    return s;
  }
  function nearestUnit(d, s) { return HD.UNITS.filter(u => (d.units[u.id] || {}).status !== 'busy').map(u => ({ u, km: dist([uSt(d, u.id).x, uSt(d, u.id).y], [s.x, s.y]) })).sort((a, b) => a.km - b.km)[0]; }
  function dispatch(d, sosId, unitId, auto) {
    const s = d.sos.find(x => x.id === sosId); if (!s || s.status !== 'new') return;
    const n = unitId ? { u: HD.UNITS.find(u => u.id === unitId) } : nearestUnit(d, s); if (!n) return;
    const st = uSt(d, n.u.id); st.status = 'busy'; st.mission = s.id;
    s.unit = n.u.id; s.status = 'assigned'; s.assigned = Date.now(); s.auto = !!auto;
    log(d, 'ambulance', `${auto ? 'إرسال آلي' : 'مركز الإسعاف'}: السيارة ${n.u.id} (${n.u.plate}) طالعة لـ ${s.name} — ${s.area}`, 'sos');
  }
  function advance(d, sosId, to, extra) {
    const s = d.sos.find(x => x.id === sosId); if (!s) return;
    const st = s.unit ? uSt(d, s.unit) : {}, now = Date.now();
    if (to === 'enroute') { const m = Math.max(3, Math.round(dist([st.x, st.y], [s.x, s.y]) / SPEED + 2)); s.leg = { fx: st.x, fy: st.y, tx: s.x, ty: s.y, t0: now, dur: DUR.go, mins: m }; s.enroute = now; }
    if (to === 'onscene') { st.x = s.x; st.y = s.y; s.onscene = now; s.leg = null; }
    if (to === 'transport') {
      s.vitals = s.vitals || (extra && extra.vitals) || (d.seeded === 'live' ? null : { hr: 112, bp: '150/95', spo2: 93, rr: 22, gcs: 15, temp: 37.4 });
      s.triage = (extra && extra.triage) || s.triage || 2; s.dx = (extra && extra.dx) || s.dx || s.reason;
      s.leg = { fx: s.x, fy: s.y, tx: HD.HOSP_POS[0], ty: HD.HOSP_POS[1], t0: now, dur: DUR.back, mins: Math.max(3, Math.round(dist([s.x, s.y], HD.HOSP_POS) / SPEED + 2)) }; s.transport = now;
      if (!d.er.some(e => e.sos === s.id)) d.er.push({ id: uid('ER'), sos: s.id, mrn: s.mrn, name: s.name, age: (HD.pat(s.mrn) || {}).age || '', complaint: s.dx, triage: s.triage, vitals: s.vitals, at: now, status: 'incoming', src: 'ambulance', unit: s.unit });
      log(d, 'activity', `السيارة ${s.unit} راجعة بـ ${s.name} — العلامات الحيوية وصلت للطوارئ (فرز ${s.triage})`, 'sos');
    }
    if (to === 'arrived') {
      st.x = HD.HOSP_POS[0]; st.y = HD.HOSP_POS[1]; st.status = 'free'; st.mission = null; s.arrived = now; s.leg = null;
      const e = d.er.find(x => x.sos === s.id); if (e) { e.arrivedAt = now; if (e.bedReady) { e.bed = e.bedReady; e.status = 'treating'; e.takenAt = now; } else e.status = 'waiting'; }
      log(d, 'hospital', `${s.name} وصل الطوارئ بالسيارة ${s.unit}`, 'sos');
    }
    if (to === 'cancel') { st.status = 'free'; st.mission = null; s.leg = null; }
    s.status = to;
  }
  /* المحرك: يمشي المهام لقدام وحده لو محدش داس (باش العرض يكمل حتى من شاشة وحدة) */
  function tick() {
    const d = read(), now = Date.now();
    const work = d.seeded === 'live' ? [] : d.sos.filter(s => (s.status === 'new' && s.geoSt !== 'wait' && now - s.at > DUR.auto) || (s.status === 'assigned' && now - s.assigned > DUR.accept) || (s.status === 'enroute' && legPos(s.leg).p >= 1) || (s.status === 'onscene' && now - s.onscene > DUR.scene) || (s.status === 'transport' && legPos(s.leg).p >= 1));
    // الرعاية المنزلية: توزيع آلي بعد 25 ثانية، والفريق يوصل ويخلص وحده
    const hw = d.homecare.filter(h => (h.status === 'new' && now - h.at > 25e3) || (h.status === 'enroute' && h.leg && legPos(h.leg).p >= 1) || (h.status === 'onsite' && now - h.onsite > 45e3));
    // جلسات الكلى: تخلص وحدها لما يكمل وقتها
    const dw = d.dialysis.filter(s => s.status === 'on' && now - s.start >= s.dur);
    const cw = d.care.filter(c => c.status === 'enroute' && c.leg && legPos(c.leg).p >= 1);
    if (!work.length && !hw.length && !dw.length && !cw.length) return;
    update(x => {
      hw.forEach(w => { const h = x.homecare.find(y => y.id === w.id); if (!h) return;
        if (h.status === 'new') { const busy = x.homecare.filter(y => ['enroute', 'onsite'].includes(y.status)).map(y => y.team); const T = HD.HOME_TEAMS.find(t => (t.does || { H1: 'visit', H2: 'nurse', H3: 'lab' }[t.id]) === (h.kind === 'lab' ? 'lab' : h.kind === 'nurse' ? 'nurse' : 'visit') && !busy.includes(t.id)) || HD.HOME_TEAMS.find(t => !busy.includes(t.id)); if (T) homeAdvance(x, h.id, 'enroute', T.id); }
        else if (h.status === 'enroute') homeAdvance(x, h.id, 'onsite'); else homeAdvance(x, h.id, 'done'); });
      cw.forEach(w => careAdvance(x, w.id, 'atdoor'));
      dw.forEach(w => { const s = x.dialysis.find(y => y.id === w.id); if (s && s.status === 'on') dialysisEnd(x, s); });
    });
    if (!work.length) return;
    update(x => work.forEach(w => {
      const s = x.sos.find(y => y.id === w.id); if (!s) return;
      if (s.status === 'new' && now - s.at > DUR.auto) dispatch(x, s.id, null, true);
      else if (s.status === 'assigned' && now - s.assigned > DUR.accept) advance(x, s.id, 'enroute');
      else if (s.status === 'enroute' && legPos(s.leg).p >= 1) advance(x, s.id, 'onscene');
      else if (s.status === 'onscene' && now - s.onscene > DUR.scene) advance(x, s.id, 'transport');
      else if (s.status === 'transport' && legPos(s.leg).p >= 1) advance(x, s.id, 'arrived');
    }));
  }
  let ticking = false;
  function live(ms) { if (ticking) return; ticking = true; setInterval(tick, ms || 1500); tick(); }
  const SOS_ST = { new: ['جديد — ينتظر سيارة', 'red'], assigned: ['السيارة اتحددت', 'amber'], enroute: ['السيارة في الطريق', 'amber'], onscene: ['المسعفين وصلوا', 'blue'], transport: ['في الطريق للمستشفى', 'violet'], arrived: ['وصل الطوارئ', 'green'], cancel: ['ملغي', ''] };

  /* ===== التنويم والأسرّة ===== */
  /* ===== التنويم: كل دخول يفتح سجل دائم (ADM-…) في الأرشيف — الخروج يقفله بالتاريخ والمدة والنتيجة، وتنظيف السرير ما يمسحش حاجة ===== */
  const wardOf = bed => (HD.WARDS || []).find(w => String(bed).startsWith(w.id + '-')) || { id: String(bed).split('-')[0], name: String(bed).split('-')[0] };
  function admOpen(d, mrn, bed, o) {
    const W = wardOf(bed), a = { id: uid('AD'), no: nextNo(d.adm, 'ADM-', 1000), mrn, bed, ward: W.id, wardName: W.name, at: (o && o.at) || Date.now(), dx: (o && o.dx) || '', doctor: (o && o.doctor) || 'D01', from: (o && o.from) || '', status: 'in', moves: [], by: (window.ME && ME.name) || '' };
    d.adm.push(a); return a;
  }
  function admit(d, mrn, bed, o) { const a = admOpen(d, mrn, bed, o); d.beds[bed] = { mrn, since: Date.now(), dx: (o && o.dx) || '', doctor: (o && o.doctor) || 'D01', status: 'occ', diet: (o && o.diet) || 'عادي', adm: a.id }; log(d, 'bed-double', `تنويم ${patName(d, mrn)} — ${HD.bedLabel(bed)} • ${a.no}`, 'ward'); return a; }
  const admFor = (d, bed) => { const x = d.beds[bed]; if (!x || !x.mrn) return null; return d.adm.find(a => a.id === x.adm) || d.adm.find(a => a.mrn === x.mrn && a.status === 'in') || (x.adm = admOpen(d, x.mrn, bed, { at: x.since, dx: x.dx, doctor: x.doctor }).id, d.adm.find(a => a.id === x.adm)); };
  function discharge(d, bed, o) {
    const x = d.beds[bed]; if (!x || !x.mrn) return null; const a = admFor(d, bed), out = Date.now();
    Object.assign(a, { status: 'discharged', out, days: Math.max(1, Math.ceil((out - a.at) / 864e5)), outcome: (o && o.outcome) || 'خروج بتحسن', dxOut: (o && o.dx) || x.dx || a.dx, outBy: (window.ME && ME.name) || '' });
    d.beds[bed] = { status: 'clean', since: out };
    log(d, 'log-out', `خروج ${patName(d, x.mrn)} من ${HD.bedLabel(bed)} — ${a.no} (${a.days} يوم) في الأرشيف، السرير للتنظيف`, 'ward');
    return a;
  }
  function transfer(d, from, to) { const a = admFor(d, from); d.beds[to] = d.beds[from]; d.beds[from] = { status: 'clean', since: Date.now() }; if (a) { const W = wardOf(to); a.moves = (a.moves || []).concat({ at: Date.now(), from, to }); a.bed = to; a.ward = W.id; a.wardName = W.name; } return a; }
  function nurseCall(d, bed, type) { const b = d.beds[bed]; const c = { id: uid('N'), bed, mrn: b && b.mrn, type, at: Date.now(), status: 'new' }; d.nurse.push(c); log(d, 'bell-ring', `نداء ${({ call: 'تمريض', pain: 'ألم', help: 'مساعدة', urgent: 'عاجل', meal: 'طلب أكل', water: 'طلب من الغرفة', visit: 'تصريح زيارة' })[type] || type} — ${HD.bedLabel(bed)}`, 'nurse'); return c; }

  /* ===== بنك الدم، الشكاوي، الأعطال، الحوادث ===== */
  function bloodReq(d, o) {
    const r = { id: uid('BL'), no: nextNo(d.blood, 'BR-', 400), mrn: o.mrn, name: o.name || patName(d, o.mrn), group: o.group || (person(d, o.mrn).blood) || 'O+', comp: o.comp || 'RBC', units: o.units || 2, from: o.from || 'الطوارئ', urgent: !!o.urgent, at: Date.now(), status: 'new' };
    d.blood.push(r); log(d, 'droplet', `طلب دم ${r.urgent ? 'عاجل ' : ''}من ${r.from}: ${r.units} وحدة ${r.group} — ${r.name}`, 'blood'); return r;
  }
  const FB_SLA = { 1: 4, 2: 24, 3: 72 };  // ساعات الحل حسب الأولوية
  function feedback(d, o) {
    const stars = o.stars || 0, prio = o.prio || (stars && stars <= 2 ? 1 : stars === 3 ? 2 : stars ? 3 : 2);
    const f = { id: uid('F'), no: nextNo(d.feedback, 'CX-', 300), mrn: o.mrn || null, name: o.name || (o.mrn ? patName(d, o.mrn) : 'زائر'), source: o.source || 'app', stars, text: o.text || '', cat: o.cat || 'عام', dept: o.dept || 'خدمة المرضى', prio, kind: o.kind || (stars >= 4 ? 'praise' : 'complaint'), at: Date.now(), status: stars >= 4 ? 'closed' : 'new' };
    d.feedback.push(f);
    if (f.kind !== 'praise') log(d, 'inbox', `شكوى جديدة (${f.source === 'app' ? 'التطبيق' : f.source === 'room' ? 'تابلت الغرفة' : f.source === 'whatsapp' ? 'الواتساب' : f.source}): ${f.cat} — ${f.name}`, 'feedback');
    return f;
  }
  function fault(d, o) {
    const f = { id: uid('FX'), no: nextNo(d.faults, 'WO-', 700), device: o.device, text: o.text, prio: o.prio || 2, by: o.by || 'القسم', at: Date.now(), status: 'new' };
    d.faults.push(f); const D = HD.DEVICES.find(x => x.id === o.device);
    log(d, 'wrench', `بلاغ عطل ${f.no}: ${D ? D.name + ' (' + D.dept + ')' : o.device} — ${f.text}`, 'devices'); return f;
  }
  function incident(d, o) { const i = Object.assign({ id: uid('IN'), no: nextNo(d.incidents, 'IR-', 120), at: Date.now(), status: 'new', sev: 2 }, o); d.incidents.push(i); log(d, 'shield-alert', `بلاغ حادثة جودة ${i.no}: ${i.kind} — ${i.where}`, 'quality'); return i; }

  /* ===== الاستشارات عن بعد والرعاية المنزلية ===== */
  function tele(d, o) {
    const D = HD.doc(o.doctor), t = { id: uid('TV'), no: nextNo(d.tele, 'TV-', 200), mrn: o.mrn, doctor: o.doctor, complaint: o.complaint || 'استشارة', at: o.at || Date.now(), status: 'waiting', fee: Math.round(D.fee * .8) };
    d.tele.push(t); charge(d, o.mrn, `استشارة فيديو — ${D.name}`, t.fee, 'visit');
    log(d, 'video', `استشارة فيديو جديدة: ${patName(d, o.mrn)} مع ${D.name} — ${t.complaint}`, 'tele'); return t;
  }
  function homeReq(d, o) {
    const A = HD.AREAS.find(a => a[0] === o.area) || HD.AREAS[0], S = HD.HOME_SVC[o.kind] || HD.HOME_SVC.visit;
    const h = { id: uid('HC'), no: nextNo(d.homecare, 'HC-', 500), mrn: o.mrn, kind: o.kind, area: o.area || A[0], x: A[1] + 8, y: A[2] - 6, tests: o.tests || [], notes: o.notes || '', when: o.when || 'توا', at: Date.now(), status: 'new', price: S[1] };
    d.homecare.push(h); log(d, 'house-plus', `طلب رعاية منزلية: ${S[0]} — ${patName(d, o.mrn)} (${h.area})`, 'home'); return h;
  }
  function homeAdvance(d, id, to, team) {
    const h = d.homecare.find(x => x.id === id); if (!h) return; const now = Date.now();
    if (to === 'enroute') { const T = HD.HOME_TEAMS.find(t => t.id === (team || h.team)); h.team = T.id; h.leg = { fx: HD.HOSP_POS[0], fy: HD.HOSP_POS[1], tx: h.x, ty: h.y, t0: now, dur: 40e3, mins: Math.max(6, Math.round(dist(HD.HOSP_POS, [h.x, h.y]) / SPEED + 4)) }; log(d, 'car', `${T.name} (${T.crew.join(' و')}) طالع لـ ${patName(d, h.mrn)} — ${h.area}`, 'home'); }
    if (to === 'onsite') { h.leg = null; h.onsite = now; }
    if (to === 'done') {
      h.done = now; const S = HD.HOME_SVC[h.kind]; charge(d, h.mrn, S[0], h.price, 'home');
      (h.tests.length ? h.tests : h.kind === 'lab' ? ['cbc', 'fbs'] : []).forEach(t => { const o = order(d, h.mrn, t, 'D01', false); if (o) { o.status = 'collected'; o.home = true; } });
      log(d, 'circle-check', `الزيارة المنزلية ${h.no} خلصت — ${patName(d, h.mrn)}${h.kind === 'lab' ? ' • العينات في الطريق للمختبر' : ''}`, 'home');
    }
    h.status = to;
  }

  /* ===== غسيل الكلى (الجلسة 4 ساعات، في العرض مسرّعة لـ 15 دقيقة) ===== */
  const HD_DUR = 900e3;
  function dialysisStart(d, s) { s.status = 'on'; s.start = Date.now(); s.dur = HD_DUR; log(d, 'activity', `بداية جلسة غسيل كلى — ${patName(d, s.mrn)} على الجهاز ${s.machine}`, 'dialysis'); }
  function dialysisEnd(d, s) { s.status = 'done'; s.end = Date.now(); s.postW = +(s.preW - s.uf).toFixed(1); charge(d, s.mrn, 'جلسة غسيل كلى', 450, 'dialysis'); log(d, 'circle-check', `جلسة الكلى خلصت — ${patName(d, s.mrn)} (سحب ${s.uf} لتر)`, 'dialysis'); }

  /* ===== رسائل الواتساب الصادرة: كل رسالة تبعتها المنظومة تتسجل هنا (تذكيرات، قسائم، تقارير، تأكيدات) ===== */
  function wa(d, o) {
    const m = { id: uid('W'), at: Date.now(), to: o.to || '', name: o.name || '', text: o.text, kind: o.kind || 'info', attach: o.attach || null, qr: o.qr || null, group: o.group || o.to || o.name };
    d.wa.push(m); return m;
  }
  // الحالة الحقيقية من ميتا (sent/delivered/read/failed) لو الربط شغال — غير هكي محاكاة للعرض
  const waTick = m => { if (m.st && m.st !== 'test') return m.st; const s = (Date.now() - m.at) / 1000; return s < 2 ? 'sent' : s < 9 ? 'delivered' : 'read'; };

  /* ===== حجز خدمات البيت (ممرضات، قابلات، علاج طبيعي، طبيب للبيت) ===== */
  const areaXY = n => { const A = HD.AREAS.find(a => a[0] === n) || HD.AREAS[0]; return [A[1], A[2]]; };
  function careBook(d, o) {
    const S = HD.careSvc(o.svc), P = HD.carePro(o.pro), days = o.days || 1, price = S.price * days - (days >= 7 ? Math.round(S.price * days * .15) : days >= 3 ? Math.round(S.price * days * .08) : 0);
    const c = { id: uid('CR'), no: nextNo(d.care, 'CR-', 3100), code: String(Math.floor(100000 + Math.random() * 899999)), mrn: o.mrn, name: o.name || patName(d, o.mrn), phone: o.phone || (person(d, o.mrn).phone || ''), svc: o.svc, pro: o.pro, area: o.area, when: o.when || 'توا', slot: o.slot || '', days, done: 0, price, notes: o.notes || '', at: Date.now(), status: 'confirmed', visits: [] };
    d.care.push(c); charge(d, o.mrn, `${S.name} — ${days} ${S.unit}${days > 1 ? ' (باقة)' : ''}`, price, 'home');
    log(d, S.ic, `حجز خدمة بيت ${c.no}: ${S.name} — ${c.name} مع ${P.name} (${c.area} • ${c.when})`, 'care');
    wa(d, { to: c.phone, name: c.name, kind: 'booking', text: `تم تأكيد حجزك ✅\n${S.name} مع ${P.name}\nالموعد: ${c.when}${c.slot ? ' الساعة ' + c.slot : ''}\nالعنوان: ${c.area}\nالمبلغ: ${price} د.ل\nوري كود الـ QR للممرضة لما توصل باش تتأكد من هويتها.`, qr: 'HSP-CARE:' + c.no + ':' + c.code });
    wa(d, { to: P.id, name: P.name, kind: 'staff', text: `عندك زيارة جديدة ${c.no}: ${S.name}\nالمريض: ${c.name} — ${c.area}\nالموعد: ${c.when}${c.slot ? ' ' + c.slot : ''}${c.notes ? '\nملاحظة: ' + c.notes : ''}` });
    return c;
  }
  function careAdvance(d, id, to, extra) {
    const c = d.care.find(x => x.id === id); if (!c) return; const P = HD.carePro(c.pro), S = HD.careSvc(c.svc), now = Date.now();
    if (to === 'enroute') { const [fx, fy] = areaXY(P.area), [tx, ty] = areaXY(c.area); c.leg = { fx, fy, tx: tx + 6, ty: ty - 6, t0: now, dur: 35e3, mins: Math.max(6, Math.round(dist([fx, fy], [tx, ty]) / SPEED + 5)) }; wa(d, { to: c.phone, name: c.name, kind: 'track', text: `${P.name} طالعة ليك توا 🚗 توصل خلال ${c.leg.mins} دقيقة تقريباً.` }); log(d, 'car', `${P.name} في الطريق لـ ${c.name} — ${c.area}`, 'care'); }
    if (to === 'atdoor') { c.leg = null; c.atdoor = now; wa(d, { to: c.phone, name: c.name, kind: 'track', text: `${P.name} وصلت قدام البيت. جهّز كود الـ QR.` }); }
    if (to === 'visit') { c.visitAt = now; log(d, 'scan-line', `${P.name} مسحت كود ${c.no} — الهوية مؤكدة، بدت الزيارة`, 'care'); }
    if (to === 'done') {
      c.done++; const v = Object.assign({ at: now }, extra || {}); c.visits.push(v); c.leg = null;
      log(d, 'circle-check', `زيارة ${S.name} خلصت (${c.done}/${c.days}) — ${c.name}`, 'care');
      wa(d, { to: c.phone, name: c.name, kind: 'report', text: `تقرير الزيارة من ${P.name}:\n${(v.checks || []).map(x => '✓ ' + x).join('\n')}${v.vitals ? '\nالقياسات: ' + v.vitals : ''}${v.note ? '\nملاحظة: ' + v.note : ''}${c.done < c.days ? '\nالزيارة الجاية بكرة نفس الوقت.' : '\nالباقة خلصت — نتمنالكم الصحة 🤍 قيّمي الخدمة من التطبيق.'}`, attach: 'تقرير-' + c.no + '.pdf' });
      if (v.alert) { wa(d, { to: 'D05', name: HD.doc('D05').full, kind: 'staff', text: `تنبيه من زيارة منزلية ${c.no}: ${v.alert} — المريضة ${c.name}. يرجى التواصل.` }); log(d, 'triangle-alert', `تنبيه للطبيب من زيارة البيت: ${v.alert} — ${c.name}`, 'care'); }
      to = c.done >= c.days ? 'done' : 'confirmed';
    }
    c.status = to;
  }

  /* ===== المتابعة الذكية بعد العلاج: المنظومة تسأل المريض على حاله وتذكره بموعده، والذكاء الاصطناعي يقرا الرد ===== */
  const FU_TPL = {
    fracture: { name: 'كسر — جبس', doctor: 'D06', days: 30, steps: [[1, 'ask', 'كيف رجلك اليوم؟ قيّم الوجع من 0 لـ 10، وفيه تورم أو تنميل في الأصابع؟'], [3, 'tip', 'نصيحة: خلّي رجلك مرفوعة على مخدتين وحرّك أصابعك كل ساعة 🦶 وكيف الوجع اليوم؟'], [7, 'ask', 'أسبوع على الجبس 💪 كيف الوجع؟ تقدر تنام كويس؟'], [14, 'ask', 'نص المدة عدّت! فيه حكة أو ريحة من الجبس أو جرح؟'], [21, 'ask', 'باقي 9 أيام على المراجعة. كيف حالك والوجع؟'], [27, 'remind', 'تذكير: مراجعتك مع د. عمر يوسف بعد 3 أيام لفك الجبس وأشعة متابعة. تبي تثبّت الموعد؟'], [29, 'remind', 'بكرة موعدك 🗓 امسح الكود في الكشك عند وصولك. الأشعة محجوزة قبل الكشف.'], [30, 'appt', 'موعد المراجعة وفك الجبس']] },
    surgery: { name: 'بعد عملية', doctor: 'D11', days: 14, steps: [[1, 'ask', 'الحمد لله على السلامة 🤍 كيف الجرح والوجع اليوم من 0 لـ 10؟ فيه حرارة؟'], [3, 'ask', 'كيف الجرح؟ فيه احمرار أو إفرازات؟'], [7, 'remind', 'موعد فك الغرز بعد 3 أيام في عيادة الجراحة.'], [10, 'appt', 'فك الغرز'], [14, 'ask', 'أسبوعين بعد العملية — كيف حالك العام؟']] },
    csection: { name: 'بعد ولادة قيصرية', doctor: 'D05', days: 40, steps: [[1, 'ask', 'مبروك المولود 🤍 كيف الجرح والنزيف اليوم؟ والرضاعة ماشية؟'], [3, 'ask', 'كيف نفسيتك ونومك؟ وفيه حرارة أو صداع شديد؟'], [7, 'ask', 'أسبوع! كيف الجرح؟ والمولود ياكل كويس؟'], [14, 'remind', 'تذكير: تطعيم المولود الأسبوع الجاي في عيادة الأطفال.'], [38, 'remind', 'مراجعة الأربعين بعد يومين مع د. مريم.'], [40, 'appt', 'مراجعة الأربعين']] },
    cardiac: { name: 'بعد قسطرة قلب', doctor: 'D03', days: 30, steps: [[1, 'ask', 'كيف حالك بعد القسطرة؟ مكان القسطرة فيه تورم أو نزيف؟'], [5, 'ask', 'فيه ضيق نفس أو ألم في الصدر أو تعب غير عادي؟'], [10, 'tip', 'تذكير: الأسبرين والدواء الجديد يومياً بدون انقطاع 💊 كيف حالك؟'], [28, 'remind', 'موعد متابعة القلب وتخطيط بعد يومين.'], [30, 'appt', 'متابعة القلب']] },
    diabetes: { name: 'متابعة سكري', doctor: 'D01', days: 90, steps: [[7, 'ask', 'ابعتلنا قراءة السكر الصايم هذا الأسبوع 🩸'], [14, 'ask', 'كيف قراءات السكر؟ فيه هبوط أو دوخة؟'], [30, 'ask', 'شهر على الجرعة الجديدة — ابعت آخر 3 قراءات.'], [85, 'remind', 'تحليل السكر التراكمي ومراجعة د. أحمد بعد 5 أيام.'], [90, 'appt', 'مراجعة السكري']] },
  };
  /* تحليل رد المريض: يطلّع رقم الألم وعلامات الخطر ويقرر مستوى الخطورة */
  function analyze(text) {
    const t = String(text || ''), m = t.match(/(?<!\d)(\d{1,2})(?!\d)/), pain = m && +m[1] <= 10 ? +m[1] : null, flags = [];
    const RED = [['ازرق|زرقة|زرقا', 'تغيّر لون الأصابع'], ['خدر|تنميل|ما نحسش', 'تنميل/خدر'], ['حرارة|سخانة|سخونة', 'حرارة'], ['نزيف|دم ', 'نزيف'], ['صديد|ريحة|إفرازات|افرازات', 'علامات التهاب'], ['ضيق|نفسي|نتنفس', 'ضيق تنفس'], ['صدري|الصدر', 'ألم في الصدر'], ['صداع شديد', 'صداع شديد']];
    const AMB = [['تورم|منفوخ|منفوخة|انتفاخ', 'تورم'], ['ما نقدرش نرقد|ما رقدتش|نوم', 'قلة نوم'], ['حكة|يحكني|يحكّني', 'حكة'], ['هبوط|دوخة|دايخ', 'دوخة'], ['تعب', 'تعب']];
    const tn = t.replace(/(ما فيش|مافيش|ما عنديش|بدون|لا يوجد|لا)\s+\S+/g, ' '); // "ما فيش هبوط" ما تتحسبش عرض
    RED.forEach(([re, n]) => { if (new RegExp(re).test(tn)) flags.push([n, 'high']); });
    AMB.forEach(([re, n]) => { if (new RegExp(re).test(tn)) flags.push([n, 'med']); });
    const risk = flags.some(f => f[1] === 'high') || pain >= 8 ? 'high' : flags.length || pain >= 5 ? 'med' : 'low';
    const ok = /تمام|الحمد|أحسن|احسن|باهي|كويس|زين|مليح/.test(t);
    const summary = risk === 'high' ? 'علامات خطر — يحتاج تواصل من الطبيب اليوم' : risk === 'med' ? 'تحسن جزئي — نتابعوا بعد يومين' : ok || pain != null ? 'التعافي ماشي كويس' : 'رد عادي';
    return { pain, flags, risk, summary };
  }
  function fuPlan(d, o) {
    const T = FU_TPL[o.tpl], start = o.start || Date.now(), D = HD.doc(o.doctor || T.doctor), p = person(d, o.mrn);
    const f = { id: uid('FU'), no: nextNo(d.fu, 'FU-', 600), mrn: o.mrn, tpl: o.tpl, dx: o.dx || T.name, doctor: D.id, start, risk: 'low', alert: null, steps: T.steps.map(([dd, kind, text]) => ({ d: dd, kind, text, at: start + dd * 864e5, status: 'due' })) };
    const ap = f.steps.find(x => x.kind === 'appt'), at = new Date(ap.at); at.setHours(D.hours[0] + 1, 0, 0, 0);
    const b = book(d, { mrn: o.mrn, doctor: D.id, at: at.getTime(), slot: fmt(at.getTime()), source: 'followup', paid: true }); f.booking = b.id; f.appt = at.getTime();
    d.fu.push(f);
    if (!o.quiet) { log(d, 'bot', `خطة متابعة ذكية ${f.no}: ${p.name} — ${f.dx} (${f.steps.length} رسائل، المراجعة ${dateLabel(f.appt)})`, 'followup'); wa(d, { to: p.phone, name: p.name, kind: 'followup', group: 'fu:' + f.mrn, text: `مرحبا ${p.name.split(' ')[0]} 🤍 معاك مساعد ${HOSP.name} الذكي.\nحنتابعوا معاك حالتك (${f.dx}) خطوة بخطوة، ونذكروك بمراجعتك مع ${D.full} يوم ${dateLabel(f.appt)}.\nرد علينا في أي وقت لو حسيت بأي حاجة.` }); }
    return f;
  }
  function fuSend(d, id, i) {
    const f = d.fu.find(x => x.id === id), st = f.steps[i], p = person(d, f.mrn); if (!st || st.kind === 'appt') return;
    st.status = 'sent'; st.sent = Date.now();
    const b = d.bookings.find(x => x.id === f.booking);
    wa(d, { to: p.phone, name: p.name, kind: 'followup', group: 'fu:' + f.mrn, text: st.text, qr: st.kind === 'remind' && b ? 'HSP-BOOK:' + b.code : null });
  }
  function fuReply(d, id, text) {
    const f = d.fu.find(x => x.id === id), p = person(d, f.mrn), D = HD.doc(f.doctor);
    let st = f.steps.filter(x => x.status === 'sent' && !x.reply).pop();
    // المريض كتب من نفسه بدون سؤال مفتوح: نزيدوا رسالة جديدة في مكانها من الخط الزمني
    if (!st) { st = { d: Math.floor((Date.now() - f.start) / 864e5), kind: 'chat', text: '', at: Date.now(), status: 'sent', sent: Date.now() }; const k = f.steps.findIndex(x => x.at > st.at); f.steps.splice(k < 0 ? f.steps.length : k, 0, st); }
    st.reply = text; st.replied = Date.now(); st.ai = analyze(text); f.risk = st.ai.risk;
    wa(d, { to: p.phone, name: p.name, kind: 'followup-in', group: 'fu:' + f.mrn, inbound: true, text });
    const ans = st.ai.risk === 'high' ? `شكراً ${p.name.split(' ')[0]}. اللي وصفته يحتاج يشوفه الطبيب اليوم ⚠️\n${D.full} وصله تنبيه وحيتصل بيك خلال ساعة. لو الحالة زادت توجه للطوارئ أو اضغط زر SOS في التطبيق.` : st.ai.risk === 'med' ? 'شكراً على الرد 🙏 الأعراض هذي متوقعة في المرحلة هذي. خلّي رجلك/الجرح مرتاح، وخذ المسكن حسب الوصفة. نسألوا عليك بعد يومين.' : 'الحمد لله 🤍 التعافي ماشي كويس. كمّل على نفس التعليمات، ونذكروك قبل موعدك.';
    wa(d, { to: p.phone, name: p.name, kind: 'followup', group: 'fu:' + f.mrn, text: ans });
    if (st.ai.risk === 'high') { f.alert = { at: Date.now(), text: st.ai.flags.map(x => x[0]).join('، ') || 'ألم شديد' }; wa(d, { to: D.id, name: D.full, kind: 'doctor', text: `⚠️ تنبيه متابعة ذكية ${f.no}\nالمريض: ${p.name} (${f.dx})\nالرد: "${text}"\nالتحليل: ${f.alert.text}\nالمطلوب: اتصال اليوم أو تقديم الموعد.` }); log(d, 'triangle-alert', `المتابعة الذكية: علامات خطر عند ${p.name} — ${f.alert.text}. ${D.name} تبلّغ`, 'followup'); }
    else log(d, 'bot', `رد متابعة: ${p.name} — ${st.ai.summary}${st.ai.pain != null ? ' (الألم ' + st.ai.pain + '/10)' : ''}`, 'followup');
    return st;
  }

  /* ===== الإحالات: تحويل المريض لمختبر أو صيدلية أو مستشفى أو طبيب شريك — والشريك يشوف اسمه وطلبه ===== */
  function refer(d, o) {
    const P = HD.partner(o.to), p = person(d, o.mrn), r = { id: uid('RF'), no: nextNo(d.refs, 'RF-', 900), code: String(Math.floor(1000 + Math.random() * 9000)), mrn: o.mrn, to: o.to, kind: P.type, items: o.items || [], note: o.note || '', doctor: o.doctor || 'D01', urgent: !!o.urgent, at: Date.now(), status: 'sent' };
    d.refs.push(r);
    log(d, 'share-2', `إحالة ${r.no}: ${p.name} ← ${P.name}${r.items.length ? ' (' + r.items.map(t => (HD.test(t) || { name: t }).name).join('، ') + ')' : ''}`, 'refs');
    if (!o.quiet) wa(d, { to: p.phone, name: p.name, kind: 'booking', text: `تم تحويلك لـ ${P.name} (${P.area}) ✅\n${r.items.length ? 'المطلوب: ' + r.items.map(t => (HD.test(t) || { name: t }).name).join('، ') + '\n' : ''}${P.disc ? 'عندك خصم ' + P.disc + '% كمريض ' + HOSP.short + '\n' : ''}وريهم الكود، والنتيجة ترجع لملفك عندنا وحدها.`, qr: 'HSP-REF:' + r.no + ':' + r.code });
    return r;
  }
  function refAdvance(d, id, to, txt) {
    const r = d.refs.find(x => x.id === id), P = HD.partner(r.to), p = person(d, r.mrn); r.status = to; r[to + 'At'] = Date.now();
    if (to === 'received') log(d, 'user-check', `${P.name} استلم المريض ${p.name} (${r.no})`, 'refs');
    if (to === 'done') {
      if (r.kind === 'lab' || r.kind === 'rad') r.items.forEach(t => { const T = HD.test(t); if (!T) return; const o = { id: uid('O'), no: 'EX' + (7000 + d.orders.length), mrn: r.mrn, test: t, kind: T.kind, doctor: r.doctor, at: r.at, status: 'ready', ready: Date.now(), ext: P.name }; o.result = txt ? { text: txt, flag: 'ok' } : d.seeded === 'live' ? { text: 'النتيجة عند ' + P.name + ' — شوف التقرير الورقي', flag: 'ok' } : result(o); d.orders.push(o); });
      r.result = txt ? txt : r.kind === 'pharm' ? 'الدواء انصرف للمريض' : r.kind === 'hosp' ? 'المريض استُقبل وتم تنويمه' : r.kind === 'doc' || r.kind === 'physio' ? 'تم الكشف — التقرير مرفق' : 'النتائج رجعت للملف';
      log(d, 'circle-check', `رجع من ${P.name}: ${r.result} — ${p.name}`, 'refs');
      wa(d, { to: HD.doc(r.doctor).id, name: HD.doc(r.doctor).full, kind: 'doctor', text: `نتيجة الإحالة ${r.no} لـ ${p.name} وصلت من ${P.name} ✅ — موجودة في الملف الموحد.` });
    }
  }

  /* ===== التسهيلات: ذوي الإعاقة وكبار السن والمرافقين ===== */
  const ASSIST = { wheel: ['كرسي متحرك عند الباب', 'accessibility', 't-blue'], escort: ['موظف يرافقك داخل المستشفى', 'footprints', 't-accent'], elder: ['أولوية كبار السن', 'person-standing', 't-amber'], sign: ['مترجم لغة إشارة (فيديو)', 'hand', 't-violet'], park: ['موقف ذوي الإعاقة', 'square-parking', 't-green'], bed: ['نقل بسرير متحرك', 'bed', 't-pink'] };
  function assist(d, o) {
    const a = { id: uid('AS'), no: nextNo(d.assist, 'AS-', 200), kind: o.kind, mrn: o.mrn || null, name: o.name || (o.mrn ? patName(d, o.mrn) : 'زائر'), where: o.where || 'المدخل الرئيسي', to: o.to || '', notes: o.notes || '', source: o.source || 'app', at: Date.now(), status: 'new' };
    d.assist.push(a); log(d, ASSIST[a.kind][1], `طلب تسهيلات: ${ASSIST[a.kind][0]} — ${a.name} (${a.where})`, 'assist'); return a;
  }
  function companion(d, o) {
    const c = { id: uid('CP'), no: nextNo(d.comp, 'CP-', 100), code: String(Math.floor(100000 + Math.random() * 899999)), name: o.name, phone: o.phone || '', rel: o.rel || 'مرافق', mrn: o.mrn, bed: o.bed || '', night: !!o.night, at: Date.now(), until: Date.now() + (o.days || 3) * 864e5 };
    d.comp.push(c); const p = person(d, o.mrn);
    wa(d, { to: c.phone, name: c.name, kind: 'booking', text: `تصريح مرافق ✅\nالمريض: ${p.name}${c.bed ? ' — ' + HD.bedLabel(c.bed) : ''}\nصالح لحد ${dateLabel(c.until)}${c.night ? ' • مبيت بالليل' : ''}\nوري الكود للأمن عند الدخول.`, qr: 'HSP-COMP:' + c.no + ':' + c.code });
    log(d, 'id-card', `تصريح مرافق ${c.no}: ${c.name} (${c.rel}) — ${p.name}`, 'assist'); return c;
  }

  /* ===== صرف الأدوية المزمنة: المريض يطلب قبل ما يخلص الدواء، والمنظومة توفّره وتوصّله ===== */
  function refill(d, o) {
    const p = person(d, o.mrn), r = { id: uid('RQ'), no: nextNo(d.refills, 'RQ-', 450), mrn: o.mrn, drug: o.drug, qty: o.qty || 1, via: o.via || 'whatsapp', deliver: o.deliver !== false, area: o.area || p.area || 'الفويهات', at: Date.now(), status: o.status || 'new', note: o.note || '' };
    d.refills.push(r); log(d, 'repeat', `طلب صرف دواء مزمن ${r.no}: ${r.drug} — ${p.name} (${({ whatsapp: 'الواتساب', app: 'التطبيق', call: 'الهاتف' })[r.via] || r.via})`, 'pharmacy');
    return r;
  }
  function refillAdvance(d, id, to, extra) {
    const r = d.refills.find(x => x.id === id), p = person(d, r.mrn); r.status = to; r[to + 'At'] = Date.now(); Object.assign(r, extra || {});
    const T = { approved: `تم تجديد وصفة ${r.drug} ✅ الصيدلية تجهزها توا.`, ready: `${r.drug} جاهز ✅ ${r.deliver ? 'المندوب طالع ليك توا 🛵' : 'تقدر تستلمه من الصيدلية'}`, delivered: `وصلك ${r.drug} ✅ الجرعة الجاية في وقتها. لو عندك سؤال على الدواء رد هنا.` }[to];
    if (T) wa(d, { to: p.phone, name: p.name, kind: 'med', text: T });
    if (to === 'approved') { const rx = prescribe(d, r.mrn, o_doc(r), [{ drug: r.drug, dose: 'نفس الجرعة السابقة', days: 30, qty: r.qty }]); rx.delivery = r.deliver; r.rx = rx.id; }
    log(d, to === 'short' ? 'package-x' : 'pill', `${r.no} ${r.drug} — ${p.name}: ${({ approved: 'الوصفة اتجددت', short: 'ناقص — طلب توفير', ready: 'جاهز', delivered: 'وصل المريض' })[to] || to}`, 'pharmacy');
  }
  const o_doc = r => ({ 'إنسولين جلارجين': 'D01', 'ميتفورمين 500': 'D01', 'أملوديبين 5': 'D01', 'أتورفاستاتين 20': 'D03', 'سالبوتامول بخاخ': 'D04' })[r.drug] || 'D01';

  /* ===== التطعيمات: جدول التطعيم الوطني، داخل المستشفى وخارجه ===== */
  const VAX = [
    ['bcg', 'السل BCG', 0], ['hepb0', 'الكبد ب — جرعة الولادة', 0], ['penta1', 'الخماسي — 1', 60], ['opv1', 'شلل الأطفال — 1', 60], ['pcv1', 'المكورات الرئوية — 1', 60], ['rota1', 'الروتا — 1', 60],
    ['penta2', 'الخماسي — 2', 120], ['opv2', 'شلل الأطفال — 2', 120], ['pcv2', 'المكورات الرئوية — 2', 120], ['penta3', 'الخماسي — 3', 180], ['opv3', 'شلل الأطفال — 3', 180],
    ['mmr1', 'الحصبة والنكاف MMR — 1', 365], ['mmr2', 'MMR — 2', 540], ['dtp4', 'الثلاثي — منشطة', 540], ['dtp5', 'الثلاثي — منشطة المدرسة', 2190],
  ].map(([id, name, day]) => ({ id, name, day }));
  function vaccinate(d, o) {
    const p = person(d, o.mrn), V = VAX.find(v => v.id === o.vac) || { name: o.vac }, x = { id: uid('VX'), mrn: o.mrn, vac: o.vac, name: V.name, at: o.at || Date.now(), by: o.by || 'ممرضة التطعيم', lot: o.lot || 'LOT-' + (24000 + Math.floor(Math.random() * 900)), site: o.site || 'الفخذ الأيسر', where: o.where || 'in' };
    d.vax.push(x);
    if (!o.quiet) { log(d, 'syringe', `تطعيم: ${V.name} — ${p.name} (${({ in: 'عيادة التطعيم', home: 'في البيت', school: 'حملة مدرسية', travel: 'تطعيم سفر' })[x.where]})`, 'vax'); wa(d, { to: p.phone || o.phone, name: p.name, kind: 'vax', text: `💉 تم تطعيم ${p.name}: ${V.name}\nالتاريخ: ${dateLabel(x.at)} • الدفعة ${x.lot}\nممكن حرارة خفيفة يوم أو يومين — باراسيتامول حسب الوزن.\nشهادة التطعيم الرقمية مرفقة، ونذكروك بالجرعة الجاية.`, qr: 'HSP-VAX:' + x.id }); }
    return x;
  }

  /* ===== التثقيف قبل الخروج وورش العمل ===== */
  const EDU = [
    ['feed', 'الرضاعة الطبيعية', 'baby', true], ['bath', 'حمام المولود والحبل السري', 'droplets', true], ['sleep', 'النوم الآمن', 'moon', true], ['danger', 'علامات الخطر عند المولود', 'triangle-alert', true],
    ['mom', 'أكل الأم وراحتها بعد الولادة', 'salad', true], ['dad', 'دور الأب في الأسابيع الأولى', 'users', false], ['mood', 'المزاج والاكتئاب بعد الولادة', 'heart', false], ['vax', 'مواعيد التطعيم والمتابعة', 'syringe', true],
  ].map(([id, name, ic, must]) => ({ id, name, ic, must }));
  function eduMark(d, mrn, mod, who, by) { const e = d.edu[mrn] = d.edu[mrn] || { mods: {} }; const m = e.mods[mod] = e.mods[mod] || {}; m[who] = Date.now(); m.by = by || 'ممرضة التثقيف'; log(d, 'graduation-cap', `تثقيف قبل الخروج: ${patName(d, mrn)} — ${(EDU.find(x => x.id === mod) || {}).name} (${who === 'dad' ? 'الأب' : 'الأم'})`, 'edu'); }
  const eduReady = (d, mrn) => EDU.filter(m => m.must).every(m => ((d.edu[mrn] || { mods: {} }).mods[m.id] || {}).mom);

  /* ===== سجل إعطاء الأدوية: كل جرعة بالاسم والوقت ===== */
  function giveDose(d, o) {
    const x = { id: uid('MA'), mrn: o.mrn, bed: o.bed, drug: o.drug, dose: o.dose, slot: o.slot, by: o.by, at: o.at || Date.now(), status: o.status || 'given', reason: o.reason || '', scan: o.scan !== false };
    d.mar.push(x);
    if (!o.quiet) log(d, x.status === 'given' ? 'syringe' : 'circle-pause', `${x.status === 'given' ? 'إعطاء دواء' : 'جرعة مؤجلة'}: ${x.drug} ${x.dose} — ${patName(d, x.mrn)} (${HD.bedLabel(x.bed)}) بيد ${x.by}${x.reason ? ' — ' + x.reason : ''}`, 'nurse');
    return x;
  }

  /* ===== العلاج الطبيعي: جلسات وتذكير قبل وبعد ===== */
  /* مؤشرات الجودة محسوبة من شغل المستشفى (من وقت a لوقت b). null = ما فيش بيانات كافية */
  function qErWait(d, a, b) { const L = d.er.filter(e => e.takenAt >= a && e.takenAt < b); return L.length ? Math.round(L.reduce((s, e) => s + Math.max(0, e.takenAt - (e.arrivedAt || e.at)), 0) / L.length / 6e4) : null; }
  function qLab(d, a, b) { const L = d.orders.filter(o => o.kind === 'lab' && o.ready >= a && o.ready < b); return L.length ? Math.round(L.reduce((s, o) => s + (o.ready - o.at), 0) / L.length / 6e4) : null; }
  function qHand(d, a, b, dept) { const L = d.hhaud.filter(x => x.at >= a && x.at < b && (!dept || x.dept === dept)), n = L.reduce((s, x) => s + x.opp, 0); return n ? Math.round(L.reduce((s, x) => s + x.ok, 0) / n * 100) : null; }
  function bedDays(d, a, b) { return d.adm.reduce((s, x) => s + Math.max(0, Math.min(x.out || Date.now(), b) - Math.max(x.at, a)), 0) / 864e5; }
  function qHai(d, a, b) { const days = bedDays(d, a, b); return days >= 30 ? +(d.hai.filter(h => h.at >= a && h.at < b).length / days * 1000).toFixed(1) : null; } // أقل من 30 يوم تنويم: الرقم يكون مضلل
  function qReadm(d, a, b) { const L = d.adm.filter(x => x.status === 'discharged' && x.out >= a && x.out < b && !/وفا/.test(x.outcome || '')); return L.length ? +(L.filter(x => d.adm.some(y => y.id !== x.id && y.mrn === x.mrn && y.at >= x.out && y.at - x.out < 30 * 864e5)).length / L.length * 100).toFixed(1) : null; }
  // آخر 6 شهور — الشهور اللي فيها بيانات بس
  function qMonths(fn) { const n = new Date(), out = []; for (let i = 5; i >= 0; i--) { const a = new Date(n.getFullYear(), n.getMonth() - i, 1), v = fn(a.getTime(), new Date(n.getFullYear(), n.getMonth() - i + 1, 1).getTime()); if (v != null) out.push([a.toLocaleDateString('ar-LY-u-nu-latn', { month: 'long' }), v]); } return out; }
  const last30 = () => [Date.now() - 30 * 864e5, Date.now() + 1e3];
  // الثلاجات: [الرمز، الاسم، أقل حرارة، أعلى حرارة] — القراءة يسجلها الموظف
  const FRIDGES = [['vax', 'ثلاجة التطعيمات', 2, 8], ['blood', 'ثلاجة بنك الدم', 2, 6], ['pharm', 'ثلاجة الصيدلية', 2, 8], ['plasma', 'فريزر البلازما', -40, -25], ['store', 'غرفة تخزين الأدوية', 15, 25]];
  function fridgeLast(d, id) { return d.fridge.filter(x => x.f === id).sort((a, b) => b.at - a.at)[0] || null; }
  function fridgeBad(d) { return FRIDGES.filter(([id, , lo, hi]) => { const r = fridgeLast(d, id); return r && (r.t < lo || r.t > hi); }); }

  function ptSession(d, o) {
    const p = person(d, o.mrn), x = { id: uid('PT'), no: nextNo(d.pt, 'PT-', 300), mrn: o.mrn, plan: o.plan, where: o.where || 'clinic', ther: o.ther || (d.seeded === 'live' ? 'قسم العلاج الطبيعي' : 'أخصائي مراد'), at: o.at, n: o.n || 1, of: o.of || 10, status: o.status || 'sched', painB: o.painB, painA: o.painA, rom: o.rom };
    d.pt.push(x); return x;
  }

  /* ===== القيود اليومية: كل عملية مالية تولّد قيد مدين ودائن ===== */
  function jentry(d, o) { const j = { id: uid('JE'), no: nextNo(d.je, 'JE-', 5200), at: o.at || Date.now(), desc: o.desc, dr: o.dr, cr: o.cr, amt: Math.round(o.amt), by: o.by || 'المنظومة — أوتوماتيك', src: o.src || '' }; if (o.insurer) j.insurer = o.insurer; d.je.push(j); return j; }

  /* ===== البصمة: دخول وخروج الموظفين بمسح بطاقة QR ===== */
  const SHIFT_START = 8;   // الدوام يبدا 8:00، والتأخير يتحسب بعد 10 دقايق سماح
  function punch(d, id, via) {
    const S = HD.staff(id); if (!S) return null; const now = Date.now(), k = todayKey();
    let r = d.att[id]; if (!r || r.day !== k || r.status === 'absent') r = d.att[id] = { day: k };
    if (r.status === 'leave') return r;
    if (!r.in) { const st = new Date(); st.setHours(SHIFT_START, 10, 0, 0); r.in = now; r.late = Math.max(0, Math.round((now - st) / 60000)); r.status = r.late ? 'late' : 'in'; r.via = via || 'QR'; log(d, 'scan-line', `بصمة دخول: ${S.name} (${S.dept})${r.late ? ' — متأخر ' + r.late + ' د' : ''}`, 'hr'); }
    else if (!r.out) { r.out = now; r.status = 'out'; log(d, 'log-out', `بصمة خروج: ${S.name}`, 'hr'); }
    return r;
  }

  /* ===== الإنذارات: كود أزرق، كود أحمر، إخلاء، إصابات جماعية ===== */
  const CODES = {
    blue: { title: 'كود أزرق — توقف قلب', bg: 'linear-gradient(90deg,#1b3478,#1d4ed8)' }, red: { title: 'كود أحمر — حريق', bg: 'linear-gradient(90deg,#8f1717,#b91c1c)' },
    orange: { title: 'كود برتقالي — إصابات جماعية', bg: 'linear-gradient(90deg,#86310c,#c2410c)' }, pink: { title: 'كود وردي — طفل مفقود', bg: 'linear-gradient(90deg,#831843,#be185d)' },
    evac: { title: 'إخلاء المبنى', bg: 'linear-gradient(90deg,#7f1d1d,#991b1b)' },
  };
  function raise(d, level, text, where) { d.alert = { id: uid('AL'), level, title: CODES[level].title, text, where: where || '', at: Date.now(), acks: {} }; log(d, 'siren', `${CODES[level].title}: ${text}`, 'alert'); }
  const appName = () => document.title.split('—')[0].trim();
  function renderAlert(d) {
    if (!document.body) return;
    let el = document.getElementById('hs-alert');
    const a = d.alert, guest = document.documentElement.dataset.audience === 'guest';
    const solved = !a || a.ended || (a.level !== 'evac' && Date.now() - a.at > 20 * 60000);
    if (solved || (guest && a.level !== 'evac')) { if (el) el.remove(); return; }
    const acked = !guest && a.acks && a.acks[appName()];
    if (acked) { if (el && !el.dataset.bye) { el.dataset.bye = 1; const b = el.querySelector('button'); if (b) b.outerHTML = '<span class="abok">✓ استلمت</span>'; setTimeout(() => { el.style.transition = 'opacity .4s'; el.style.opacity = 0; setTimeout(() => el.remove(), 400); }, 1100); } return; }
    if (!el) {
      el = document.createElement('div'); el.id = 'hs-alert';
      el.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:99999;width:min(880px,calc(100% - 24px));display:flex;align-items:center;gap:14px;padding:12px 14px 12px 18px;border-radius:16px;font:500 14px/1.5 "IBM Plex Sans Arabic",system-ui,sans-serif;direction:rtl;color:#fff;box-shadow:0 18px 50px rgba(0,0,0,.45),inset 0 0 0 1px rgba(255,255,255,.12)';
      const st = document.createElement('style');
      st.textContent = '@keyframes abring{0%{box-shadow:0 0 0 0 rgba(255,255,255,.45)}80%,100%{box-shadow:0 0 0 12px rgba(255,255,255,0)}}#hs-alert .abi{width:40px;height:40px;border-radius:12px;background:rgba(255,255,255,.16);display:grid;place-items:center;flex-shrink:0;animation:abring 1.6s infinite}#hs-alert b{display:block;font-weight:600;font-size:15px}#hs-alert .abs{opacity:.85;font-size:13px}#hs-alert button{margin-inline-start:auto;background:rgba(255,255,255,.95);color:#111;border:0;border-radius:10px;height:36px;padding:0 16px;font:600 13.5px "IBM Plex Sans Arabic",sans-serif;cursor:pointer;white-space:nowrap}#hs-alert .abok{margin-inline-start:auto;opacity:.85;font-size:13px;white-space:nowrap}';
      document.head.appendChild(st); document.body.appendChild(el);
      el.addEventListener('click', e => { if (e.target.closest('button')) update(x => { if (x.alert) { x.alert.acks = x.alert.acks || {}; x.alert.acks[appName()] = Date.now(); } }); });
    }
    el.style.background = (CODES[a.level] || CODES.blue).bg;
    const ico = '<span class="abi"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18v-6a5 5 0 1 1 10 0v6"/><path d="M5 21a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-1a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2z"/><path d="M21 12h1"/><path d="M18.5 4.5 18 5"/><path d="M2 12h1"/><path d="M12 2v1"/><path d="m4.93 4.93.71.71"/></svg></span>';
    el.innerHTML = guest ? `${ico}<div><b>تعليمات السلامة: الرجاء التوجه لأقرب مخرج طوارئ بهدوء واتباع تعليمات الموظفين</b></div>`
      : `${ico}<div><b>${a.title}${a.where ? ' — ' + a.where : ''}</b><div class="abs">${a.text} • ${fmt(a.at)}</div></div><button>استلمت</button>`;
  }

  const AB_fmtSoon = t => fmt(t + 20 * 60000);
  /* ===== أول تشغيل في اليوم: بيانات حية باش الشاشات ما تكونش فاضية ===== */
  function seed() {
    const d0 = read(); if (d0.seeded === todayKey() + ':12' || d0.seeded === 'live') return; // :12 = بيانات العرض فيها مسار الـ QR (زيارات مربوطة بفواتيرها)
    if (SERVER && !(window.ME && (ME.admin || (ME.pages || []).includes('*')))) return; // البيانات التجريبية يجهّزها مدير المنظومة بس // 'live' = التشغيل الفعلي: ما فيش بيانات تجريبية
    const d = norm({}); d.seeded = todayKey() + ':12';
    Object.keys(d0).filter(k => k.startsWith('ls:')).forEach(k => { d[k] = d0[k]; });
    let r = 7; const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280, pick = a => a[Math.floor(rnd() * a.length)];
    const now = Date.now(), M = 60000, base = new Date(); base.setHours(9, 0, 0, 0);
    HD.UNITS.forEach(u => { d.units[u.id] = { status: 'free', x: u.x, y: u.y, mission: null }; });
    d.guests = {};
    // حجوزات اليوم في العيادات
    const plan = [['D01', '100312', 'done'], ['D01', '100544', 'done'], ['D01', '100480', 'in'], ['D01', '100593', 'waiting'], ['D01', '100451', 'waiting'], ['D01', '100585', 'booked'],
      ['D03', '100318', 'done'], ['D03', '100415', 'in'], ['D03', '100566', 'waiting'], ['D03', '100604', 'booked'],
      ['D04', '100492', 'done'], ['D04', '100571', 'in'], ['D04', '100612', 'waiting'], ['D04', '100247', 'booked'],
      ['D05', '100559', 'in'], ['D05', '100467', 'waiting'], ['D05', '100402', 'booked'], ['D05', '100433', 'booked'],
      ['D08', '100517', 'done'], ['D08', '100538', 'waiting'], ['D10', '100529', 'in'], ['D10', '100503', 'waiting'], ['D06', '100544', 'booked'], ['D11', '100585', 'booked']];
    const slotOf = {};
    plan.forEach(([doc, mrn, st], i) => {
      const k = (slotOf[doc] = (slotOf[doc] || 0) + 1), t = base.getTime() + (k - 1) * 20 * M + (HD.doc(doc).hours[0] - 9) * 60 * M;
      const b = book(d, { mrn, doctor: doc, at: t, slot: fmt(t), source: pick(['app', 'app', 'whatsapp', 'reception', 'kiosk']), paid: rnd() < .3 });
      if (st !== 'booked') { checkin(d, b.id, 'الاستقبال'); b.arrived = now - (60 - i) * M; }
      if (st === 'in') { b.status = 'in'; b.called = now - (12 - i % 10) * M; const D = HD.doc(doc); d.announce.push({ id: uid('Q'), no: b.ticket, room: D.room, doctor: D.name, dept: HD.dept(D.dept).name, at: b.called }); }
      if (st === 'done') { b.status = 'done'; b.done = now - (90 - i * 3) * M; }
    });
    d.bookings.push({ id: uid('B'), mrn: HD.ME, doctor: 'D03', dept: 'card', at: now + 3 * 864e5, slot: '11:20', status: 'booked', source: 'app', paid: true, created: now - 2 * 864e5, code: '4821' });
    // آخر زيارة للمريض صاحب التطبيق: نتائج ووصفة جاهزة
    const old = { id: uid('B'), mrn: HD.ME, doctor: 'D01', dept: 'int', at: now - 9 * 864e5, slot: '10:40', status: 'done', source: 'app', paid: true, ticket: 'B-007', dx: 'متابعة سكري — السكر التراكمي مرتفع شوية، تعديل جرعة الميتفورمين' };
    d.bookings.push(old);
    [['hba1c', '7.4%', 'high'], ['fbs', '142 mg/dL', 'high'], ['lipid', 'LDL 118 • HDL 44 • TG 160', 'warn'], ['kft', 'Creatinine 0.9 • Urea 28', 'ok']].forEach(([t, text, flag], i) => d.orders.push({ id: uid('O'), no: 'L' + (5000 + i), mrn: HD.ME, test: t, kind: 'lab', doctor: 'D01', at: now - 9 * 864e5, status: 'ready', ready: now - 9 * 864e5 + 3 * 36e5, result: { text, flag } }));
    d.orders.push({ id: uid('O'), no: 'X4990', mrn: HD.ME, test: 'cxr', kind: 'rad', doctor: 'D01', at: now - 9 * 864e5, status: 'ready', ready: now - 9 * 864e5 + 2 * 36e5, result: { text: 'الرئتين سليمة، لا يوجد ارتشاح، القلب حجمه طبيعي', flag: 'ok' } });
    d.rx.push({ id: uid('R'), no: 'RX-7288', mrn: HD.ME, doctor: 'D01', items: [{ drug: 'ميتفورمين 500', dose: 'حبة مرتين يومياً بعد الأكل', days: 30, qty: 2 }, { drug: 'أتورفاستاتين 20', dose: 'حبة قبل النوم', days: 30, qty: 1 }, { drug: 'فيتامين د 50000', dose: 'كبسولة كل أسبوع', days: 56, qty: 1 }], at: now - 9 * 864e5, status: 'done' });
    // طلبات المختبر والأشعة اليوم
    [['100312', 'cbc', 'ready'], ['100312', 'hba1c', 'ready'], ['100544', 'lipid', 'processing'], ['100318', 'echo', 'ready'], ['100318', 'trop', 'ready'], ['100492', 'cbc', 'collected'], ['100517', 'tsh', 'ordered'], ['100480', 'kft', 'ordered'], ['100415', 'cxr', 'ordered'], ['100538', 'mri', 'processing'], ['100571', 'xbone', 'collected'], ['100559', 'us', 'ready'], ['100566', 'ct', 'ready']]
      .forEach(([mrn, t, st], i) => { const o = order(d, mrn, t, plan.find(p => p[1] === mrn)[0]); o.at = now - (80 - i * 7) * M; o.status = st; if (st === 'ready') { o.result = result(o); o.ready = now - (30 - i * 2) * M; } });
    // وصفات
    prescribe(d, '100312', 'D01', [{ drug: 'ميتفورمين 500', dose: 'مرتين يومياً', days: 30, qty: 2 }, { drug: 'أملوديبين 5', dose: 'مرة يومياً', days: 30, qty: 1 }]).status = 'done';
    prescribe(d, '100544', 'D01', [{ drug: 'أملوديبين 5', dose: 'مرة يومياً', days: 30, qty: 1 }]).status = 'ready';
    prescribe(d, '100492', 'D04', [{ drug: 'شراب كحة أطفال', dose: '5 مل 3 مرات', days: 5, qty: 1 }, { drug: 'باراسيتامول 500', dose: 'نص حبة عند الحرارة', days: 3, qty: 1 }]);
    prescribe(d, '100318', 'D03', [{ drug: 'أتورفاستاتين 20', dose: 'قبل النوم', days: 30, qty: 1 }]);
    // دفع بعض الفواتير
    d.invoices.forEach((v, i) => { if (i % 3 !== 2) { v.status = 'paid'; v.paidVia = pick(['كاش', 'بطاقة مصرفية', 'سداد', 'تأمين']); v.paidAt = now - (40 - i) * M; } });
    // مسار الـ QR في العرض: اللي عند الطبيب أو خلص = دافع في الخزينة؛ اللي ينتظروا: الأول عند كل طبيب دافع والثاني لسه (باش تجرب الدفع بالـ QR)
    const waitN = {};
    d.bookings.filter(b => b.inv && todayKey(b.at) === todayKey()).sort((a, b) => (a.arrived || 0) - (b.arrived || 0)).forEach(b => {
      const v = d.invoices.find(i => i.id === b.inv); if (!v) return;
      let payIt = b.status === 'in' || b.status === 'done';
      if (b.status === 'waiting') { waitN[b.doctor] = (waitN[b.doctor] || 0) + 1; payIt = waitN[b.doctor] % 2 === 1; }
      if (payIt) { if (v.status !== 'paid') { v.status = 'paid'; v.paidVia = pick(['كاش', 'بطاقة مصرفية', 'سداد']); v.paidAt = Math.min(now, (b.arrived || now) + 3 * M); } b.paid = true; b.paidAt = v.paidAt; }
      else { v.status = 'open'; delete v.paidVia; delete v.paidAt; b.paid = false; }
    });
    // الطوارئ
    const G = (name, age, sex) => { const mrn = 'G' + Math.floor(100 + rnd() * 900); d.guests[mrn] = { mrn, name, age, sex, insurer: 'cash', allergies: [], chronic: [], guest: true }; return mrn; };
    [['ناصر عيسى', 58, 'ذكر', 2, 'ألم صدر من ساعة، تعرق', 'treating', 'ER-1', 'D13', { hr: 104, bp: '160/100', spo2: 95, rr: 20, gcs: 15, temp: 36.9 }],
      ['حنان عبدالله', 34, 'أنثى', 3, 'ألم بطن جهة اليمين وترجيع', 'treating', 'ER-4', 'D14', { hr: 96, bp: '120/80', spo2: 98, rr: 18, gcs: 15, temp: 38.2 }],
      ['مهند طارق', 7, 'ذكر', 3, 'حرارة عالية وكحة من يومين', 'waiting', null, null, { hr: 120, bp: '100/65', spo2: 96, rr: 26, gcs: 15, temp: 39.1 }],
      ['جمال فرحات', 25, 'ذكر', 4, 'جرح في اليد — حادث شغل', 'waiting', null, null, { hr: 88, bp: '125/80', spo2: 99, rr: 16, gcs: 15, temp: 36.8 }],
      ['خديجة سليمان', 71, 'أنثى', 2, 'ضيق تنفس شديد', 'treating', 'ER-2', 'D13', { hr: 118, bp: '145/90', spo2: 88, rr: 28, gcs: 15, temp: 37.6 }],
      ['أنور مصطفى', 45, 'ذكر', 5, 'وصفة متكررة — ضغط', 'waiting', null, null, { hr: 78, bp: '138/88', spo2: 99, rr: 15, gcs: 15, temp: 36.7 }],
      ['منيرة حسين', 52, 'أنثى', 3, 'دوخة وصداع شديد', 'obs', 'ER-6', 'D14', { hr: 84, bp: '175/105', spo2: 97, rr: 17, gcs: 15, temp: 36.8 }]]
      .forEach(([name, age, sex, tri, c, st, bed, doc, v], i) => d.er.push({ id: uid('ER'), mrn: G(name, age, sex), name, age, sex, triage: tri, complaint: c, vitals: v, at: now - (95 - i * 12) * M, status: st, bed, doctor: doc, src: i === 4 ? 'ambulance' : 'walkin' }));
    // الأسرّة: حوالي 74% مشغولة
    const names = ['حامد سعيد', 'نعيمة فرج', 'عبدالله زايد', 'كريمة سالم', 'رمضان علي', 'سميرة خالد', 'فتحي إدريس', 'مبروكة حمد', 'شعبان سالم', 'نادية عمر', 'محمد الهادي', 'سهام أحمد', 'جبريل موسى', 'ابتسام علي', 'عياد مفتاح', 'هدى ناجي'];
    const dx = { icu: ['بعد جراحة قلب مفتوح', 'التهاب رئوي حاد', 'جلطة دماغية'], ccu: ['جلطة قلبية', 'اضطراب نظم القلب'], med: ['ارتفاع سكر', 'التهاب كلى', 'جفاف', 'التهاب رئوي'], surg: ['استئصال مرارة بالمنظار', 'زائدة دودية', 'فتق', 'كسر حوض'], obg: ['ولادة طبيعية', 'ولادة قيصرية', 'متابعة حمل'], ped: ['التهاب قصبات', 'جفاف', 'حمى'], nicu: ['خديج 34 أسبوع', 'صفراء مواليد'], vip: ['متابعة بعد عملية', 'فحوصات شاملة'] };
    const docOf = { icu: 'D03', ccu: 'D03', med: 'D01', surg: 'D11', obg: 'D05', ped: 'D04', nicu: 'D04', vip: 'D01' };
    HD.WARDS.forEach(w => { for (let i = 1; i <= w.beds; i++) { const x = rnd(); if (x < .74) { const mrn = G(pick(names), Math.round(w.id === 'ped' ? 2 + rnd() * 10 : w.id === 'nicu' ? 0 : 25 + rnd() * 55), rnd() < .5 ? 'ذكر' : 'أنثى'); d.beds[`${w.id}-${i}`] = { mrn, since: now - Math.round(1 + rnd() * 6) * 864e5, dx: pick(dx[w.id]), doctor: docOf[w.id], status: 'occ', diet: pick(['عادي', 'سكري', 'قليل الملح', 'سوائل']) }; } else if (x < .8) d.beds[`${w.id}-${i}`] = { status: 'clean', since: now - Math.round(5 + rnd() * 55) * M }; else if (x < .84) d.beds[`${w.id}-${i}`] = { status: 'res' }; } });
    d.beds['vip-2'] = { mrn: '100593', since: now - 2 * 864e5, dx: 'متابعة سكري وقلب', doctor: 'D01', status: 'occ', diet: 'سكري' };
    // سجل التنويم: المنومين توا + اللي خرجوا الأيام اللي فاتت (يبانوا في الأرشيف)
    (HD.PATIENTS || []).slice(0, 12).forEach((P, i) => { const W = HD.WARDS[i % HD.WARDS.length], at = now - (6 + i * 4) * 864e5, days = 2 + (i % 5), a = admOpen(d, P.mrn, W.id + '-' + (1 + i % W.beds), { at, dx: pick(dx[W.id] || ['متابعة']), doctor: docOf[W.id], from: i % 3 ? 'العيادات' : 'الطوارئ' }); Object.assign(a, { status: 'discharged', out: at + days * 864e5, days, outcome: i % 7 === 3 ? 'تحويل لمستشفى آخر' : 'خروج بتحسن', dxOut: a.dx, outBy: 'محطة التمريض' }); });
    Object.entries(d.beds).forEach(([bed, x]) => { if (x && x.mrn) x.adm = admOpen(d, x.mrn, bed, { at: x.since, dx: x.dx, doctor: x.doctor, from: 'الاستقبال' }).id; });
    // طلبات الموافقة المسبقة للتأمين (عرض)
    [['100544', 'رنين مغناطيسي — العمود الفقري', 650, 'wataniya', 'D06', 50, 'pending'], ['100318', 'قسطرة قلبية تشخيصية', 4800, 'oil', 'D03', 95, 'pending'], ['100585', 'استئصال مرارة بالمنظار', 6500, 'sahara', 'D11', 180, 'approved'], ['100433', 'أشعة مقطعية للبطن', 450, 'bank', 'D01', 20, 'pending'], ['100402', 'سونار حمل رباعي الأبعاد', 250, 'mutahida', 'D05', 300, 'rejected']].forEach(([mrn, svc, amt, ins, doc, ago, st], i) => d.preauth.push(Object.assign({ id: uid('PA'), no: 'PA-' + (301 + i), mrn, svc, amt, ins, doc, at: now - ago * M, st, status: st }, st === 'pending' ? {} : { done: now - ago * M + 35 * M, by: 'موظف التأمين' }, st === 'rejected' ? { why: 'الخدمة غير مشمولة في الوثيقة' } : {})));
    [['med-3', 'call', 4], ['surg-5', 'pain', 2]].forEach(([b, t, m]) => { if (d.beds[b] && d.beds[b].mrn) { const c = nurseCall(d, b, t); c.at = now - m * M; } });
    // مهمة إسعاف شغالة (باش الخريطة فيها حركة من أول ما تفتح)
    const s = sos(d, { name: 'عبدالسلام رجب', phone: '0913345521', kind: 'ambulance', reason: 'كبير في السن طاح في الحوش ومش قادر يوقف', area: 'الليثي', source: 'call' }); s.at = now - 40e3;
    dispatch(d, s.id, 'A3', false); advance(d, s.id, 'enroute'); s.leg.t0 = now - 12e3;
    // طلبات أكل من تابلت الغرف
    const mb = Object.keys(d.beds).find(b => d.beds[b].status === 'occ' && b.startsWith('med'));
    d.meals.push({ id: uid('M'), bed: 'vip-2', items: ['شوربة خضار', 'زبادي قليل الدسم'], at: now - 7 * M, status: 'prep' });
    if (mb) d.meals.push({ id: uid('M'), bed: mb, items: ['كسكسي باللحم', 'عصير'], at: now - 2 * M, status: 'new' });
    // بنك الدم
    const er5 = d.er.find(e => e.name === 'خديجة سليمان');
    bloodReq(d, { mrn: er5.mrn, name: er5.name, group: 'A+', units: 2, from: 'الطوارئ', urgent: true }).at = now - 9 * M;
    const br2 = bloodReq(d, { mrn: '100318', units: 2, from: 'غرف العمليات', comp: 'RBC' }); br2.at = now - 50 * M; br2.status = 'crossmatch';
    const br3 = bloodReq(d, { mrn: '100593', units: 1, from: 'الأجنحة الخاصة', comp: 'Plasma' }); br3.at = now - 140 * M; br3.status = 'issued'; br3.issued = now - 100 * M;
    // الاستشارات عن بعد
    [['100433', 'D09', 'حبوب في الوجه من شهر', 'waiting', 4], ['100538', 'D12', 'متابعة صداع نصفي — نتيجة الرنين', 'waiting', 1], ['100604', 'D01', 'ارتفاع ضغط بسيط', 'done', 70]].forEach(([mrn, doc, c, st, m]) => {
      const t = tele(d, { mrn, doctor: doc, complaint: c }); t.at = now - m * M; t.status = st;
      if (st === 'done') { t.done = now - (m - 15) * M; t.dx = 'ارتفاع ضغط درجة أولى'; prescribe(d, mrn, doc, [{ drug: 'أملوديبين 5', dose: 'حبة الصبح', days: 30, qty: 1 }]).status = 'ready'; }
    });
    // الرعاية المنزلية
    const hc1 = homeReq(d, { mrn: '100566', kind: 'nurse', area: 'السلماني', notes: 'غيار جرح وقياس سكر' }); hc1.at = now - 30 * M; homeAdvance(d, hc1.id, 'enroute', 'H2'); hc1.leg.t0 = now - 15e3;
    const hc2 = homeReq(d, { mrn: '100312', kind: 'lab', area: 'الحدائق', tests: ['hba1c', 'kft'] }); hc2.at = now - 150 * M; hc2.status = 'done'; hc2.team = 'H3'; hc2.done = now - 110 * M;
    const hc3 = homeReq(d, { mrn: '100415', kind: 'elder', area: 'الكيش', when: 'بكرة 10:00' }); hc3.at = now - 20 * 60e3; hc3.status = 'sched';
    // الأجهزة: بلاغات عطل
    const f1 = fault(d, { device: 'PMP-14', text: 'المضخة تعطي إنذار انسداد بدون سبب', by: 'ممرضة الجراحة', prio: 2 }); f1.at = now - 70 * M; f1.status = 'working'; f1.tech = 'م. عادل';
    fault(d, { device: 'MON-11', text: 'شاشة المونيتور ترمش', by: 'العناية المركزة', prio: 1 }).at = now - 12 * M;
    // الشكاوي والتقييمات
    [['100503', 'حسن جمعة', 'app', 2, 'الانتظار في عيادة الباطنة طوّل أكثر من ساعة رغم إن عندي حجز', 'الانتظار', 'العيادات', 'new', 95],
      [null, 'مرافق مريض — سرير جراحة 5', 'room', 3, 'المكيف في الغرفة صوته عالي والليل ما رقدناش', 'النظافة والمرافق', 'الصيانة', 'assigned', 200],
      ['100544', 'عادل بشير', 'whatsapp', 1, 'الفاتورة فيها تحليل ما درتاش', 'الفواتير', 'الخزينة', 'new', 35],
      ['100492', 'ريم أسامة (ولي الأمر)', 'app', 5, 'د. سارة ممتازة مع الأطفال، شكراً', 'شكر', 'العيادات', 'closed', 300],
      ['100318', 'محمود الطاهر', 'app', 5, 'خدمة الإسعاف كانت سريعة جداً', 'شكر', 'الإسعاف', 'closed', 500],
      [null, 'زائر', 'kiosk', 2, 'ما فيش مواقف كافية قدام المستشفى', 'المواقف', 'الإدارة', 'resolved', 1500],
      ['100467', 'نجلاء عادل', 'app', 4, 'التطبيق سهل والحجز سريع', 'شكر', 'خدمة المرضى', 'closed', 900]]
      .forEach(([mrn, name, src, stars, text, cat, dept, st, m]) => { const f = feedback(d, { mrn, name, source: src, stars, text, cat, dept }); f.at = now - m * M; f.status = st; if (st === 'resolved') { f.resolvedAt = f.at + 5 * 36e5; f.reply = 'تم التنسيق مع البلدية لتخصيص مواقف إضافية للمراجعين'; } if (st === 'assigned') f.owner = 'م. عادل'; });
    // حوادث الجودة
    [['سقوط مريض', 'الباطنة — سرير 7', 'مريض كبير في السن طاح وهو ماشي للحمام، بدون إصابات', 2, 'closed', 3 * 864e5], ['خطأ دوائي (تم تداركه)', 'الصيدلية', 'جرعة مكتوبة غلط واكتشفها الصيدلي قبل الصرف', 1, 'review', 864e5], ['إبرة وخز', 'الطوارئ', 'ممرضة انجرحت بإبرة مستعملة — تم عمل الفحوصات', 2, 'new', 5 * 36e5]]
      .forEach(([kind, where, text, sev, st, t]) => { const i = incident(d, { kind, where, text, sev }); i.at = now - t; i.status = st; });
    // باقات الفحص
    [['100246', 'full', null, 'done'], ['100503', 'basic', null, 'in'], [null, 'corp', 'شركة الخليج العربي للنفط', 'in']].forEach(([mrn, pkg, co, st], i) => {
      const P = HD.PACKAGES.find(p => p.id === pkg), m = mrn || G(['عماد فرج', 'سالم الورفلي'][i % 2], 30 + i * 4, 'ذكر');
      const c = { id: uid('CK'), no: 'PK-' + (800 + i + 1), mrn: m, pkg, company: co, at: now - (120 - i * 30) * M, status: st, orders: [] };
      P.tests.forEach(t => { const o = order(d, m, t, 'D01', false, true); o.at = c.at; if (st === 'done') { o.status = 'ready'; o.result = result(o); o.ready = c.at + 50 * M; } c.orders.push(o.id); });
      charge(d, m, 'باقة ' + P.name, P.price, 'checkup'); d.checkups.push(c);
    });
    // غسيل الكلى: 3 ورديات × 8 أجهزة
    const ckd = ['100415', G('مصطفى عبدالكريم', 61, 'ذكر'), G('فاطمة الزوي', 54, 'أنثى'), G('علي بوخمادة', 68, 'ذكر'), G('سالمة عوض', 47, 'أنثى'), G('رجب الشريف', 72, 'ذكر'), G('حواء المسماري', 59, 'أنثى'), G('ناجي القماطي', 66, 'ذكر'), G('خيرية بن عامر', 50, 'أنثى'), G('محمد العقوري', 39, 'ذكر'), G('زهرة المغربي', 63, 'أنثى'), G('عمران الحاسي', 57, 'ذكر'), G('نعيمة الكزة', 49, 'أنثى'), G('فرج الدرسي', 70, 'ذكر')];
    ckd.forEach((mrn, i) => {
      const shift = i < 4 ? 1 : i < 11 ? 2 : 3, st = shift === 1 ? 'done' : shift === 2 ? (i === 10 ? 'sched' : 'on') : 'sched', slot = i < 4 ? i : i < 11 ? i - 4 : i - 11;
      const s = { id: uid('HD'), mrn, machine: 'HD-0' + (slot + 1), shift, status: st, preW: +(58 + rnd() * 30).toFixed(1), uf: +(1.5 + rnd() * 2).toFixed(1), bp: `${Math.round(130 + rnd() * 30)}/${Math.round(75 + rnd() * 15)}`, access: pick(['فستيولا', 'فستيولا', 'قسطرة']) };
      if (st === 'on') { s.start = now - Math.round((.2 + rnd() * .5) * HD_DUR); s.dur = HD_DUR; }
      if (st === 'done') { s.start = now - 5 * 36e5; s.end = now - 36e5; s.dur = HD_DUR; s.postW = +(s.preW - s.uf).toFixed(1); }
      d.dialysis.push(s);
    });
    // البصمة اليوم: 60 موظف — أغلبهم حاضرين، شوية متأخرين، 3 غياب و2 إجازة
    const day0 = new Date(); day0.setHours(SHIFT_START, 0, 0, 0);
    HD.STAFF.forEach((S, i) => {
      const k = todayKey();
      if ([17, 41].includes(i)) { d.att[S.id] = { day: k, status: 'leave', why: i === 17 ? 'إجازة سنوية' : 'إجازة أمومة' }; return; }
      if ([9, 28, 52].includes(i)) { d.att[S.id] = { day: k, status: 'absent' }; return; }
      const late = [3, 22, 35, 47, 55, 26].includes(i) ? [14, 22, 35, 12, 48, 18][[3, 22, 35, 47, 55, 26].indexOf(i)] : 0;
      const t = day0.getTime() - Math.round(5 + rnd() * 25) * M + (late ? late + 10 : 0) * M;
      d.att[S.id] = { day: k, in: t, late, status: late ? 'late' : 'in', via: rnd() < .7 ? 'QR' : 'بصمة' };
    });
    d.payroll = { month: new Date().getMonth(), status: 'draft', adv: { E022: 300, E031: 200, E047: 500 }, bonus: { E015: 250, E040: 150 } };
    // خدمات البيت: أم ولدت قيصرية من 3 أيام وحاجزة باقة 7 أيام
    d.guests['G9001'] = { mrn: 'G9001', name: 'إسراء العبيدي', age: 29, sex: 'أنثى', phone: '0925517730', insurer: 'wataniya', allergies: [], chronic: ['ولادة قيصرية — 3 أيام'], guest: true };
    const c1 = careBook(d, { mrn: 'G9001', svc: 'postnatal', pro: 'P01', area: 'الحدائق', when: 'اليوم', slot: AB_fmtSoon(now), days: 7, notes: 'ولادة قيصرية، المولود بنت — الرضاعة صعبة شوية' }); c1.at = now - 3 * 864e5; c1.done = 2; c1.visits = [{ at: now - 2 * 864e5, checks: ['ضغط الدم والحرارة', 'كمية النزيف طبيعية', 'جرح القيصرية/الخياطة نظيف'], vitals: 'ضغط 118/76 • حرارة 36.9' }, { at: now - 864e5, checks: ['الرضاعة صحيحة ووضعية المولود', 'الحالة النفسية والنوم'], vitals: 'ضغط 120/78' }];
    careAdvance(d, c1.id, 'enroute'); c1.leg.t0 = now - 8e3;
    const c2 = careBook(d, { mrn: '100566', svc: 'nurse12', pro: 'P04', area: 'السلماني', when: 'الليلة', slot: '20:00', days: 7, notes: 'زهايمر — يحتاج مرافق بالليل' }); c2.at = now - 864e5; c2.done = 1;
    const c3 = careBook(d, { mrn: '100612', svc: 'newborn', pro: 'P02', area: 'الفويهات', when: 'بكرة', slot: '10:00', days: 1 }); c3.at = now - 3 * 36e5;
    // رسائل واتساب قديمة شوية باش المركز ما يكونش فاضي
    wa(d, { to: HD.pat('100245').phone, name: 'سالم محمد', kind: 'reminder', text: 'تذكير: عندك موعد مع د. خالد مفتاح (القلب) بعد 3 أيام الساعة 11:20 — غرفة 201.\nلو تبي تغير الموعد رد بكلمة "تغيير".' }).at = now - 50 * M;
    wa(d, { to: 'D01', name: 'د. أحمد سالم', kind: 'doctor', text: 'صباح الخير د. أحمد 🌤\nجدولك اليوم: 6 مرضى، أول واحد 9:00.\n2 منهم نتائج تحاليلهم جاهزة في الملف.' }).at = now - 4 * 36e5;
    wa(d, { to: HD.pat('100312').phone, name: 'فاطمة عبدالسلام', kind: 'results', text: 'نتائج تحاليلك جاهزة ✅ (صورة دم كاملة، السكر التراكمي).\nتقدري تشوفيها من التطبيق أو الملف مرفق.', attach: 'نتائج-100312.pdf' }).at = now - 30 * M;
    // المتابعة الذكية: كسر في الرجل (المراجعة بعد 5 أيام)، ولادة قيصرية، قسطرة قلب (فيها علامة خطر)، سكري
    const seedFu = (mrn, tpl, ago, replies, dx) => { const f = fuPlan(d, { mrn, tpl, start: now - ago * 864e5, quiet: true, dx }); f.steps.forEach((st, i) => { if (st.kind !== 'appt' && st.at <= now) { st.status = 'sent'; st.sent = st.at; const r = replies[i]; if (r) { st.reply = r; st.replied = st.at + 2 * 36e5; st.ai = analyze(r); f.risk = st.ai.risk; } } }); return f; };
    seedFu('100529', 'fracture', 25, ['الوجع 7 والرجل منفوخة شوية', 'أحسن شوية، الوجع 5', 'الحمد لله الوجع 3 ونرقد كويس', 'تمام بس الجبس يحكّني شوية', 'باهي الحمد لله، الوجع 2'], 'كسر في عظمة الساق اليمنى — جبس');
    seedFu('G9001', 'csection', 3, ['الجرح يوجع شوية، الوجع 4 والرضاعة ماشية'], 'ولادة قيصرية — بنت');
    const fc = seedFu('100318', 'cardiac', 6, ['الحمد لله مكان القسطرة تمام', 'عندي ضيق في النفس وتعب من امبارح'], 'قسطرة قلب — دعامة');
    fc.alert = { at: now - 2 * 36e5, text: 'ضيق تنفس، تعب' };
    seedFu('100312', 'diabetes', 20, ['الصايم 142', 'القراءات بين 130 و 150، ما فيش هبوط'], 'سكري — تعديل جرعة الميتفورمين');
    // الإحالات للشبكة
    const rf1 = refer(d, { mrn: '100245', to: 'L1', items: ['vitd', 'tsh'], doctor: 'D01', note: 'المريض يفضل مختبر قريب من بيته' }); rf1.at = now - 3 * 36e5; rf1.status = 'received';
    const rf2 = refer(d, { mrn: '100538', to: 'R2', items: ['mri'], doctor: 'D12', note: 'رنين مخ — صداع نصفي متكرر' }); rf2.at = now - 26 * 36e5; rf2.status = 'working';
    const rf3 = refer(d, { mrn: '100604', to: 'F1', items: ['أملوديبين 5', 'أتورفاستاتين 20'], doctor: 'D01', note: 'الدواء ناقص في صيدلية المستشفى' }); rf3.at = now - 5 * 36e5; refAdvance(d, rf3.id, 'done');
    const rf4 = refer(d, { mrn: '100529', to: 'T1', items: ['10 جلسات علاج طبيعي بعد فك الجبس'], doctor: 'D06' }); rf4.at = now - 864e5;
    const rf5 = refer(d, { mrn: d.er[1].mrn, to: 'H2', items: ['تحويل حادث — تقييم جراحة عظام'], doctor: 'D14', urgent: true, note: 'ما فيش سرير عظام فاضي' }); rf5.at = now - 40 * M;
    // التسهيلات والمرافقين
    assist(d, { kind: 'wheel', mrn: '100566', where: 'البوابة الرئيسية — سيارة بيضاء', to: 'عيادة القلب 201', notes: 'كبير في السن، زهايمر — معاه بنته', source: 'app' }).at = now - 3 * M;
    assist(d, { kind: 'sign', name: 'كمال الصادق (أصم)', where: 'الاستقبال', to: 'عيادة الباطنة', source: 'kiosk' }).at = now - 9 * M;
    const as3 = assist(d, { kind: 'escort', mrn: '100415', where: 'الطوارئ', to: 'المختبر ثم الأشعة', source: 'reception' }); as3.at = now - 25 * M; as3.status = 'assigned'; as3.staff = 'عبدالرزاق';
    const as4 = assist(d, { kind: 'elder', mrn: '100593', where: 'صالة العيادات', to: 'د. أحمد', source: 'kiosk' }); as4.at = now - 60 * M; as4.status = 'done';
    assist(d, { kind: 'park', name: 'نوري الفيتوري (كرسي متحرك)', where: 'موقف رقم 3', source: 'app' }).at = now - 15 * M;
    [['عائشة سالم', 'بنت', 'vip-2', true], ['فتحي جمعة', 'ابن', Object.keys(d.beds).find(b => b.startsWith('icu') && d.beds[b].status === 'occ'), false], ['نعيمة علي', 'أم', Object.keys(d.beds).find(b => b.startsWith('ped') && d.beds[b].status === 'occ'), true]].forEach(([n, rel, bed, night], i) => { if (!bed) return; const c = companion(d, { name: n, rel, bed, mrn: d.beds[bed].mrn, night, phone: '091' + (5540000 + i * 1311), days: 3 }); c.at = now - (i + 1) * 864e5; });
    // صرف الأدوية المزمنة: إنسولين قرب يخلص (والصيدلية ناقصها)، ووصفات ثانية
    const rq1 = refill(d, { mrn: '100480', drug: 'إنسولين جلارجين', qty: 2, via: 'whatsapp', note: 'باقيلي قلم واحد بس' }); rq1.at = now - 25 * M;
    wa(d, { to: HD.pat('100480').phone, name: HD.pat('100480').name, kind: 'med-in', inbound: true, text: 'السلام عليكم، الإنسولين قرب يخلص عندي باقيلي قلم واحد، نبي نطلبه' }).at = now - 26 * M;
    const rq2 = refill(d, { mrn: '100544', drug: 'أملوديبين 5', via: 'app' }); rq2.at = now - 70 * M; refillAdvance(d, rq2.id, 'approved'); refillAdvance(d, rq2.id, 'ready');
    const rq3 = refill(d, { mrn: '100247', drug: 'سالبوتامول بخاخ', via: 'whatsapp', deliver: false }); rq3.at = now - 4 * 36e5; refillAdvance(d, rq3.id, 'approved'); refillAdvance(d, rq3.id, 'ready'); refillAdvance(d, rq3.id, 'delivered');
    refill(d, { mrn: '100312', drug: 'ميتفورمين 500', via: 'call' }).at = now - 8 * M;
    // التطعيمات: مولودة إسراء وأطفال ثانيين
    d.guests['G9002'] = { mrn: 'G9002', name: 'بنت إسراء العبيدي', age: 0, born: now - 3 * 864e5, sex: 'أنثى', phone: '0925517730', insurer: 'wataniya', allergies: [], chronic: [], guest: true };
    d.guests['G9003'] = { mrn: 'G9003', name: 'آدم خالد الزوي', age: 0, born: now - 62 * 864e5, sex: 'ذكر', phone: '0913378812', insurer: 'cash', allergies: [], chronic: [], guest: true };
    d.guests['G9004'] = { mrn: 'G9004', name: 'جنى محمد الدرسي', age: 0, born: now - 125 * 864e5, sex: 'أنثى', phone: '0927745510', insurer: 'oil', allergies: [], chronic: [], guest: true };
    d.guests['G9005'] = { mrn: 'G9005', name: 'تيم عادل بشير', age: 1, born: now - 372 * 864e5, sex: 'ذكر', phone: '0923345512', insurer: 'wataniya', allergies: [], chronic: [], guest: true };
    const bornOf = m => (d.guests[m] || {}).born || (now - (person(d, m).age || 0) * 365 * 864e5);
    ['G9002', 'G9003', 'G9004', 'G9005', '100612', '100492'].forEach(m => { const b = bornOf(m), age = (now - b) / 864e5; VAX.filter(v => v.day <= age - (m === 'G9003' ? 3 : 0) && !(m === 'G9004' && v.id === 'penta2')).forEach(v => vaccinate(d, { mrn: m, vac: v.id, at: b + v.day * 864e5 + 2 * 36e5, quiet: true, by: ['ممرضة سلوى', 'ممرضة هاجر'][v.day % 2] })); });
    // التثقيف: أمهات في قسم الولادة
    const obg = Object.keys(d.beds).filter(b => b.startsWith('obg') && d.beds[b].status === 'occ').slice(0, 3);
    d.edu['G9001'] = { mods: { feed: { mom: now - 2 * 864e5, dad: now - 2 * 864e5, by: 'قابلة نجوى' }, bath: { mom: now - 864e5, by: 'ممرضة هدى' }, sleep: { mom: now - 864e5, dad: now - 864e5 }, danger: { mom: now - 5 * 36e5 } } };
    obg.forEach((b, i) => { const mods = {}; EDU.slice(0, [5, 2, 7][i]).forEach((m, k) => mods[m.id] = { mom: now - (k + 1) * 36e5, dad: k % 2 ? null : now - (k + 1) * 36e5, by: 'ممرضة التثقيف' }); d.edu[d.beds[b].mrn] = { mods }; });
    [['ورشة الرضاعة الطبيعية للأمهات الجدد', 'feed', 2, '10:00'], ['ورشة الآباء الجدد — كيف تساعد', 'dad', 4, '18:00'], ['الإسعافات الأولية للأطفال في البيت', 'danger', 6, '11:00'], ['ورشة عايش مع السكري — الأكل والإنسولين', 'diab', 3, '17:00']].forEach(([n, k, day, h], i) => { const t = new Date(now + day * 864e5); t.setHours(+h.split(':')[0], 0, 0, 0); d.ws.push({ id: uid('WS'), name: n, k, at: t.getTime(), cap: [20, 15, 25, 30][i], reg: [['G9001'], [], ['100612', '100492'], ['100245', '100480', '100312']][i] }); });
    // سجل إعطاء الأدوية: جرعات الصبح في الأجنحة الخاصة والباطنة
    const nurses = HD.STAFF.filter(x => x.role === 'nurse').map(x => x.name);
    Object.keys(d.beds).filter(b => (b.startsWith('vip') || b.startsWith('med')) && d.beds[b].status === 'occ').slice(0, 8).forEach((b, i) => { const t = new Date(); t.setHours(8, 0, 0, 0); ['أوميبرازول 20', i % 2 ? 'سيفترياكسون 1 جم' : 'أملوديبين 5'].forEach((dr, k) => { if (t.getTime() < now) giveDose(d, { mrn: d.beds[b].mrn, bed: b, drug: dr, dose: dr.includes('سيفترياكسون') ? '1 جم وريد' : 'حبة', slot: t.getTime(), by: nurses[(i + k) % nurses.length], at: t.getTime() + (5 + i * 3) * M, quiet: true, status: i === 3 && k === 1 ? 'held' : 'given', reason: i === 3 && k === 1 ? 'الضغط 95/60 — بلّغت الطبيب' : '' }); }); });
    // العلاج الطبيعي
    const tD = h => { const t = new Date(); t.setHours(h, 0, 0, 0); return t.getTime(); };
    [['100529', 'تأهيل بعد كسر الساق — بعد فك الجبس', 'clinic', 'أخصائي مراد', 9, 3, 10, 'done', 6, 3, 75], ['100566', 'وقاية من السقوط وتقوية التوازن', 'home', 'أخصائية رحاب', 11, 5, 12, 'done', 4, 2, 0], ['100318', 'تأهيل قلبي بعد القسطرة — مشي متدرج', 'clinic', 'أخصائي مراد', 13, 2, 12, 'sched'], ['100538', 'آلام الرقبة والصداع', 'clinic', 'أخصائية رحاب', 15, 6, 8, 'sched'], [d.beds['vip-2'] ? d.beds['vip-2'].mrn : '100593', 'تحريك بعد الرقاد — عند السرير', 'bed', 'أخصائي مراد', 16, 1, 5, 'sched']]
      .forEach(([m, plan, where, ther, h, n, of, st, pb, pa, rom]) => ptSession(d, { mrn: m, plan, where, ther, at: tD(h), n, of, status: st, painB: pb, painA: pa, rom }));
    // ===== الإدارة العامة: الاعتمادات، الصادر والوارد، الإعلام =====
    [['شراء جهاز أشعة مقطعية جديد — عرض شركة سيمنز', 'المشتريات', 485000, 'big'], ['اعتماد رواتب الشهر', 'الإدارة المالية', 211000, 'pay'], ['تعاقد مع د. فرج العبيدي استشاري عظام زائر', 'قسم المتعاقدين', 0, 'contract'], ['صيانة المصاعد — عقد سنوي', 'الصيانة', 36000, 'maint'], ['إجازة سنوية — رئيسة التمريض', 'شؤون العاملين', 0, 'leave']].forEach(([t, from, amt, k], i) => d.approvals.push({ id: uid('AP'), no: 'AP-' + (300 + i), title: t, from, amt, k, at: now - (i + 1) * 3 * 36e5, status: i === 4 ? 'approved' : 'new' }));
    [['out', 'CHESS TECH & MARKETING', 'طلب إعداد وتصميم منظومة إلكترونية متكاملة لإدارة المستشفى وفق الهيكل التنظيمي', 'م.ب 1240-2026', 2, 'sent'], ['in', 'وزارة الصحة — إدارة المستشفيات الخاصة', 'تعميم بخصوص تحديث بيانات الكوادر الطبية المرخصة', 'و.ص 8812', 1, 'action'], ['in', 'التأمين الوطني', 'مطالبة بتسوية فواتير شهر أكتوبر', 'ت.و 3341', 0, 'action'], ['out', 'المصرف التجاري الوطني', 'ملف تحويل رواتب الموظفين — نوفمبر', 'م.ب 1238-2026', 3, 'sent'], ['in', 'شركة الخليج العربي للنفط', 'طلب عرض أسعار فحص طبي دوري لـ 420 موظف', 'خ.ع 551', 0, 'new'], ['out', 'مركز بنغازي الطبي', 'إحالة مريض لتقييم جراحة عظام', 'م.ب 1239-2026', 2, 'sent']].forEach(([dir, party, sub, ref, ago, st], i) => d.corr.push({ id: uid('CR'), dir, party, sub, ref, at: now - ago * 864e5 - i * 36e5, status: st, owner: dir === 'in' ? ['المدير العام', 'شؤون العاملين', 'الإدارة المالية', 'المدير العام'][i % 4] : 'السكرتارية' }));
    [['facebook', 'حملة التوعية بالسكري — فحص مجاني للسكر طول الأسبوع', 'sched', 1], ['instagram', 'تعرّف على قسم العناية الفائقة الجديد 🏥', 'sched', 2], ['facebook', 'تهنئة: أول 1000 مريض يستعملوا تطبيق المستشفى', 'posted', -1], ['whatsapp', 'تذكير: التطعيم الموسمي للإنفلونزا متوفر', 'posted', -2]].forEach(([ch, t, st, dd], i) => d.posts.push({ id: uid('PO'), ch, text: t, status: st, at: now + dd * 864e5, reach: st === 'posted' ? 4200 + i * 1700 : 0, likes: st === 'posted' ? 310 + i * 90 : 0 }));
    // ===== الأمن ومكتب الزوار =====
    [['البوابة الرئيسية', 'in', 'سيارة إسعاف A3'], ['بوابة الطوارئ', 'in', 'مريض بسيارة خاصة'], ['البوابة الرئيسية', 'out', 'مورد أدوية — شاحنة'], ['بوابة الموظفين', 'in', 'موظف — بطاقة QR']].forEach(([g, dir, who], i) => d.gate.push({ id: uid('GT'), gate: g, dir, who, at: now - i * 7 * M }));
    [['خالد عبدالرحيم', 'زيارة مريض — الباطنة سرير 4', 'زيارة'], ['منى الفاخري', 'زيارة مريضة — النساء والولادة', 'زيارة'], ['م. سامي — شركة سيمنز', 'صيانة جهاز الرنين', 'مورد'], ['علي الشريف', 'مرافق — العناية المركزة', 'مرافق'], ['وفد وزارة الصحة', 'زيارة تفتيشية — المدير العام', 'رسمي']].forEach(([n, why, k], i) => d.visitors.push({ id: uid('VS'), no: 'VS-' + (900 + i), name: n, why, k, at: now - (i * 25 + 10) * M, out: i === 2 ? now - 5 * M : null, code: String(100000 + i * 7919) }));
    // ===== تقنية المعلومات والصيانة =====
    [['it', 'طابعة الاستقبال ما تطبعش التذاكر', 'الاستقبال', 2, 'working'], ['it', 'كمبيوتر عيادة 104 بطيء', 'العيادات', 3, 'new'], ['it', 'إضافة صلاحية لموظف جديد في الخزينة', 'المالية', 2, 'new'], ['maint', 'تكييف غرفة العمليات 2 مش بارد', 'العمليات', 1, 'working'], ['maint', 'تسريب ماء في حمام الدور الثاني', 'الإيواء', 2, 'new'], ['maint', 'إضاءة الممر الشرقي طافية', 'الدور الثالث', 3, 'done']].forEach(([dept, t, where, pr, st], i) => d.tix.push({ id: uid('TK'), no: (dept === 'it' ? 'IT-' : 'MT-') + (410 + i), dept, title: t, where, prio: pr, status: st, at: now - (i * 40 + 15) * M, tech: st !== 'new' ? (dept === 'it' ? 'م. هشام (تقنية)' : 'م. عادل') : null }));
    // ===== الإدارة المالية: المدفوعات، القيود، المصارف، الفروقات =====
    [['مستودع الأدوية الوطني', 'فاتورة توريد أدوية — أكتوبر', 18400, 'paid'], ['شركة الكهرباء العامة', 'فاتورة كهرباء نوفمبر', 6200, 'paid'], ['شركة النظافة المتحدة', 'عقد النظافة الشهري', 9500, 'pending'], ['شركة الأكسجين الطبي', 'تعبئة خزانات الأكسجين', 4300, 'pending'], ['د. فرج العبيدي', 'مستحقات طبيب زائر — 14 عملية', 11200, 'pending']].forEach(([to, desc, amt, st], i) => d.payv.push({ id: uid('PV'), no: 'PV-' + (780 + i), to, desc, amt, status: st, at: now - (i * 90 + 30) * M, method: i % 2 ? 'شيك' : 'تحويل مصرفي' }));
    d.invoices.filter(i => i.status === 'paid').forEach(i => jentry(d, { at: i.paidAt || i.at, desc: 'تحصيل فاتورة ' + invNo(i) + ' — ' + patName(d, i.mrn), dr: i.paidVia === 'كاش' ? 'الخزينة الرئيسية' : 'المصرف التجاري الوطني', cr: 'إيرادات الخدمات الطبية', amt: invTotal(i), src: invNo(i) }));
    d.payv.filter(p => p.status === 'paid').forEach(p => jentry(d, { at: p.at, desc: p.desc + ' — ' + p.to, dr: p.to.includes('الأدوية') ? 'مخزون الأدوية والمستلزمات' : 'مصروفات تشغيلية', cr: 'المصرف التجاري الوطني', amt: p.amt, src: p.no }));
    [['إيداع نقدي — خزينة المقبوضات', 14600, true], ['حوالة التأمين الوطني — مطالبات سبتمبر', 48200, true], ['شيك رقم 22104 — شركة الكهرباء', -6200, true], ['رسوم مصرفية', -45, false], ['حوالة واردة بدون بيان', 3300, false], ['تحويل مستودع الأدوية', -18400, true]].forEach(([desc, amt, match], i) => d.bank.push({ id: uid('BK'), desc, amt, match, at: now - (i * 5 + 1) * 36e5 }));
    [['فرق نقدي — خزينة المقبوضات وردية الصبح', -120, 'open', 'الخزينة الرئيسية'], ['حوالة 3,300 د.ل في المصرف بدون فاتورة مقابلة', 3300, 'review', 'قسم الحسابات'], ['فاتورة INV-2611 مدفوعة مرتين (كاش + بطاقة)', 85, 'closed', 'الخزينة الرئيسية']].forEach(([t, amt, st, owner], i) => d.diffs.push({ id: uid('DF'), no: 'DF-' + (60 + i), title: t, amt, status: st, owner, at: now - (i + 1) * 5 * 36e5 }));
    // ===== المشتريات والمخازن =====
    [['الطوارئ', 'سيفترياكسون 1 جم', 40, 'new'], ['العناية المركزة', 'محلول ملحي 500 مل', 120, 'new'], ['العمليات', 'ديكلوفيناك 75', 30, 'issued'], ['الباطنة', 'إنسولين جلارجين', 10, 'new'], ['الجراحة', 'باراسيتامول 500', 200, 'done']].forEach(([from, drug, q, st], i) => d.reqs.push({ id: uid('RQS'), no: 'SR-' + (330 + i), from, drug, qty: q, status: st, at: now - (i * 50 + 20) * M }));
    [['مستودع الأدوية الوطني', 'إنسولين جلارجين × 100، أموكسيسيلين 500 × 300', 14200, 'sent'], ['شركة المستلزمات الطبية', 'قفازات معقمة × 200 علبة، خيوط جراحية × 80', 6800, 'approved'], ['شركة أدوية الشرق', 'سالبوتامول بخاخ × 150', 3750, 'received']].forEach(([sup, items, amt, st], i) => d.pos2.push({ id: uid('PO'), no: 'PO-' + (1120 + i), sup, items, amt, status: st, at: now - (i + 1) * 864e5 }));
    // ===== الأرشيف الطبي =====
    [['100318', 'قسم القلب — د. خالد', 'borrowed', 1], ['100415', 'لجنة التأمين — مراجعة مطالبة', 'borrowed', 4], ['100245', 'العيادات — د. أحمد', 'returned', 2], ['100593', 'إدارة الجودة — تدقيق', 'borrowed', 9]].forEach(([mrn, to, st, dd], i) => d.arch.push({ id: uid('AR'), no: 'AR-' + (150 + i), mrn, to, status: st, at: now - dd * 864e5, due: now - dd * 864e5 + 7 * 864e5, digital: i % 2 === 0 }));
    // ===== المتعاقدين =====
    [['د. فرج العبيدي', 'استشاري عظام زائر', 'doctor', 'نسبة 65% من العمليات', 120, 14], ['د. سهى المبروك', 'استشارية جلدية زائرة', 'doctor', 'نسبة 55% من الكشف', 18, 22], ['شركة النظافة المتحدة', 'خدمات النظافة', 'company', '9,500 د.ل شهرياً', 45, 0], ['شركة الأكسجين الطبي', 'توريد الأكسجين', 'company', 'حسب الاستهلاك', 210, 0], ['شركة سيمنز ليبيا', 'صيانة أجهزة الأشعة', 'company', '62,000 د.ل سنوياً', 12, 0], ['د. وليد الكوافي', 'استشاري تخدير — مناوبات', 'doctor', '450 د.ل للمناوبة', 300, 9]].forEach(([n, role, k, terms, days, ops], i) => d.contr.push({ id: uid('CT'), no: 'CT-' + (70 + i), name: n, role, k, terms, days, ops }));
    // ===== مكافحة العدوى =====
    [['icu-2', 'MRSA — مزرعة جرح', 'contact', 'open', 3], ['med-7', 'إسهال C. diff', 'contact', 'open', 1], ['surg-4', 'التهاب جرح بعد العملية (SSI)', 'standard', 'review', 5], ['ped-3', 'إنفلونزا موسمية', 'droplet', 'closed', 8]].forEach(([bed, org, iso, st, dd], i) => d.hai.push({ id: uid('HA'), no: 'IC-' + (40 + i), bed, org, iso, status: st, at: now - dd * 864e5 }));
    d.events = d.events.slice(-30);
    log(d, 'sunrise', 'بداية اليوم — المنظومة جاهزة: العيادات والطوارئ والإسعاف والأقسام', 'system');
    write(d, { ifVer: ver, seed: true }); // تجديد بيانات العرض اليومي (مش شغل حقيقي) — السيرفر يقبله من المدير بس، وما يشتغلش في التشغيل الفعلي
  }

  // أرقام العرض التجريبي: في التشغيل الفعلي (seeded = live) تصير صفر، والشاشات تعرض الأرقام الحقيقية بس
  const pad0 = n => (read().seeded === 'live' ? 0 : n);
  window.AB = { qErWait, qLab, qHand, qHai, qReadm, qMonths, bedDays, last30, FRIDGES, fridgeLast, fridgeBad, finDayOf, finToday, chargeDrugReq, visitQR, findVisit, visitPaid, callVisit, docFor, allPatients, newMrn, nextNo, invNo, pay, payRequest, discharge, transfer, admFor, hist, need, patientHistory, isHot, adopt, pad: pad0, geoSet, geoHtml, mapsUrl, haversine, KEY, read, update, on, emit, log, uid, fmt, ago, todayKey, dayName, dateLabel, patName, person, charge, invTotal, invSplit, book, ticket, checkin, callNext, order, result, prescribe, sos, dispatch, advance, nearestUnit, unitPos, legPos, etaMin, tick, live, SOS_ST, admit, nurseCall, raise, CODES, seed, bloodReq, feedback, FB_SLA, fault, incident, tele, homeReq, homeAdvance, dialysisStart, dialysisEnd, HD_DUR, wa, waTick, careBook, careAdvance, punch, SHIFT_START, FU_TPL, analyze, fuPlan, fuSend, fuReply, refer, refAdvance, ASSIST, assist, companion, refill, refillAdvance, VAX, vaccinate, EDU, eduMark, eduReady, giveDose, ptSession, jentry };
  seed();
  addEventListener('DOMContentLoaded', () => renderAlert(read()));
  if (document.readyState !== 'loading') renderAlert(read());
})();
