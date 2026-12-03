/* تطبيق الموظف داخل المنظومة: كل موظف يشوف ملفه، حضوره وغيابه، قسيمة راتبه، ويقدّم طلبات وشكاوي — وشؤون العاملين ترد
   الراتب يتحسب بنفس محرك الرواتب اللي تستخدمه شاشة الرواتب (js/hr.js) — باش الأرقام ديما متطابقة */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');

module.exports = function (ctx) {
  const { db, WEB, HD, getKv, log, audit } = ctx;
  db.exec(`CREATE TABLE IF NOT EXISTS emp_requests(id INTEGER PRIMARY KEY, staff_id TEXT, user_id INTEGER, type TEXT, subject TEXT, text TEXT, d_from TEXT, d_to TEXT, amount REAL, status TEXT DEFAULT 'new', reply TEXT, replied_by TEXT, replied_at INTEGER, at INTEGER);
  CREATE INDEX IF NOT EXISTS er_staff ON emp_requests(staff_id, at);`);
  try { db.exec('ALTER TABLE emp_requests ADD COLUMN ltype TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE emp_requests ADD COLUMN with_id TEXT'); } catch (e) {} // تبديل مناوبة: الزميل
  const LTYPES = { annual: 'إجازة سنوية', sick: 'إجازة مرضية', unpaid: 'إجازة بدون راتب', maternity: 'إجازة أمومة', emergency: 'إجازة طارئة' };
  const TYPES = { complaint: 'شكوى', leave: 'طلب إجازة', advance: 'طلب سلفة', swap: 'تبديل مناوبة', salary: 'استفسار عن الراتب', certificate: 'طلب شهادة عمل', other: 'طلب آخر' };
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
    const d = { att: getKv('att') || {}, payroll: getKv('payroll') || {}, attReal: getKv('attReal'), seeded: getKv('seeded'), loans: getKv('loans') || {}, payx: getKv('payx') || {}, payrules: getKv('payrules') || {} };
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
    const type = TYPES[b.type] ? b.type : 'other', ltype = type === 'leave' ? (LTYPES[b.ltype] ? b.ltype : 'annual') : null, subject = clean(b.subject, 120) || (ltype ? LTYPES[ltype] : TYPES[type]), text = clean(b.text, 2000);
    if (!text && type !== 'certificate' && type !== 'leave' && type !== 'swap') return { error: 'اكتب التفاصيل' };
    const okDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? s : null;
    const from = type === 'leave' ? okDate(b.from) : null, to = type === 'leave' ? okDate(b.to) : null;
    if (type === 'leave' && (!from || !to || to < from)) return { error: 'حدد تاريخ بداية ونهاية الإجازة' };
    const amount = type === 'advance' ? Math.max(0, Math.min(100000, +b.amount || 0)) : null;
    let withId = null, swapDay = null;
    if (type === 'swap') { withId = staff(String(b.with || '')) ? String(b.with) : null; swapDay = okDate(b.day); if (!withId || withId === u.staff_id) return { error: 'اختار الزميل اللي تبدّل معاه' }; if (!swapDay) return { error: 'اختار يوم المناوبة' }; }
    if (type === 'advance' && !amount) return { error: 'حدد مبلغ السلفة' };
    const subj = type === 'swap' ? 'تبديل مناوبة ' + swapDay + ' مع ' + ((staff(withId) || {}).name || withId) : subject;
    const r = db.prepare('INSERT INTO emp_requests(staff_id,user_id,type,subject,text,d_from,d_to,amount,status,at,ltype,with_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(u.staff_id, u.id, type, subj, text, type === 'swap' ? swapDay : from, type === 'swap' ? swapDay : to, amount, 'new', Date.now(), ltype, withId);
    const S = staff(u.staff_id) || {};
    log(type === 'complaint' ? 'message-square-warning' : 'inbox', `${TYPES[type]} جديد من ${S.name || u.name}: ${subject}`, 'hr');
    return { ok: true, id: r.lastInsertRowid };
  }
  const fmt = r => Object.assign(r, { ltypeName: r.ltype ? LTYPES[r.ltype] : '', typeName: r.type === 'leave' && r.ltype ? LTYPES[r.ltype] : TYPES[r.type], statusName: STATUS[r.status], name: (staff(r.staff_id) || {}).name || r.staff_id, dept: (staff(r.staff_id) || {}).dept || '' });
  const mine = u => db.prepare('SELECT * FROM emp_requests WHERE staff_id=? ORDER BY id DESC LIMIT 100').all(u.staff_id).map(fmt);
  const all = q => db.prepare(`SELECT * FROM emp_requests ${q.open === '1' ? "WHERE status IN ('new','review')" : ''} ORDER BY (status IN ('new','review')) DESC, id DESC LIMIT 300`).all().map(fmt);
  function answer(b, by) {
    const r = db.prepare('SELECT * FROM emp_requests WHERE id=?').get(+b.id); if (!r) return { error: 'الطلب مش موجود' };
    const st = STATUS[b.status] ? b.status : r.status;
    db.prepare('UPDATE emp_requests SET status=?, reply=?, replied_by=?, replied_at=? WHERE id=?').run(st, clean(b.reply, 1000) || r.reply, by.name || by.username, Date.now(), r.id);
    audit(by, 'emp-request', 'hr', `${TYPES[r.type]} #${r.id} ← ${STATUS[st]}`);
    // طلب إجازة اتقبل (أو اتلغى/اترفض بعد القبول): أيامه تنزل "إجازة" في الحضور والرواتب بدل غياب — أو تتشال
    const OK = ['approved', 'done'];
    if (r.type === 'advance' && r.amount && OK.includes(st) !== OK.includes(r.status) && ctx.ops) {
      const L = getKv('loans') || {}, id = 'RQ' + r.id, list = (L[r.staff_id] || []).filter(x => x.id !== id), x = new Date();
      if (OK.includes(st)) { const n = Math.max(1, Math.min(24, +b.months || 3)), nx = b.start === 'this' ? x : new Date(x.getFullYear(), x.getMonth() + 1, 1);
        list.push({ id, amount: +r.amount, months: n, start: nx.getFullYear() + '-' + (nx.getMonth() + 1), note: r.subject || 'سلفة', by: by.name || by.username, at: Date.now() }); }
      L[r.staff_id] = list; ctx.ops([{ c: 'loans', op: 'set', v: L }]);
      log('hand-coins', OK.includes(st) ? `سلفة ${r.amount} د.ل لـ ${(staff(r.staff_id) || {}).name || r.staff_id} — تنخصم على ${Math.max(1, Math.min(24, +b.months || 3))} أشهر` : `إلغاء سلفة ${(staff(r.staff_id) || {}).name || r.staff_id}`, 'hr');
    }
    // تبديل مناوبة اتقبل: المناوبتين يتبدلوا في جدول المناوبات، والاثنين يوصلهم إشعار
    if (r.type === 'swap' && OK.includes(st) && !OK.includes(r.status) && r.with_id && ctx.PRES && ctx.PRES.swap) {
      const x = ctx.PRES.swap(r.staff_id, r.with_id, r.d_from, by);
      if (!x.error) { const A = (staff(r.staff_id) || {}).name || r.staff_id, Bn = (staff(r.with_id) || {}).name || r.with_id; msgSend('hr', by.name || 'شؤون العاملين', r.with_id, `مناوبتك يوم ${r.d_from} اتبدلت مع ${A} 🔄`, true, 'notice'); log('repeat', `تبديل مناوبة ${r.d_from}: ${A} ↔ ${Bn}`, 'hr'); }
    }
    if (r.type === 'leave' && OK.includes(st) !== OK.includes(r.status)) {
      const S = staff(r.staff_id) || {};
      try { const P = ctx.PRES || require('./presence.js').current; if (P) { P.refresh([r.staff_id]); P.publishDuty(); } } catch (e) { console.error('leave refresh', e.message); }
      log(OK.includes(st) ? 'calendar-check' : 'calendar-x', OK.includes(st) ? `إجازة معتمدة: ${S.name || r.staff_id} من ${r.d_from} لين ${r.d_to} — ما تتحسبش غياب` : `إلغاء إجازة: ${S.name || r.staff_id} (${r.d_from} — ${r.d_to})`, 'hr');
    }
    return { ok: true };
  }
  /* رصيد الإجازات السنوية: المستحق من الإعدادات (افتراضي 30 يوم) — المأخوذ = الإجازات المقبولة هذا العام */
  function leave(id) {
    const y = String(new Date().getFullYear()), PR = getKv('payrules') || {}, cfg = (() => { if (+PR.annualLeave > 0) return { annual: +PR.annualLeave }; const r = db.prepare("SELECT v FROM settings WHERE k='leave'").get(); return r ? JSON.parse(r.v) : { annual: 30 }; })();
    const days = r => { if (!r.d_from || !r.d_to) return 0; return Math.round((new Date(r.d_to) - new Date(r.d_from)) / 864e5) + 1; };
    const rows = db.prepare("SELECT * FROM emp_requests WHERE staff_id=? AND type='leave' AND d_from LIKE ? AND (ltype IS NULL OR ltype IN ('annual','emergency'))").all(id, y + '%');
    const used = rows.filter(r => r.status === 'approved' || r.status === 'done').reduce((s, r) => s + days(r), 0), pending = rows.filter(r => r.status === 'new' || r.status === 'review').reduce((s, r) => s + days(r), 0);
    return { annual: cfg.annual || 30, used, pending, left: Math.max(0, (cfg.annual || 30) - used) };
  }
  /* الإشعارات: ردود شؤون العاملين على طلباته (آخر 30 يوم) */
  const notices = id => db.prepare('SELECT id, type, subject, status, reply, replied_by, replied_at FROM emp_requests WHERE staff_id=? AND replied_at > ? ORDER BY replied_at DESC LIMIT 10').all(id, Date.now() - 30 * 864e5).map(r => Object.assign(r, { typeName: TYPES[r.type], statusName: STATUS[r.status] }));
  const openCount = () => db.prepare("SELECT COUNT(*) n FROM emp_requests WHERE status IN ('new','review')").get().n;

  /* ===== الراتب نزل؟ حالة دورة الرواتب للشهر هذا (نفس مراحل شاشة الرواتب) ===== */
  const PSTEP = { draft: 'لسه يتحضّر', reviewed: 'راجعه المحاسب', approved: 'اعتمده المدير', paid: 'نزل في حسابك المصرفي', sent: 'نزل في حسابك المصرفي' };
  function salary() {
    const P = getKv('payroll') || {}, x = new Date(), MK = x.getFullYear() + '-' + (x.getMonth() + 1);
    const st = P.month === MK ? (P.status || 'draft') : 'draft', lg = P.log || {};
    return { status: st, label: PSTEP[st] || st, paid: st === 'paid' || st === 'sent', at: st === 'draft' ? null : ((lg.paid || lg.sent || lg[st] || {}).at || null) };
  }

  /* ===== مواعيدي: الاجتماعات المدعو ليها، وللأطباء: العيادة والعمليات — أسبوعين لقدّام ===== */
  const items = c => db.prepare('SELECT v FROM items WHERE coll=?').all(c).map(r => { try { return JSON.parse(r.v); } catch (e) { return null; } }).filter(Boolean);
  const docOf = id => { const S = staff(id) || {}; return S.doc || ((HD.DOCTORS || []).find(D => D.staff === id) || {}).id || null; };
  function agenda(id) {
    const now = Date.now(), d0 = new Date(); d0.setHours(0, 0, 0, 0); const start = d0.getTime(), until = start + 14 * 864e5, out = [];
    for (const m of items('meetings')) if (!m.cancelled && (m.who || []).includes(id) && m.at > now - 3 * 36e5 && m.at < until) out.push({ kind: 'meeting', at: m.at, title: 'اجتماع: ' + m.title, sub: [m.place, m.by ? 'من ' + m.by : ''].filter(Boolean).join(' • ') });
    const doc = docOf(id);
    if (doc) {
      const days = {};
      for (const b of items('bookings')) if (b.doctor === doc && b.at >= start && b.at < until && !['cancelled', 'canceled', 'noshow'].includes(b.status)) { const k = dk(b.at); (days[k] = days[k] || []).push(b); }
      for (const L of Object.values(days)) { L.sort((a, b) => a.at - b.at); const left = L.filter(b => b.status !== 'done').length; out.push({ kind: 'clinic', at: L[0].at, title: `العيادة — ${L.length} ${L.length === 1 ? 'مريض' : 'مرضى'}`, sub: left < L.length ? `خلص ${L.length - left} • باقي ${left}` : 'أول موعد ' + new Date(L[0].at).toTimeString().slice(0, 5) }); }
      for (let i = 0; i < 14; i++) { const t = start + i * 864e5; for (const o of getKv('ls:hosp.or.' + dk(t + 12 * 36e5)) || []) if (o.doc === doc && !o.off) out.push({ kind: 'or', at: t + o.s * 36e5, title: 'عملية: ' + (o.name || ''), sub: `غرفة ${String(o.room || '').split('-')[1] || o.room} • ${o.pat || ''}` }); }
    }
    return out.sort((a, b) => a.at - b.at).slice(0, 40);
  }

  /* ===== الرسائل: الموظف ↔ شؤون العاملين، والموظف ↔ زميله، وتعميمات من الإدارة للكل أو لقسم =====
     to_id: رقم الموظف (E012) • 'hr' = شؤون العاملين • 'all' = تعميم للكل • 'dept:<القسم>' = تعميم لقسم */
  db.exec(`CREATE TABLE IF NOT EXISTS emp_msgs(id INTEGER PRIMARY KEY, from_id TEXT, from_name TEXT, to_id TEXT, text TEXT, at INTEGER, read_at INTEGER);
  CREATE INDEX IF NOT EXISTS em_to ON emp_msgs(to_id, at); CREATE INDEX IF NOT EXISTS em_from ON emp_msgs(from_id, at);`);
  try { db.exec('ALTER TABLE emp_msgs ADD COLUMN kind TEXT'); } catch (e) {} // 'notice' = إشعار يطلع فوق في التطبيق
  const nameOf = id => id === 'hr' ? 'شؤون العاملين' : id === 'all' ? 'تعميم لكل الموظفين' : String(id).startsWith('dept:') ? 'تعميم — ' + String(id).slice(5) : ((staff(id) || {}).name || id);
  function msgSend(fromId, fromName, to, text, isHR, kind) {
    to = String(to || ''); text = clean(text, 2000); if (!text) return { error: 'اكتب الرسالة' };
    const okTo = to === 'hr' || !!staff(to) || (isHR && (to === 'all' || (to.startsWith('dept:') && (HD.STAFF || []).some(s => s.dept === to.slice(5)))));
    if (!okTo) return { error: 'المرسل إليه مش موجود' }; if (to === fromId) return { error: 'ما تقدرش تبعت لروحك' };
    const k = isHR && kind === 'notice' ? 'notice' : null;
    const r = db.prepare('INSERT INTO emp_msgs(from_id,from_name,to_id,text,at,kind) VALUES(?,?,?,?,?,?)').run(fromId, fromName, to, text, Date.now(), k);
    try { if (ctx.notify) ctx.notify(to, fromName, text, k); } catch (e) {} // إشعار على موبايل المرسل إليه
    if (to === 'hr') log('mail', `رسالة لشؤون العاملين من ${fromName}`, 'hr');
    if (to === 'all' || to.startsWith('dept:')) log('megaphone', `${nameOf(to)}: ${text.slice(0, 60)}`, 'hr');
    return { ok: true, id: r.lastInsertRowid };
  }
  const row = r => ({ id: r.id, from: r.from_id, fromName: r.from_name, to: r.to_id, text: r.text, at: r.at, read: !!r.read_at, kind: r.kind || '' });
  // كل محادثات الموظف: مجمّعة حسب الطرف الثاني (التعميمات محادثة وحدة)
  function threads(me, rows) {
    const T = {};
    for (const r of rows) {
      const bc = r.to_id === 'all' || String(r.to_id).startsWith('dept:'), other = bc ? r.to_id : (r.from_id === me ? r.to_id : r.from_id);
      const t = T[other] = T[other] || { with: other, name: nameOf(other), broadcast: bc, msgs: [], unread: 0 };
      t.msgs.push(row(r)); if (!bc && r.to_id === me && !r.read_at) t.unread++;
    }
    return Object.values(T).map(t => Object.assign(t, { last: t.msgs[t.msgs.length - 1] })).sort((a, b) => b.last.at - a.last.at);
  }
  function msgsFor(id) {
    const S = staff(id) || {};
    const rows = db.prepare("SELECT * FROM emp_msgs WHERE to_id=? OR from_id=? OR to_id='all' OR to_id=? ORDER BY id DESC LIMIT 500").all(id, id, 'dept:' + (S.dept || '')).reverse();
    return { threads: threads(id, rows), contacts: [{ id: 'hr', name: 'شؤون العاملين', dept: 'الإدارة' }].concat((HD.STAFF || []).filter(s => s.id !== id).map(s => ({ id: s.id, name: s.name, dept: s.dept || '', title: s.title || '' }))) };
  }
  function hrMsgs() {
    const rows = db.prepare("SELECT * FROM emp_msgs WHERE to_id='hr' OR from_id='hr' OR to_id='all' OR to_id LIKE 'dept:%' ORDER BY id DESC LIMIT 800").all().reverse();
    const depts = [...new Set((HD.STAFF || []).map(s => s.dept).filter(Boolean))];
    return { threads: threads('hr', rows), contacts: (HD.STAFF || []).map(s => ({ id: s.id, name: s.name, dept: s.dept || '', title: s.title || '' })), depts };
  }
  const msgRead = (me, other) => { db.prepare('UPDATE emp_msgs SET read_at=? WHERE to_id=? AND from_id=? AND read_at IS NULL').run(Date.now(), me, String(other || '')); return { ok: true }; };
  const unread = id => db.prepare('SELECT COUNT(*) n FROM emp_msgs WHERE to_id=? AND read_at IS NULL').get(id).n;
  // الإشعارات اللي لسه ما اتقراتش (الشخصية) + إشعارات التعميم آخر 7 أيام (التطبيق يخفيها على الجهاز بعد «تمام»)
  function alerts(id) { const S = staff(id) || {}; return db.prepare("SELECT * FROM emp_msgs WHERE kind='notice' AND ((to_id=? AND read_at IS NULL) OR ((to_id='all' OR to_id=?) AND at>?)) ORDER BY id DESC LIMIT 20").all(id, 'dept:' + (S.dept || ''), Date.now() - 7 * 864e5).map(row); }
  const alertDone = (id, mid) => { db.prepare('UPDATE emp_msgs SET read_at=? WHERE id=? AND to_id=? AND read_at IS NULL').run(Date.now(), +mid || 0, id); return { ok: true }; };
  // للوحة شؤون العاملين: محادثة موظف واحد
  function thread(id) { const rows = db.prepare("SELECT * FROM emp_msgs WHERE (from_id='hr' AND to_id=?) OR (from_id=? AND to_id='hr') ORDER BY id DESC LIMIT 60").all(id, id).reverse(); return rows.map(row); }
  /* ===== القسائم المرسلة: نسخة ثابتة من القسيمة وقت الإرسال (لو الراتب اتعدل بعدها، تنبعت نسخة جديدة) ===== */
  db.exec('CREATE TABLE IF NOT EXISTS emp_slips(id INTEGER PRIMARY KEY, staff_id TEXT, month TEXT, data TEXT, net REAL, sent_at INTEGER, by TEXT)');
  function sendSlips(ids, by) {
    const L = (ids && ids.length ? ids : (HD.STAFF || []).map(s => s.id)).map(String).filter(id => staff(id)), out = [];
    for (const id of L) {
      const P = payslip(id), pf = profile(id); if (!P) continue;
      const data = Object.assign({}, P, { name: pf.name, id: pf.id, dept: pf.dept || '', title: pf.title || '' });
      db.prepare('DELETE FROM emp_slips WHERE staff_id=? AND month=?').run(id, P.month); // نفس الشهر: تبقى آخر نسخة بس
      const r = db.prepare('INSERT INTO emp_slips(staff_id,month,data,net,sent_at,by) VALUES(?,?,?,?,?,?)').run(id, P.month, JSON.stringify(data), P.net, Date.now(), by.name || by.username);
      msgSend('hr', by.name || 'شؤون العاملين', id, `قسيمة راتب ${P.month} وصلتك 📄\nالصافي: ${Math.round(P.net).toLocaleString('en-US')} د.ل\nتلقاها في «راتبي» ← قسائمي، وتقدر تنزّلها PDF.`, true, 'notice');
      out.push({ id, slip: r.lastInsertRowid, net: P.net });
    }
    audit(by, 'payslips-sent', 'hr', out.length + ' قسيمة'); if (out.length) log('file-check', `${out.length} قسيمة راتب انبعتت لتطبيق الموظف`, 'hr');
    return { ok: true, sent: out.length, list: out };
  }
  const slips = id => db.prepare('SELECT id, month, data, net, sent_at, by FROM emp_slips WHERE staff_id=? ORDER BY id DESC LIMIT 24').all(id).map(r => Object.assign({ id: r.id, month: r.month, net: r.net, sent_at: r.sent_at, by: r.by }, { data: JSON.parse(r.data) }));
  const slipsSent = month => db.prepare('SELECT staff_id, MAX(sent_at) at FROM emp_slips WHERE month=? GROUP BY staff_id').all(month);
  /* ===== أرشيف الرواتب: كشف كل شهر يتحفظ زي ما اعتمدوه (السيرفر يحسبه بنفس المحرك) ===== */
  db.exec('CREATE TABLE IF NOT EXISTS payroll_archive(month TEXT PRIMARY KEY, label TEXT, data TEXT, total REAL, count INTEGER, status TEXT, closed_at INTEGER, by TEXT)');
  function closeMonth(by) {
    const x = new Date(), K = x.getFullYear() + '-' + (x.getMonth() + 1), P = getKv('payroll') || {};
    const rows = (HD.STAFF || []).map(S => { const p = payslip(S.id); return p ? { id: S.id, name: S.name, dept: S.dept || '', title: S.title || '', bank: S.bank || '', iban: S.iban || '', earn: p.earn, ded: p.ded, gross: p.gross, dsum: p.dsum, net: p.net, days: p.days } : null; }).filter(Boolean);
    const total = rows.reduce((s, r) => s + r.net, 0), label = engine().monthName();
    db.prepare('INSERT INTO payroll_archive(month,label,data,total,count,status,closed_at,by) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(month) DO UPDATE SET label=excluded.label, data=excluded.data, total=excluded.total, count=excluded.count, status=excluded.status, closed_at=excluded.closed_at, by=excluded.by')
      .run(K, label, JSON.stringify(rows), total, rows.length, P.month === K ? P.status || 'draft' : 'draft', Date.now(), by.name || by.username);
    audit(by, 'payroll-archive', 'hr', label + ' — ' + rows.length + ' موظف'); log('archive', `كشف رواتب ${label} اتأرشف — ${rows.length} موظف، الصافي ${Math.round(total).toLocaleString('en-US')} د.ل`, 'hr');
    return { ok: true, month: K, label, count: rows.length, total };
  }
  const archive = () => db.prepare('SELECT month, label, total, count, status, closed_at, by FROM payroll_archive ORDER BY closed_at DESC').all();
  const archived = k => { const r = db.prepare('SELECT * FROM payroll_archive WHERE month=?').get(String(k)); return r ? Object.assign(r, { data: JSON.parse(r.data) }) : null; };
  const loansOf = id => ((getKv('loans') || {})[id] || []).map(L => { const H = engine(); return Object.assign({}, L, { left: H.loanLeft(L), inst: (H.loanInst(L, H.mkey()) || {}).amt || 0 }); });
  /* ===== نسبة الأطباء: الكشوفات المدفوعة الشهر هذا لكل طبيب × نسبته ===== */
  function docShares() {
    const x = new Date(), from = new Date(x.getFullYear(), x.getMonth(), 1).getTime(), to = new Date(x.getFullYear(), x.getMonth() + 1, 1).getTime();
    const inv = Object.fromEntries(items('invoices').map(i => [i.id, i])), B = items('bookings'), out = {};
    for (const D of HD.DOCTORS || []) {
      const sid = D.staff || ((HD.STAFF || []).find(s => s.doc === D.id) || {}).id; if (!sid || !(+D.pct > 0)) continue; let n = 0, rev = 0;
      for (const b of B) { if (b.doctor !== D.id || !b.inv) continue; const v = inv[b.inv]; if (!v || v.status !== 'paid' || !(v.paidAt >= from && v.paidAt < to)) continue;
        const L = (v.items || []).filter(t => t.kind === 'visit'), mine = L.length > 1 ? L.filter(t => String(t.name || '').includes(D.name)) : L, amt = mine.reduce((s, t) => s + (+t.amt || 0), 0); if (amt > 0) { n++; rev += amt; } }
      if (n) out[sid] = { n, rev, pct: +D.pct, amt: Math.round(rev * D.pct / 100), doc: D.id, name: D.full || D.name };
    }
    return { month: x.getFullYear() + '-' + (x.getMonth() + 1), shares: out };
  }
  /* ===== تقييم الأداء السنوي ===== */
  db.exec('CREATE TABLE IF NOT EXISTS staff_evals(id INTEGER PRIMARY KEY, staff_id TEXT, year INTEGER, scores TEXT, total REAL, note TEXT, by TEXT, at INTEGER)');
  const CRIT = [['disc', 'الانضباط والحضور'], ['quality', 'جودة العمل'], ['patients', 'التعامل مع المرضى'], ['team', 'العمل الجماعي'], ['init', 'المبادرة والتطوير']];
  const evals = id => db.prepare('SELECT * FROM staff_evals WHERE staff_id=? ORDER BY year DESC, id DESC').all(id).map(r => Object.assign(r, { scores: JSON.parse(r.scores || '{}') }));
  function saveEval(b, by) {
    const id = String(b.staff || ''); if (!staff(id)) return { error: 'الموظف مش موجود' }; const year = Math.max(2000, Math.min(2100, +b.year || new Date().getFullYear())), sc = {};
    for (const [k] of CRIT) { const v = Math.round(+((b.scores || {})[k]) || 0); if (v < 1 || v > 5) return { error: 'قيّم كل البنود من 1 لين 5' }; sc[k] = v; }
    const total = Math.round(Object.values(sc).reduce((a, x) => a + x, 0) / CRIT.length * 20); // من 100
    db.prepare('DELETE FROM staff_evals WHERE staff_id=? AND year=?').run(id, year);
    db.prepare('INSERT INTO staff_evals(staff_id,year,scores,total,note,by,at) VALUES(?,?,?,?,?,?,?)').run(id, year, JSON.stringify(sc), total, clean(b.note, 1000), by.name || by.username, Date.now());
    audit(by, 'staff-eval', 'hr', id + ' ' + year + ': ' + total); if (b.tell) msgSend('hr', by.name || 'شؤون العاملين', id, `تقييم أدائك لسنة ${year} اتسجل: ${total} من 100 ⭐${b.note ? '\n' + clean(b.note, 300) : ''}`, true, 'notice');
    return { ok: true, total };
  }
  /* ===== نهاية الخدمة: تسوية تقديرية (لائحة المستشفى في الإعدادات eos) ===== */
  function eos(id, last, reason) {
    const S = staff(id); if (!S) return { error: 'الموظف مش موجود' };
    const cfg = (() => { const PR = getKv('payrules') || {}, o = (() => { try { const r = db.prepare("SELECT v FROM settings WHERE k='eos'").get(); return Object.assign({ first: 0.5, after: 1, years: 5 }, r ? JSON.parse(r.v) : {}); } catch (e) { return { first: 0.5, after: 1, years: 5 }; } })(); if (PR.eosFirst !== undefined && PR.eosFirst !== '') o.first = +PR.eosFirst; if (PR.eosAfter !== undefined && PR.eosAfter !== '') o.after = +PR.eosAfter; if (+PR.eosYears > 0) o.years = +PR.eosYears; return o; })();
    const L = /^\d{4}-\d{2}-\d{2}$/.test(last || '') ? new Date(last + 'T12:00:00') : new Date(), hiredY = +S.hired || L.getFullYear();
    const years = Math.max(0, Math.round(((L - new Date(hiredY, 0, 1)) / (365.25 * 864e5)) * 10) / 10), base = +S.base || 0, dayRate = base / (+((getKv('payrules') || {}).days) || 26);
    const gr = Math.round(base * (Math.min(years, cfg.years) * cfg.first + Math.max(0, years - cfg.years) * cfg.after));
    const lv = leave(id), leavePay = Math.round(lv.left * dayRate), lastDays = L.getDate(), lastPay = Math.round(base / 30 * Math.min(30, lastDays));
    const loans = loansOf(id).reduce((s, x) => s + (x.stop ? 0 : x.left || 0), 0);
    const lines = [['راتب أيام الشهر الأخير', lastPay, lastDays + ' يوم من ' + base + ' د.ل'], ['بدل رصيد الإجازات', leavePay, lv.left + ' يوم × ' + Math.round(dayRate)], ['مكافأة نهاية الخدمة', reason === 'dismiss_cause' ? 0 : gr, years + ' سنة — ' + cfg.first + ' راتب/سنة لأول ' + cfg.years + ' سنين، و' + cfg.after + ' بعدها' + (reason === 'dismiss_cause' ? ' (ما تستحقش: فصل بسبب)' : '')]];
    const ded = loans ? [['باقي السلف', loans, 'تنخصم من التسوية']] : [];
    const total = lines.reduce((s, x) => s + x[1], 0) - ded.reduce((s, x) => s + x[1], 0);
    return { staff: { id, name: S.name, dept: S.dept, title: S.title, hired: hiredY, base }, last: L.toISOString().slice(0, 10), reason, years, lines, ded, total, cfg };
  }
  db.exec('CREATE TABLE IF NOT EXISTS staff_exits(id INTEGER PRIMARY KEY, staff_id TEXT, last TEXT, reason TEXT, data TEXT, by TEXT, at INTEGER)');
  function eosDone(id, last, reason, by) { const r = eos(id, last, reason); if (r.error) return r; db.prepare('INSERT INTO staff_exits(staff_id,last,reason,data,by,at) VALUES(?,?,?,?,?,?)').run(id, r.last, reason, JSON.stringify(r), by.name || by.username, Date.now()); audit(by, 'staff-exit', 'hr', id + ' ' + r.last + ' ' + reason); log('user-minus', `نهاية خدمة: ${r.staff.name} — آخر يوم ${r.last}، التسوية ${Math.round(r.total)} د.ل`, 'hr'); return Object.assign({ ok: true }, r); }
  return { docShares, CRIT, evals, saveEval, eos, eosDone, closeMonth, archive, archived, loansOf, LTYPES, sendSlips, slips, slipsSent, payslip, profile, create, mine, all, answer, openCount, leave, notices, salary, agenda, msgSend, msgsFor, hrMsgs, msgRead, unread, alerts, alertDone, thread, TYPES, STATUS };
};
