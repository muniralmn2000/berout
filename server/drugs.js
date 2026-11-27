/* كتالوج الأدوية الحقيقي + جرد أول يوم
   الصيدلي أو أمين المخزن يستورد الأصناف من إكسل (الاسم، الشكل، السعر، الكمية، الحد الأدنى، الصلاحية)
   ← تاخذ مكان القائمة التجريبية في كل المنظومة: الوصفات في العيادات، مخزون الصيدلية، المخازن، ومراقبة الصلاحية */
'use strict';
module.exports = function (ctx) {
  const { HD, meta, audit, serverOps, getKv } = ctx;
  const DEMO = HD.DRUGS.slice();
  const STORES = ['main', 'er', 'icu', 'or', 'ward'];
  const num = (v, d = 0) => { const n = parseFloat(String(v == null ? '' : v).replace(/[^\d.]/g, '')); return isNaN(n) ? d : n; };
  const str = (v, n = 80) => String(v == null ? '' : v).trim().slice(0, n);
  // الصلاحية: تاريخ (2027-06 أو 30/06/2027) أو عدد أشهر
  function expiry(v) {
    const s = str(v, 20); if (!s) return { exp: 24, expDate: '' };
    let y, m, d = 28, x;
    if ((x = s.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?$/))) { y = +x[1]; m = +x[2]; d = +(x[3] || 28); }
    else if ((x = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/))) { d = +x[1]; m = +x[2]; y = +x[3]; }
    else if ((x = s.match(/^(\d{1,2})[-/](\d{4})$/))) { m = +x[1]; y = +x[2]; }
    else return { exp: Math.max(0, Math.round(num(s, 24))), expDate: '' };
    const dt = new Date(y, m - 1, d, 12), months = Math.floor((dt - Date.now()) / (30.4 * 864e5));
    return { exp: Math.max(0, months), expDate: dt.toISOString().slice(0, 10) };
  }
  const cat = () => { try { return JSON.parse(meta('drug_cat') || 'null'); } catch (e) { return null; } };
  const isReal = () => !!cat();
  /* كل صنف: نعيد حساب الأشهر الباقية من تاريخ الصلاحية كل مرة (الرقم يتحدث وحده) */
  const fresh = L => L.map(x => Object.assign({}, x, x.expDate ? { exp: expiry(x.expDate).exp } : {}));
  function build() { const C = cat(); HD.DRUGS.splice(0, HD.DRUGS.length, ...(C ? fresh(C) : DEMO)); }
  function payload() { const C = cat(); if (!C) return null; const ph = getKv('ls:hosp.pharm.stock') || []; return fresh(C).map(({ name, form, price, min, exp, expDate, batch }) => ({ name, form, price, stock: (ph.find(y => y.name === name) || {}).stock || 0, min, exp, expDate, batch })); }

  function importRows(rows, replace, me) {
    const errs = [], seen = new Set(), old = replace ? [] : (cat() || []), byName = new Map(old.map(x => [x.name, x]));
    const pharm = {}, store = {};
    rows.forEach((r, i) => {
      const name = str(r.name); if (!name) return;
      if (seen.has(name)) return errs.push('سطر ' + (i + 2) + ': «' + name + '» مكرر — خذينا أول واحد');
      seen.add(name);
      const e = expiry(r.exp), prev = byName.get(name) || {};
      byName.set(name, { name, form: str(r.form, 30) || prev.form || 'أقراص', price: num(r.price, prev.price || 0), min: Math.round(num(r.min, prev.min || 10)), exp: e.exp, expDate: e.expDate || prev.expDate || '', batch: str(r.batch, 30) || prev.batch || '' });
      if (r.stock !== undefined && r.stock !== '') pharm[name] = Math.round(num(r.stock));
      if (r.store !== undefined && r.store !== '') store[name] = Math.round(num(r.store));
    });
    const L = [...byName.values()]; if (!L.length) return { error: 'ما فيش أصناف' };
    meta('drug_cat', JSON.stringify(L)); meta('stock_counted', Date.now()); build();
    // مخزون الصيدلية: الكمية المستوردة، وإلا اللي كان قبل لنفس الصنف، وإلا صفر
    const oldPh = getKv('ls:hosp.pharm.stock') || [], oldSt = getKv('ls:hosp.stores') || {};
    const ph = fresh(L).map(x => Object.assign({}, x, { stock: pharm[x.name] != null ? pharm[x.name] : ((oldPh.find(y => y.name === x.name) || {}).stock || 0) }));
    const st = Object.fromEntries(STORES.map(k => [k, Object.fromEntries(L.map(x => [x.name, k === 'main' && store[x.name] != null ? store[x.name] : ((oldSt[k] || {})[x.name] || 0)]))]));
    serverOps([{ c: 'ls:hosp.pharm.stock', op: 'set', v: ph }, { c: 'ls:hosp.stores', op: 'set', v: st }]);
    audit(me, 'drugs-import', 'drugs', L.length + ' صنف' + (replace ? ' (جديد)' : ''));
    return { ok: true, n: L.length, pharm: Object.keys(pharm).length, store: Object.keys(store).length, errs: errs.slice(0, 30) };
  }
  function reset(me) { meta('drug_cat', ''); build(); audit(me, 'drugs-demo', 'drugs', ''); return { ok: true }; }
  function info() { const C = cat(); return { real: !!C, list: C ? fresh(C) : DEMO, counted: +meta('stock_counted') || 0, pharm: getKv('ls:hosp.pharm.stock') || [], stores: getKv('ls:hosp.stores') || {} }; }
  build();
  return { info, importRows, reset, payload, isReal, build };
};
