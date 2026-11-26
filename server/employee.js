/* تطبيق الموظف داخل المنظومة: كل موظف يشوف ملفه، حضوره وغيابه، قسيمة راتبه، ويقدّم طلبات وشكاوي — وشؤون العاملين ترد
   الراتب يتحسب بنفس محرك الرواتب اللي تستخدمه شاشة الرواتب (js/hr.js) — باش الأرقام ديما متطابقة */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

module.exports = function (ctx) {
  const { db, WEB, HD, getKv, log, audit } = ctx;
  db.exec(`CREATE TABLE IF NOT EXISTS emp_requests(id INTEGER PRIMARY KEY, staff_id TEXT, user_id INTEGER, type TEXT, subject TEXT, text TEXT, d_from TEXT, d_to TEXT, amount REAL, status TEXT DEFAULT 'new', reply TEXT, replied_by TEXT, replied_at INTEGER, at INTEGER);
  CREATE INDEX IF NOT EXISTS er_staff ON emp_requests(staff_id, at);`);
  const TYPES = { complaint: 'شكوى', leave: 'طلب إجازة', advance: 'طلب سلفة', salary: 'استفسار عن الراتب', certificate: 'طلب شهادة عمل', other: 'طلب آخر' };
  const STATUS = { new: 'جديد', review: 'قيد المراجعة', approved: 'مقبول', rejected: 'مرفوض', done: 'تم' };

  /* محرك الرواتب نفسه (js/hr.js) يشتغل هنا في بيئة معزولة */
  const dk = (t = Date.now()) => { const x = new Date(t); return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; };
  let HR = null;
  function engine() {
    if (HR) return HR;
    const sb = { window: {}, HD, AB: { todayKey: dk }, console };
    vm.createContext(sb); vm.runInContext(fs.readFileSync(path.join(WEB, 'js', 'hr.js'), 'utf8'), sb);
    return (HR = sb.window.HR);
  }
  const staff = id => (HD.STAFF || []).find(s => s.id === id);
  function payslip(id) {
    const S = staff(id); if (!S) return null;
    // seeded: في التشغيل الفعلي المحرك يحسب من البيانات الحقيقية بس (نفس شاشة الرواتب)
    const d = { att: getKv('att') || {}, payroll: getKv('payroll') || {}, attReal: getKv('attReal'), seeded: getKv('seeded') };
    const p = engine().pay(S, d), M = p.M;
    return { month: engine().monthName(), base: S.base, earn: p.earn, ded: p.ded, gross: p.gross, dsum: p.dsum, net: p.net, bank: S.bank || '', iban: S.iban || '',
      days: { present: M.present, absent: M.absent, late: M.lateDays, lateMin: M.lateMin, earlyMin: M.earlyMin || 0, ot: M.ot, leave: M.leave, excused: M.excused || 0, nodata: M.nodata || 0, real: !!M.real } };
  }
  function profile(id) {
    const S = staff(id); if (!S) return null;
    return { id: S.id, name: S.name, title: S.title, dept: S.dept, role: S.role, phone: S.phone, badge: S.badge, shift: S.shift, female: !!S.female, lic: S.lic || null, joined: S.joined || null };
  }

  /* ===== الطلبات والشكاوي ===== */
  const clean = (s, n) => String(s || '').trim().slice(0, n);
  function create(u, b) {
    const type = TYPES[b.type] ? b.type : 'other', subject = clean(b.subject, 120) || TYPES[type], text = clean(b.text, 2000);
    if (!text && type !== 'certificate') return { error: 'اكتب التفاصيل' };
    const okDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? s : null;
    const from = type === 'leave' ? okDate(b.from) : null, to = type === 'leave' ? okDate(b.to) : null;
    if (type === 'leave' && (!from || !to || to < from)) return { error: 'حدد تاريخ بداية ونهاية الإجازة' };
    const amount = type === 'advance' ? Math.max(0, Math.min(100000, +b.amount || 0)) : null;
    if (type === 'advance' && !amount) return { error: 'حدد مبلغ السلفة' };
    const r = db.prepare('INSERT INTO emp_requests(staff_id,user_id,type,subject,text,d_from,d_to,amount,status,at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(u.staff_id, u.id, type, subject, text, from, to, amount, 'new', Date.now());
    const S = staff(u.staff_id) || {};
    log(type === 'complaint' ? 'message-square-warning' : 'inbox', `${TYPES[type]} جديد من ${S.name || u.name}: ${subject}`, 'hr');
    return { ok: true, id: r.lastInsertRowid };
  }
  const fmt = r => Object.assign(r, { typeName: TYPES[r.type], statusName: STATUS[r.status], name: (staff(r.staff_id) || {}).name || r.staff_id, dept: (staff(r.staff_id) || {}).dept || '' });
  const mine = u => db.prepare('SELECT * FROM emp_requests WHERE staff_id=? ORDER BY id DESC LIMIT 100').all(u.staff_id).map(fmt);
  const all = q => db.prepare(`SELECT * FROM emp_requests ${q.open === '1' ? "WHERE status IN ('new','review')" : ''} ORDER BY (status IN ('new','review')) DESC, id DESC LIMIT 300`).all().map(fmt);
  function answer(b, by) {
    const r = db.prepare('SELECT * FROM emp_requests WHERE id=?').get(+b.id); if (!r) return { error: 'الطلب مش موجود' };
    const st = STATUS[b.status] ? b.status : r.status;
    db.prepare('UPDATE emp_requests SET status=?, reply=?, replied_by=?, replied_at=? WHERE id=?').run(st, clean(b.reply, 1000) || r.reply, by.name || by.username, Date.now(), r.id);
    audit(by, 'emp-request', 'hr', `${TYPES[r.type]} #${r.id} ← ${STATUS[st]}`);
    // طلب إجازة اتقبل (أو اتلغى/اترفض بعد القبول): أيامه تنزل "إجازة" في الحضور والرواتب بدل غياب — أو تتشال
    const OK = ['approved', 'done'];
    if (r.type === 'leave' && OK.includes(st) !== OK.includes(r.status)) {
      const S = staff(r.staff_id) || {};
      try { const P = ctx.PRES || require('./presence.js').current; if (P) { P.refresh([r.staff_id]); P.publishDuty(); } } catch (e) { console.error('leave refresh', e.message); }
      log(OK.includes(st) ? 'calendar-check' : 'calendar-x', OK.includes(st) ? `إجازة معتمدة: ${S.name || r.staff_id} من ${r.d_from} لين ${r.d_to} — ما تتحسبش غياب` : `إلغاء إجازة: ${S.name || r.staff_id} (${r.d_from} — ${r.d_to})`, 'hr');
    }
    return { ok: true };
  }
  /* رصيد الإجازات السنوية: المستحق من الإعدادات (افتراضي 30 يوم) — المأخوذ = الإجازات المقبولة هذا العام */
  function leave(id) {
    const y = String(new Date().getFullYear()), cfg = (() => { const r = db.prepare("SELECT v FROM settings WHERE k='leave'").get(); return r ? JSON.parse(r.v) : { annual: 30 }; })();
    const days = r => { if (!r.d_from || !r.d_to) return 0; return Math.round((new Date(r.d_to) - new Date(r.d_from)) / 864e5) + 1; };
    const rows = db.prepare("SELECT * FROM emp_requests WHERE staff_id=? AND type='leave' AND d_from LIKE ?").all(id, y + '%');
    const used = rows.filter(r => r.status === 'approved' || r.status === 'done').reduce((s, r) => s + days(r), 0), pending = rows.filter(r => r.status === 'new' || r.status === 'review').reduce((s, r) => s + days(r), 0);
    return { annual: cfg.annual || 30, used, pending, left: Math.max(0, (cfg.annual || 30) - used) };
  }
  /* الإشعارات: ردود شؤون العاملين على طلباته (آخر 30 يوم) */
  const notices = id => db.prepare('SELECT id, type, subject, status, reply, replied_by, replied_at FROM emp_requests WHERE staff_id=? AND replied_at > ? ORDER BY replied_at DESC LIMIT 10').all(id, Date.now() - 30 * 864e5).map(r => Object.assign(r, { typeName: TYPES[r.type], statusName: STATUS[r.status] }));
  const openCount = () => db.prepare("SELECT COUNT(*) n FROM emp_requests WHERE status IN ('new','review')").get().n;
  return { payslip, profile, create, mine, all, answer, openCount, leave, notices, TYPES, STATUS };
};
