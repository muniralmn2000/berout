'use strict';
/* القوائم الأساسية للمستشفى: أسعار التحاليل والأشعة، شركات التأمين، الأجهزة الطبية،
   الشركاء (مختبرات/صيدليات/مراكز)، باقات الفحص، ومقدّمي الرعاية المنزلية.
   تتخزن في meta 'catalog' وتنحقن في js/data.js لكل الشاشات (نفس فكرة الموظفين والأدوية). */
module.exports = function ({ HD, meta, audit, kv, items }) {
  const SECTIONS = ['prices', 'insurers', 'devices', 'partners', 'packages', 'carepros', 'wards', 'units', 'teams', 'tests', 'places', 'ors'];
  // الأقسام الأساسية مربوطة بشاشات (العناية، الحضانة…) — ما تنمسحش، تتقفل بعدد أسرّة 0
  const CORE_WARDS = (HD.WARDS || []).map(w => w.id), WARD0 = Object.fromEntries((HD.WARDS || []).map(w => [w.id, Object.assign({}, w)]));
  const COLORS = ['#0891b2', '#16a34a', '#9333ea', '#c2410c', '#0f766e', '#be123c', '#4f46e5', '#a16207'];
  const FLOORS = Object.keys(HD.FLOOR_N || {});
  const UKIND = ['ALS — عناية متقدمة', 'BLS — إسعاف أساسي', 'حضانة متنقلة — أطفال'];
  const TDOES = { visit: 'طبيب + ممرض', nurse: 'تمريض منزلي', lab: 'سحب عينات' };
  const dayKey = t => { const x = new Date(t); return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; };
  const people = v => (Array.isArray(v) ? v : String(v == null ? '' : v).split(/[،,]/)).map(x => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 6);
  const isCustomTest = id => /^x[lr]\d+$/.test(id || '');
  const get = () => { try { return JSON.parse(meta('catalog') || '{}') || {}; } catch (e) { return {}; } };
  const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n || 120);
  const num = (v, lo, hi) => { const x = +String(v == null ? '' : v).replace(/[^\d.]/g, ''); return isFinite(x) ? Math.min(hi, Math.max(lo, x)) : lo; };
  const DAY = 864e5;
  const testIds = () => (HD.LAB || []).map(x => x[0]).concat((HD.RAD || []).map(x => x[0]), (HD.SVC || []).map(x => x[0]));
  const slug = (s, i, p) => p + (i + 1);
  // تنظيف كل قسم قبل الحفظ — ما ينحفظ إلا اللي نعرفوه
  const CLEAN = {
    prices: rows => { const ids = testIds(), o = {}; for (const r of rows || []) if (ids.includes(r.id) && r.price !== '' && r.price != null) o[r.id] = num(r.price, 0, 100000); return o; },
    insurers: rows => [{ id: 'cash', name: 'نقدي', cover: 0 }].concat((rows || []).filter(r => str(r.name) && r.id !== 'cash').map((r, i) => ({ id: /^[\w-]{1,30}$/.test(r.id || '') ? r.id : slug(r.name, i, 'INS'), name: str(r.name), cover: num(r.cover, 0, 100), limit: num(r.limit, 0, 1e7) || undefined }))),
    devices: rows => (rows || []).filter(r => str(r.name)).map((r, i) => ({ id: str(r.id, 30) || slug(r.name, i, 'DV-'), name: str(r.name), dept: str(r.dept, 60), brand: str(r.brand, 60), every: num(r.every, 1, 3650) || 90, lastDate: /^\d{4}-\d{2}-\d{2}$/.test(r.lastDate || '') ? r.lastDate : new Date().toISOString().slice(0, 10), st: ['ok', 'down', 'repair'].includes(r.st) ? r.st : 'ok' })),
    partners: rows => (rows || []).filter(r => str(r.name)).map((r, i) => ({ id: /^[\w-]{1,30}$/.test(r.id || '') ? r.id : slug(r.name, i, 'PR'), type: ['lab', 'rad', 'pharm', 'hosp', 'physio', 'doc'].includes(r.type) ? r.type : 'lab', name: str(r.name), area: str(r.area, 60), disc: num(r.disc, 0, 100), wait: str(r.wait, 40), rating: 0, phone: str(r.phone, 30) })),
    packages: rows => { const ids = testIds(); return (rows || []).filter(r => str(r.name)).map((r, i) => ({ id: /^[\w-]{1,30}$/.test(r.id || '') ? r.id : slug(r.name, i, 'PK'), name: str(r.name), sub: str(r.sub, 160), tests: (r.tests || []).filter(t => ids.includes(t)), price: num(r.price, 0, 1e6) })).filter(p => p.tests.length); },
    wards: rows => { const out = [], seen = new Set(); let n = 0;
      for (const r of rows || []) { const name = str(r.name, 60); if (!name) continue; let id = String(r.id || '');
        if (!/^[a-z0-9]{1,12}$/.test(id) || seen.has(id)) { do { id = 'w' + (++n); } while (seen.has(id) || CORE_WARDS.includes(id)); }
        seen.add(id); const d = WARD0[id] || {};
        out.push({ id, name, short: str(r.short, 20) || name.split(' ').pop(), floor: FLOORS.includes(r.floor) ? r.floor : (d.floor || FLOORS[1] || 'الدور الأول'), beds: Math.round(num(r.beds, 0, 300)), rate: num(r.rate, 0, 100000), c: d.c || COLORS[out.length % COLORS.length] }); }
      for (const id of CORE_WARDS) if (!seen.has(id)) out.push(Object.assign({}, WARD0[id], { beds: 0 })); // الأساسي ما يختفيش
      return out; },
    places: rows => { const v = id => Math.round(num(((rows || []).find(r => r.id === id) || {}).n, 0, 99)); return { er: v('er'), hd: v('hd') }; },
    ors: rows => { const out = [], seen = new Set(); let n = 0;
      for (const r of rows || []) { let id = String(r.id || ''); const name = str(r.name, 60); if (!id && !name) continue;
        if (!/^OR-\d{1,2}$/.test(id) || seen.has(id)) { do { id = 'OR-' + (++n); } while (seen.has(id) || (rows || []).some(x => x.id === id)); }
        seen.add(id); out.push({ id, name }); }
      return out; },
    units: rows => { const out = [], seen = new Set(); let n = 0; const A = HD.AREAS || [];
      for (const r of rows || []) { const plate = str(r.plate, 20); let id = String(r.id || ''); if (!id && !plate && !people(r.crew).length) continue; // صف جديد فاضي
        if (!/^A\d{1,3}$/.test(id) || seen.has(id)) { do { id = 'A' + (++n); } while (seen.has(id) || (rows || []).some(x => x.id === id)); }
        seen.add(id); const a = A.find(x => x[0] === r.base), P = a ? [a[1], a[2]] : (HD.HOSP_POS || [450, 265]);
        out.push({ id, plate: plate || '—', crew: people(r.crew), base: a ? 'نقطة ' + a[0] : 'المستشفى', area: a ? a[0] : '', x: P[0], y: P[1], kind: UKIND.includes(r.kind) ? r.kind : UKIND[1] }); }
      return out; },
    teams: rows => { const out = [], seen = new Set(); let n = 0; const P = HD.HOSP_POS || [450, 265];
      for (const r of rows || []) { const name = str(r.name, 60); if (!name) continue; let id = String(r.id || '');
        if (!/^H\d{1,3}$/.test(id) || seen.has(id)) { do { id = 'H' + (++n); } while (seen.has(id) || (rows || []).some(x => x.id === id)); }
        seen.add(id); const does = TDOES[r.does] ? r.does : 'visit';
        out.push({ id, name, crew: people(r.crew), does, kind: TDOES[does], car: str(r.car, 20) || '—', x: P[0], y: P[1] }); }
      return out; },
    tests: (rows, prev) => { const used = new Set((prev || []).map(x => x.id).concat(Object.keys(get().testsGone || {}))), out = []; let n = 0;
      for (const r of rows || []) { const name = str(r.name, 80); if (!name) continue; const kind = r.kind === 'rad' ? 'rad' : 'lab'; let id = String(r.id || '');
        if (!isCustomTest(id) || id[1] !== kind[0] || out.some(x => x.id === id)) { do { id = 'x' + kind[0] + (++n); } while (used.has(id) || out.some(x => x.id === id)); }
        out.push({ id, kind, name, price: num(r.price, 0, 100000), mins: Math.round(num(r.mins, 0, 10000)) || 30, ref: kind === 'lab' ? str(r.ref, 60) : '' }); }
      return out; },
    carepros: rows => (rows || []).filter(r => str(r.name)).map((r, i) => ({ id: /^[\w-]{1,30}$/.test(r.id || '') ? r.id : slug(r.name, i, 'CP'), name: str(r.name), title: str(r.title, 100), svcs: (r.svcs || []).filter(s => (HD.CARE_SVC || []).some(x => x.id === s)), rating: 0, yrs: num(r.yrs, 0, 60), area: str(r.area, 60), female: !!r.female, bio: str(r.bio, 200), reviews: 0, phone: str(r.phone, 30) })),
  };
  function info() {
    const C = get();
    return { catalog: C, sections: SECTIONS.map(s => ({ id: s, real: C[s] != null, at: (C._at || {})[s] || null })),
      defaults: { lab: (HD.LAB || []).map(x => ({ id: x[0], name: x[1], price: x[2], ref: x[4] })), rad: (HD.RAD || []).map(x => ({ id: x[0], name: x[1], price: x[2] })), careSvc: (HD.CARE_SVC || []).map(x => ({ id: x.id, name: x.name })) } };
  }
  function save(section, rows, me) {
    if (!SECTIONS.includes(section)) return { error: 'قسم مش معروف' };
    const C = get(), v = CLEAN[section](rows, C[section]);
    if (section === 'wards' && kv) { const B = kv('beds') || {}, keep = new Set(v.flatMap(w => Array.from({ length: w.beds }, (_, i) => w.id + '-' + (i + 1))));
      const busy = Object.keys(B).filter(b => B[b] && B[b].status === 'occ' && !keep.has(b));
      if (busy.length) return { error: 'ما ينفعش تنقّص الأسرّة — فيه مرضى منوّمين في: ' + busy.slice(0, 5).map(b => (HD.bedLabel ? HD.bedLabel(b) : b)).join('، ') + ' — خرّجهم أو انقلهم أول' }; }
    if (section === 'places' && items) { // ما ننقّصوش مكان فيه مريض توّا
      const no = x => +String(x || '').split('-')[1] || 0;
      const er = items('er').filter(e => ['waiting', 'treating', 'obs', 'incoming'].includes(e.status) && Math.max(no(e.bed), no(e.bedReady)) > v.er), hd = items('dialysis').filter(s => no(s.machine) > v.hd && (s.status === 'on' || (s.status === 'sched' && s.day === dayKey(Date.now()))));
      if (er.length) return { error: 'ما ينفعش تنقّص أسرّة الطوارئ — فيه مرضى على: ' + er.slice(0, 5).map(e => e.bed || e.bedReady).join('، ') };
      if (hd.length) return { error: 'ما ينفعش تنقّص أجهزة الغسيل — فيه جلسات على: ' + hd.slice(0, 5).map(s => s.machine).join('، ') }; }
    if (section === 'ors' && kv) { const ids = new Set(v.map(x => x.id)), t0 = new Date(), used = new Set();
      for (let i = 0; i < 60; i++) { const t = new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + i, 12); for (const o of kv('ls:hosp.or.' + dayKey(t)) || []) if (!o.off && (o.st == null || o.st < 4) && !ids.has(o.room)) used.add(o.room); }
      if (used.size) return { error: 'ما ينفعش تحذف غرفة عمليات عليها عمليات مجدولة: ' + [...used].join('، ') }; }
    if (section === 'tests') { const gone = Object.assign({}, C.testsGone); (C.tests || []).filter(x => !v.some(y => y.id === x.id)).forEach(x => { gone[x.id] = { name: x.name, kind: x.kind }; }); v.forEach(x => delete gone[x.id]); C.testsGone = gone; if (C.prices) { v.forEach(x => { C.prices[x.id] = x.price; }); Object.keys(gone).forEach(id => delete C.prices[id]); } }
    C[section] = v; C._at = Object.assign({}, C._at, { [section]: Date.now() });
    meta('catalog', JSON.stringify(C)); apply(HD);
    audit(me, 'catalog-save', section, Array.isArray(v) ? v.length + ' صف' : Object.keys(v).length + ' سعر');
    return { ok: true, count: Array.isArray(v) ? v.length : Object.keys(v).length };
  }
  function reset(section, me) { const C = get(); delete C[section]; meta('catalog', JSON.stringify(C)); audit(me, 'catalog-reset', section, ''); return { ok: true }; }
  // الشكل اللي ينحقن في الشاشات
  function payload() {
    const C = get(), out = {}; let any = false;
    for (const s of SECTIONS) if (C[s] != null) { any = true; out[s] = C[s]; }
    if (C.testsGone) { out.testsGone = C.testsGone; any = true; }
    if (out.devices) out.devices = out.devices.map(d => Object.assign({}, d, { last: Math.max(0, Math.floor((Date.now() - Date.parse(d.lastDate + 'T00:00:00')) / DAY)) }));
    return any ? out : null;
  }
  // نفس الكود يتطبق في المتصفح وفي السيرفر
  const APPLY = function (HD, R) {
    // الفحوصات المضافة أول (عشان أسعارها تتطبق من قسم الأسعار زي غيرها)
    if (R.tests || R.testsGone) { const cu = x => /^x[lr]\d+$/.test(x[0]); [HD.LAB, HD.RAD].forEach(a => { if (a) for (let i = a.length - 1; i >= 0; i--) if (cu(a[i])) a.splice(i, 1); });
      (R.tests || []).forEach(t => (t.kind === 'rad' ? HD.RAD : HD.LAB).push(t.kind === 'rad' ? [t.id, t.name, t.price, t.mins] : [t.id, t.name, t.price, t.mins, t.ref || '—'])); HD.TEST_GONE = R.testsGone || {}; }
    if (R.prices) { (HD.LAB || []).forEach(x => { if (R.prices[x[0]] != null) x[2] = R.prices[x[0]]; }); (HD.RAD || []).forEach(x => { if (R.prices[x[0]] != null) x[2] = R.prices[x[0]]; }); (HD.SVC || []).forEach(x => { if (R.prices[x[0]] != null) x[2] = R.prices[x[0]]; }); }
    const sp = (a, b) => { if (a && b) a.splice(0, a.length, ...b); };
    sp(HD.WARDS, R.wards); if (R.wards && HD.reRoom) HD.reRoom(); sp(HD.ORS, R.ors); if (R.places) Object.assign(HD.PLACES, R.places); sp(HD.UNITS, R.units); sp(HD.HOME_TEAMS, R.teams);
    sp(HD.INSURERS, R.insurers); sp(HD.DEVICES, R.devices); sp(HD.PARTNERS, R.partners); sp(HD.PACKAGES, R.packages); sp(HD.CARE_PROS, R.carepros);
    HD.CATALOG_REAL = Object.keys(R).filter(k => k !== 'testsGone');
  };
  function apply(H) { const P = payload(); if (P) APPLY(H, P); }
  const inject = () => { const P = payload(); return P ? ';(' + APPLY.toString() + ')(window.HD||{},' + JSON.stringify(P).replace(/</g, '\\u003c') + ');\n' : ''; };
  apply(HD);
  return { info, save, reset, payload, inject, SECTIONS, isReal: s => get()[s] != null };
};
