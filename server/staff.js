/* سجل الموظفين الحقيقي — شؤون العاملين تدخّل الموظفين والأطباء (أو تستوردهم من إكسل)
   لما يتفعّل، القائمة الحقيقية تاخذ مكان الأسماء التجريبية في كل المنظومة:
   الرواتب، الحضور والبصمة، تطبيق الموظف، الحجز عند الأطباء، تنبيهات الرخص */
'use strict';
module.exports = function (ctx) {
  const { db, HD, meta, audit } = ctx;
  db.exec('CREATE TABLE IF NOT EXISTS staff_list(id TEXT PRIMARY KEY, v TEXT, active INTEGER DEFAULT 1, updated INTEGER)');
  const DEMO = { staff: HD.STAFF.slice(), doctors: HD.DOCTORS.slice() };
  const ROLES = { doctor: 'طبيب', nurse: 'تمريض', lab: 'مختبر وأشعة', pharm: 'صيدلية', recep: 'استقبال', cash: 'مالية وخزينة', er: 'إسعاف', support: 'خدمات مساندة', admin: 'إدارة' };
  const ROLE_AR = Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [v, k]).concat([['طبيبة', 'doctor'], ['ممرض', 'nurse'], ['ممرضة', 'nurse'], ['مختبر', 'lab'], ['أشعة', 'lab'], ['صيدلي', 'pharm'], ['محاسب', 'cash'], ['مسعف', 'er'], ['عامل', 'support'], ['إداري', 'admin']]));
  const SHIFTS = ['صباح', 'مساء', 'تناوب'];
  const CLINIC = (HD.DEPTS || []).map(d => d[0]);
  const num = (v, d = 0) => { const n = parseFloat(String(v == null ? '' : v).replace(/[^\d.]/g, '')); return isNaN(n) ? d : n; };
  const str = (v, n = 80) => String(v == null ? '' : v).trim().slice(0, n);
  const isReal = () => meta('staff_real') === '1';

  /* تنظيف سجل واحد — يرجّع { v } أو { error } */
  function clean(x, prev) {
    const v = Object.assign({}, prev || {});
    const name = str(x.name); if (!name) return { error: 'الاسم ناقص' };
    v.name = name;
    v.dept = str(x.dept) || v.dept || '';
    const role = ROLES[x.role] ? x.role : ROLE_AR[str(x.role)] || v.role || 'support'; v.role = role;
    v.title = str(x.title) || v.title || (role === 'doctor' ? 'طبيب' : ROLES[role]);
    v.base = num(x.base, v.base || 0); v.risk = num(x.risk, v.risk || 0);
    v.shift = SHIFTS.includes(str(x.shift)) ? str(x.shift) : v.shift || 'صباح';
    v.female = x.female === true || x.female === 1 || /^(أنثى|انثى|f|female|1|نعم)$/i.test(str(x.female)) || (x.female === undefined && !!v.female);
    v.phone = str(x.phone, 20).replace(/[^\d+]/g, '') || v.phone || '';
    v.bank = str(x.bank) || v.bank || ''; v.iban = str(x.iban, 34).replace(/\s/g, '') || v.iban || '';
    v.nid = str(x.nid, 20) || v.nid || '';
    const le = str(x.licExp, 10); v.licExp = /^\d{4}-\d{2}-\d{2}$/.test(le) ? le : (x.licExp === '' ? '' : v.licExp || '');
    v.hired = num(x.hired, v.hired || new Date().getFullYear());
    if (role === 'doctor') {
      const dp = str(x.clinic, 10); v.clinic = CLINIC.includes(dp) ? dp : v.clinic || '';
      v.fee = num(x.fee, v.fee || 0); v.room = str(x.room, 10) || v.room || '';
      v.pct = num(x.pct, v.pct == null ? 60 : v.pct);
      v.days = Array.isArray(x.days) ? x.days.map(Number).filter(n => n >= 0 && n <= 6) : v.days || [0, 1, 2, 3, 4];
      v.hours = Array.isArray(x.hours) && x.hours.length === 2 ? x.hours.map(Number) : v.hours || [9, 14];
      v.yrs = num(x.yrs, v.yrs || 0);
      v.ward = x.ward === true || x.ward === 1 || x.ward === '1' || (x.ward === undefined && !!v.ward);
    }
    return { v };
  }
  const all = () => db.prepare('SELECT id, v, active FROM staff_list ORDER BY id').all().map(r => Object.assign(JSON.parse(r.v), { id: r.id, active: !!r.active }));
  const nextId = () => { const ids = db.prepare('SELECT id FROM staff_list').all().map(r => +r.id.slice(1) || 0); return 'E' + String((ids.length ? Math.max(...ids) : 0) + 1).padStart(3, '0'); };
  const nextDoc = () => { const ds = all().map(s => +(s.doc || '').slice(1) || 0); return 'D' + String((ds.length ? Math.max(0, ...ds) : 0) + 1).padStart(2, '0'); };
  const put = (id, v, active = true) => db.prepare('INSERT INTO staff_list(id,v,active,updated) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET v=excluded.v, active=excluded.active, updated=excluded.updated').run(id, JSON.stringify(v), active ? 1 : 0, Date.now());

  /* شكل الموظف اللي تفهمه بقية المنظومة (نفس شكل HD.STAFF) */
  const monthsLeft = d => { if (!d) return 0; const m = (new Date(d + 'T12:00:00') - Date.now()) / (30.4 * 864e5); return Math.max(1, Math.ceil(m)); };
  function toStaff(s) {
    const dn = s.role === 'doctor' && s.clinic ? 'الأطباء — ' + ((HD.dept && HD.dept(s.clinic).name) || '') : s.dept;
    return { id: s.id, name: s.name, dept: dn || s.dept || '—', role: s.role, title: s.title, base: s.base, risk: s.risk, shift: s.shift, female: !!s.female, phone: s.phone, badge: 'HSP-' + s.id, lic: monthsLeft(s.licExp), licExp: s.licExp || '', bank: s.bank, iban: s.iban, hired: s.hired, nid: s.nid, doc: s.doc || undefined, real: true };
  }
  function toDoctor(s) {
    const full = /^د\.?\s/.test(s.name) ? s.name.replace(/^د\.?\s*/, 'د. ') : 'د. ' + s.name, first = full.replace('د. ', '').split(/\s+/)[0];
    return { id: s.doc, name: 'د. ' + first, full, dept: s.clinic, title: s.title, fee: s.fee, room: s.room || '—', days: s.days, hours: s.hours, pct: s.pct, rating: 5, yrs: s.yrs, staff: s.id, real: true, ward: !!s.ward };
  }
  /* تطبيق القائمة على المنظومة (في نفس المصفوفة باش كل الدوال القديمة تشوفها) */
  let PAY = null;
  function build() {
    if (!isReal()) { HD.STAFF.splice(0, HD.STAFF.length, ...DEMO.staff); HD.DOCTORS.splice(0, HD.DOCTORS.length, ...DEMO.doctors); PAY = null; return; }
    const L = all().filter(s => s.active), st = L.map(toStaff), docs = L.filter(s => s.role === 'doctor' && s.clinic && s.doc).map(toDoctor);
    HD.STAFF.splice(0, HD.STAFF.length, ...st);
    if (docs.length) HD.DOCTORS.splice(0, HD.DOCTORS.length, ...docs); else HD.DOCTORS.splice(0, HD.DOCTORS.length, ...DEMO.doctors);
    PAY = { staff: st, doctors: docs.length ? docs : null };
  }
  /* اللي يتحقن في js/data.js لكل متصفح — الراتب والحساب المصرفي بس لشؤون العاملين والمالية */
  function payload(full) {
    if (!PAY) return null;
    return { staff: full ? PAY.staff : PAY.staff.map(s => Object.assign({}, s, { base: 0, risk: 0, iban: '', bank: '', nid: '' })), doctors: PAY.doctors };
  }

  function save(b, me) {
    const id = b.id && /^E\d{3,5}$/.test(b.id) ? b.id : null, prev = id ? all().find(s => s.id === id) : null;
    const r = clean(b, prev); if (r.error) return { error: r.error };
    const nid = id || nextId();
    if (r.v.role === 'doctor' && !r.v.doc) r.v.doc = nextDoc();
    put(nid, r.v, b.active !== false);
    audit(me, prev ? 'staff-edit' : 'staff-add', 'staff', nid + ' ' + r.v.name);
    build(); return { ok: true, id: nid };
  }
  function setActive(id, on, me) { const s = all().find(x => x.id === id); if (!s) return { error: 'مش موجود' }; const { active, ...v } = s; delete v.id; put(id, v, on); audit(me, on ? 'staff-on' : 'staff-off', 'staff', id + ' ' + s.name); build(); return { ok: true }; }
  /* استيراد: صفوف من إكسل (لصق أو CSV) — replace = تمسح القائمة الحالية وتبدا من جديد */
  function importRows(rows, replace, me) {
    const errs = [], ok = [];
    if (replace) db.exec('DELETE FROM staff_list');
    const ex = all(), byKey = new Map(ex.map(s => [(s.nid || s.name).trim(), s]));
    rows.forEach((x, i) => {
      if (!x || !str(x.name)) return;
      const prev = byKey.get(str(x.nid) || str(x.name)) || (x.id && ex.find(s => s.id === x.id));
      const r = clean(x, prev); if (r.error) return errs.push('سطر ' + (i + 2) + ': ' + r.error);
      let id = prev ? prev.id : (x.id && /^E\d{3,5}$/.test(x.id) && !ex.some(s => s.id === x.id) ? x.id : nextId());
      if (r.v.role === 'doctor' && !r.v.doc) r.v.doc = nextDoc();
      put(id, r.v, true); ok.push(id);
    });
    audit(me, 'staff-import', 'staff', ok.length + (replace ? ' (جديدة)' : ''));
    build(); return { ok: true, n: ok.length, errs: errs.slice(0, 30) };
  }
  /* تفعيل القائمة الحقيقية (أو الرجوع للتجريبية قبل التشغيل الفعلي) */
  function activate(on, me) {
    if (on && !all().some(s => s.active)) return { error: 'القائمة فاضية — دخّل الموظفين الأول' };
    meta('staff_real', on ? '1' : '0'); audit(me, on ? 'staff-real-on' : 'staff-real-off', 'staff', ''); build(); return { ok: true };
  }
  function info() { const L = all(); return { real: isReal(), list: L, roles: ROLES, shifts: SHIFTS, clinics: (HD.DEPTS || []).map(d => [d[0], d[1]]), demoCount: DEMO.staff.length, doctors: L.filter(s => s.role === 'doctor').length }; }
  build();
  return { info, save, setActive, importRows, activate, payload, build, isReal };
};
