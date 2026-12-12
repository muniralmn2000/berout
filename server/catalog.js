'use strict';
/* القوائم الأساسية للمستشفى: أسعار التحاليل والأشعة، شركات التأمين، الأجهزة الطبية،
   الشركاء (مختبرات/صيدليات/مراكز)، باقات الفحص، ومقدّمي الرعاية المنزلية.
   تتخزن في meta 'catalog' وتنحقن في js/data.js لكل الشاشات (نفس فكرة الموظفين والأدوية). */
module.exports = function ({ HD, meta, audit }) {
  const SECTIONS = ['prices', 'insurers', 'devices', 'partners', 'packages', 'carepros'];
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
    carepros: rows => (rows || []).filter(r => str(r.name)).map((r, i) => ({ id: /^[\w-]{1,30}$/.test(r.id || '') ? r.id : slug(r.name, i, 'CP'), name: str(r.name), title: str(r.title, 100), svcs: (r.svcs || []).filter(s => (HD.CARE_SVC || []).some(x => x.id === s)), rating: 0, yrs: num(r.yrs, 0, 60), area: str(r.area, 60), female: !!r.female, bio: str(r.bio, 200), reviews: 0, phone: str(r.phone, 30) })),
  };
  function info() {
    const C = get();
    return { catalog: C, sections: SECTIONS.map(s => ({ id: s, real: C[s] != null, at: (C._at || {})[s] || null })),
      defaults: { lab: (HD.LAB || []).map(x => ({ id: x[0], name: x[1], price: x[2], ref: x[4] })), rad: (HD.RAD || []).map(x => ({ id: x[0], name: x[1], price: x[2] })), careSvc: (HD.CARE_SVC || []).map(x => ({ id: x.id, name: x.name })) } };
  }
  function save(section, rows, me) {
    if (!SECTIONS.includes(section)) return { error: 'قسم مش معروف' };
    const C = get(), v = CLEAN[section](rows);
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
    if (out.devices) out.devices = out.devices.map(d => Object.assign({}, d, { last: Math.max(0, Math.floor((Date.now() - Date.parse(d.lastDate + 'T00:00:00')) / DAY)) }));
    return any ? out : null;
  }
  // نفس الكود يتطبق في المتصفح وفي السيرفر
  const APPLY = function (HD, R) {
    if (R.prices) { (HD.LAB || []).forEach(x => { if (R.prices[x[0]] != null) x[2] = R.prices[x[0]]; }); (HD.RAD || []).forEach(x => { if (R.prices[x[0]] != null) x[2] = R.prices[x[0]]; }); (HD.SVC || []).forEach(x => { if (R.prices[x[0]] != null) x[2] = R.prices[x[0]]; }); }
    const sp = (a, b) => { if (a && b) a.splice(0, a.length, ...b); };
    sp(HD.INSURERS, R.insurers); sp(HD.DEVICES, R.devices); sp(HD.PARTNERS, R.partners); sp(HD.PACKAGES, R.packages); sp(HD.CARE_PROS, R.carepros);
    HD.CATALOG_REAL = Object.keys(R);
  };
  function apply(H) { const P = payload(); if (P) APPLY(H, P); }
  const inject = () => { const P = payload(); return P ? ';(' + APPLY.toString() + ')(window.HD||{},' + JSON.stringify(P).replace(/</g, '\\u003c') + ');\n' : ''; };
  apply(HD);
  return { info, save, reset, payload, inject, SECTIONS, isReal: s => get()[s] != null };
};
