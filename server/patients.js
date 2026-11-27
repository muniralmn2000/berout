/* دخول المريض لتطبيق المستشفى — برقم الملف + رمز سري (6 أرقام) يعطيه الاستقبال
   الأمان: السيرفر يبعت للمريض ملفه هو وعيلته بس (نفس رقم الهاتف)، ويقبل منه تعديلات محدودة:
   حجز، طلب إسعاف، استشارة، زيارة منزلية، تقييم، تجديد دواء، طلب دفع على فاتورته — وكلها لملفه هو بس */
'use strict';
const crypto = require('crypto');
module.exports = function (ctx) {
  const { db, hashPw, audit, HD, kv } = ctx;
  db.exec('CREATE TABLE IF NOT EXISTS patient_pins(mrn TEXT PRIMARY KEY, salt TEXT, hash TEXT, created INTEGER, by TEXT, fails INTEGER DEFAULT 0, locked_until INTEGER DEFAULT 0, last_login INTEGER)');
  try { db.exec('ALTER TABLE users ADD COLUMN patient_mrn TEXT'); } catch (e) {}
  // البيانات اللي المريض يشوفها (سجلاته هو بس، بحقل mrn)
  const READ = ['bookings', 'orders', 'rx', 'invoices', 'tele', 'homecare', 'care', 'vax', 'fu', 'refills', 'medcerts', 'sos', 'feedback', 'visits', 'dialysis', 'checkups', 'refs', 'pt', 'claims', 'preauth'];
  // اللي يقدر يضيفه (لملفه هو)
  const WRITE = ['bookings', 'sos', 'feedback', 'tele', 'homecare', 'care', 'refills', 'fu', 'visits'];
  const KV_READ = ['seeded', 'alert', 'units'];
  const digits = s => String(s || '').replace(/\D/g, '').replace(/^(00)?218/, '0');
  const guests = () => kv('guests') || {}, pedit = () => kv('pedit') || {};
  function person(mrn) { const g = guests()[mrn], p = (HD.PATIENTS || []).find(x => x.mrn === mrn); const b = g || p; return b ? Object.assign({}, b, pedit()[mrn] || {}, { mrn }) : null; }
  /* العيلة: نفس رقم الهاتف (الأم تشوف ملفات أولادها) */
  function family(mrn) {
    const me = person(mrn); if (!me) return new Set([mrn]);
    const ph = digits(me.phone), out = new Set([mrn]); if (ph.length < 9) return out;
    const G = guests(), P = pedit();
    for (const [k, g] of Object.entries(G)) if (digits((P[k] || {}).phone || g.phone) === ph) out.add(k);
    for (const p of HD.PATIENTS || []) if (digits((P[p.mrn] || {}).phone || p.phone) === ph) out.add(p.mrn);
    return out;
  }
  /* الاستقبال يطلّع رمز جديد (القديم يبطل) */
  function issue(mrn, by) {
    const p = person(String(mrn)); if (!p) return { error: 'الملف مش موجود' };
    const pin = String(crypto.randomInt(0, 1e6)).padStart(6, '0'), salt = crypto.randomBytes(16).toString('hex');
    db.prepare('INSERT INTO patient_pins(mrn,salt,hash,created,by,fails,locked_until) VALUES(?,?,?,?,?,0,0) ON CONFLICT(mrn) DO UPDATE SET salt=excluded.salt, hash=excluded.hash, created=excluded.created, by=excluded.by, fails=0, locked_until=0').run(p.mrn, salt, hashPw(pin, salt), Date.now(), by.username);
    const u = db.prepare('SELECT id FROM users WHERE patient_mrn=?').get(p.mrn); if (u) db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id); // الرمز الجديد يطلّع أي جهاز قديم
    audit(by, 'patient-pin', 'patients', p.mrn);
    return { ok: true, pin, mrn: p.mrn, name: p.name, phone: p.phone || '' };
  }
  /* دخول المريض: 5 محاولات غلط ← قفل ربع ساعة */
  function login(mrn, pin) {
    mrn = String(mrn || '').trim(); const r = db.prepare('SELECT * FROM patient_pins WHERE mrn=?').get(mrn);
    if (!r) return { error: 'رقم الملف أو الرمز غلط — الرمز تاخذه من الاستقبال' };
    if (r.locked_until > Date.now()) return { error: 'محاولات كثيرة — جرّب بعد ' + Math.ceil((r.locked_until - Date.now()) / 60000) + ' دقيقة' };
    if (hashPw(String(pin || '').trim(), r.salt) !== r.hash) { const f = r.fails + 1; db.prepare('UPDATE patient_pins SET fails=?, locked_until=? WHERE mrn=?').run(f >= 5 ? 0 : f, f >= 5 ? Date.now() + 15 * 6e4 : 0, mrn); return { error: 'رقم الملف أو الرمز غلط' }; }
    db.prepare('UPDATE patient_pins SET fails=0, last_login=? WHERE mrn=?').run(Date.now(), mrn);
    const p = person(mrn) || { name: 'مريض' }, un = 'p' + mrn.toLowerCase().replace(/[^a-z0-9]/g, '');
    let u = db.prepare('SELECT * FROM users WHERE patient_mrn=?').get(mrn);
    if (!u) { const salt = crypto.randomBytes(16).toString('hex'); db.prepare("INSERT INTO users(username,name,unit,grp,pages,home,admin,salt,pass,must_change,active,created,pages_locked,patient_mrn) VALUES(?,?,'patient','المرضى',?,'patient.html',0,?,?,0,1,?,1,?)").run(un, p.name, JSON.stringify(['patient.html']), salt, hashPw(crypto.randomBytes(24).toString('hex'), salt), Date.now(), mrn); u = db.prepare('SELECT * FROM users WHERE patient_mrn=?').get(mrn); }
    if (!u.active) return { error: 'الحساب موقوف — راجع الاستقبال' };
    return { ok: true, user: u };
  }
  const mine = (fam, v) => v && typeof v === 'object' && fam.has(String(v.mrn || ''));
  const subset = (obj, fam) => Object.fromEntries(Object.entries(obj || {}).filter(([k]) => fam.has(k)));
  function state(mrn) {
    const fam = family(mrn), d = {};
    for (const k of KV_READ) { const v = kv(k); if (v != null) d[k] = v; }
    d.guests = subset(guests(), fam); d.pedit = subset(pedit(), fam);
    const ph = READ.map(() => '?').join(',');
    for (const r of db.prepare(`SELECT coll, v FROM items WHERE coll IN (${ph}) ORDER BY coll, seq`).all(...READ)) { const v = JSON.parse(r.v); if (mine(fam, v)) (d[r.coll] || (d[r.coll] = [])).push(v); }
    return d;
  }
  /* البث اللحظي: المريض يوصله اللي يخصه بس */
  function filterOps(mrn, ops) {
    const fam = family(mrn);
    return ops.map(o => {
      if (o.op === 'set' && (o.c === 'guests' || o.c === 'pedit')) return Object.assign({}, o, { v: subset(o.v, fam) });
      if (o.op === 'set' && KV_READ.includes(o.c)) return o;
      if (o.op === 'put' && READ.includes(o.c) && mine(fam, o.v)) return o;
      return null;
    }).filter(Boolean);
  }
  /* اللي يكتبه المريض: إضافات لملفه بس — وطلب دفع على فاتورته (من غير ما يغيّر شي ثاني فيها) */
  function guard(me, ops) {
    const fam = family(me.patient_mrn), ok = [], why = new Set(), me0 = person(me.patient_mrn) || {};
    const ex = (c, id) => { const r = db.prepare('SELECT v FROM items WHERE coll=? AND id=?').get(c, String(id)); return r ? JSON.parse(r.v) : null; };
    const strip = v => { const x = Object.assign({}, v); delete x.payReq; return JSON.stringify(x); };
    for (const o of ops) {
      if (o.op !== 'put' || !o.v || typeof o.v !== 'object') { why.add('التطبيق ما يقدرش يمسح أو يبدّل قوائم'); continue; }
      if (o.c === 'events') { ok.push({ c: 'events', op: 'put', id: o.id, v: { id: o.v.id, at: Date.now(), icon: String(o.v.icon || 'smartphone').slice(0, 30), text: ('📱 ' + String(o.v.text || '')).slice(0, 300), tag: String(o.v.tag || '').slice(0, 20) } }); continue; }
      if (o.c === 'wa') { if (digits(o.v.to) === digits(me0.phone) && digits(me0.phone).length >= 9) ok.push(o); else why.add('رسالة لرقم مش رقمك'); continue; }
      if (o.c === 'invoices') { const e = ex('invoices', o.id); if (e && mine(fam, e) && strip(e) === strip(o.v)) ok.push(o); else why.add('الفواتير يعدّلها قسم الحسابات'); continue; }
      if (!WRITE.includes(o.c)) { why.add('مش مسموح من التطبيق: ' + o.c); continue; }
      const e = ex(o.c, o.id);
      if (!mine(fam, o.v) || (e && !mine(fam, e))) { why.add('ملف مش ملفك'); continue; }
      ok.push(o);
    }
    return { ok, why: [...why] };
  }
  const API_OK = new Set(['/api/state', '/api/patch', '/api/events', '/api/me', '/api/logout']);
  return { issue, login, state, filterOps, guard, family, API_OK, info: mrn => db.prepare('SELECT created, by, last_login FROM patient_pins WHERE mrn=?').get(String(mrn)) || null };
};
