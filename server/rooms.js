/* حسابات تابلتات الغرف — كل غرفة لها رقم وحساب خاص
   الأمان: التابلت يشوف ويكتب بيانات غرفته بس: سريره، المريض اللي فيه، ندائه وطلباته. ما يشوفش أي مريض ثاني ولا أي شاشة ثانية.
   (نفس فكرة تطبيق المريض في patients.js، بس مربوطة بالغرفة مش بالمريض — المريض يتبدل والغرفة تفضل) */
'use strict';
module.exports = function ({ db, kv, HD }) {
  try { db.exec('ALTER TABLE users ADD COLUMN room_bed TEXT'); } catch (e) {}
  const KV_READ = ['seeded', 'alert', 'units'];
  const BY_BED = ['nurse', 'meals', 'visitors'];           // قوائم فيها حقل bed
  const WRITE_NEW = ['nurse', 'meals', 'visitors'];        // الغرفة تضيف طلب جديد بس (ما تعدّل ولا تمسح)
  const guests = () => kv('guests') || {}, pedit = () => kv('pedit') || {}, beds = () => kv('beds') || {};
  const occ = bed => { const b = beds()[bed]; return b && b.status === 'occ' ? b : null; };
  const mrnOf = bed => (occ(bed) || {}).mrn || null;
  const digits = s => String(s || '').replace(/\D/g, '');
  const item = (c, id) => { const r = db.prepare('SELECT v FROM items WHERE coll=? AND id=?').get(c, String(id)); return r ? JSON.parse(r.v) : null; };
  const pick = (o, k) => (k != null && o && o[k] !== undefined) ? { [k]: o[k] } : {};
  const valid = bed => /^[a-z]+-\d{1,2}$/.test(String(bed || '')) && (HD.bedIds ? HD.bedIds().includes(bed) : true);

  function state(bed) {
    const d = {}, mrn = mrnOf(bed);
    for (const k of KV_READ) { const v = kv(k); if (v != null) d[k] = v; }
    d.beds = pick(beds(), bed); d.guests = pick(guests(), mrn); d.pedit = pick(pedit(), mrn);
    for (const c of BY_BED) d[c] = db.prepare(`SELECT v FROM items WHERE coll=? AND json_extract(v,'$.bed')=? ORDER BY seq DESC LIMIT 40`).all(c, bed).reverse().map(r => JSON.parse(r.v));
    if (mrn) d.rx = db.prepare("SELECT v FROM items WHERE coll='rx' AND json_extract(v,'$.mrn')=? ORDER BY seq DESC LIMIT 30").all(mrn).reverse().map(r => JSON.parse(r.v));
    return d;
  }
  /* البث اللحظي: التابلت يوصله اللي يخص غرفته بس */
  function filterOps(bed, ops) {
    const mrn = mrnOf(bed);
    return ops.map(o => {
      if ((o.op === 'set' || o.op === 'merge') && o.c === 'beds') return Object.assign({}, o, { v: pick(o.v, bed) });
      if ((o.op === 'set' || o.op === 'merge') && (o.c === 'guests' || o.c === 'pedit')) return Object.assign({}, o, { v: pick(o.v, mrn) });
      if (o.op === 'set' && KV_READ.includes(o.c)) return o;
      if (o.op === 'put' && BY_BED.includes(o.c) && o.v && o.v.bed === bed) return o;
      if (o.op === 'put' && o.c === 'rx' && mrn && o.v && o.v.mrn === mrn) return o;
      return null;
    }).filter(Boolean);
  }
  const hits = new Map(); // حد للطلبات: 40 في الساعة للغرفة، باش ما يتزحمش التمريض
  const spam = (bed, n = 1) => { const h = hits.get(bed) || { n: 0, t: Date.now() }; if (Date.now() - h.t > 36e5) { h.n = 0; h.t = Date.now(); } h.n += n; hits.set(bed, h); return h.n > 40; };
  const waHits = new Map();
  function guard(me, ops) {
    const bed = me.room_bed, mrn = mrnOf(bed), ok = [], why = new Set();
    if (!valid(bed)) return { ok, why: ['حساب غرفة غير صالح'] };
    for (const o of ops) {
      if (o.op !== 'put' || !o.v || typeof o.v !== 'object') { why.add('التابلت ما يقدرش يعدّل أو يمسح'); continue; }
      if (o.c === 'events') { ok.push({ c: 'events', op: 'put', id: o.id, v: { id: o.v.id, at: Date.now(), icon: String(o.v.icon || 'bed-double').slice(0, 30), text: ('🛏️ ' + String(o.v.text || '')).slice(0, 300), tag: String(o.v.tag || '').slice(0, 20) } }); continue; }
      if (WRITE_NEW.includes(o.c)) {
        if (o.v.bed !== bed) { why.add('طلب لغرفة مش غرفتك'); continue; }
        if (item(o.c, o.id)) { why.add('الطلب اللي اتبعت ما يتعدّلش من التابلت'); continue; }
        if (mrn && o.v.mrn && o.v.mrn !== mrn) { why.add('مريض مش مريض الغرفة'); continue; }
        if (spam(bed)) { why.add('طلبات كثيرة — استنى شوية'); continue; }
        ok.push(o); continue;
      }
      if (o.c === 'feedback') { if (!mrn || o.v.mrn !== mrn) { why.add('تقييم لمريض مش مريض الغرفة'); continue; } if (item('feedback', o.id)) { why.add('التقييم ما يتعدّلش'); continue; } ok.push(o); continue; }
      if (o.c === 'wa') { // تصريح الزيارة للزائر بس، ومحدود
        const ph = digits(o.v.to), w = waHits.get(bed) || { n: 0, t: Date.now() }; if (Date.now() - w.t > 36e5) { w.n = 0; w.t = Date.now(); }
        if (o.v.kind !== 'booking' || !/^تصريح زيارة/.test(String(o.v.text || '')) || ph.length < 9 || item('wa', o.id)) { why.add('رسالة مش مسموحة من التابلت'); continue; }
        if (++w.n > 6) { why.add('تصاريح زيارة كثيرة — استنى شوية'); waHits.set(bed, w); continue; }
        waHits.set(bed, w); ok.push(o); continue;
      }
      why.add('مش مسموح من التابلت: ' + o.c);
    }
    return { ok, why: [...why] };
  }
  const API_OK = new Set(['/api/state', '/api/patch', '/api/events', '/api/changes', '/api/me', '/api/logout']);
  return { state, filterOps, guard, API_OK, mrnOf };
};
