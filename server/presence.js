/* الحضور والانصراف بالموقع (بدون بصمة)
   كل تسجيل لازم ينجح في 4 فحوصات: الموقع داخل دائرة المستشفى + شبكة المستشفى (يتحقق في السيرفر) + جهاز الموظف المعتمد + سيلفي.
   كل محاولة (ناجحة أو مرفوضة) تتسجل مع السبب. والدوام يتحسب وحده: تأخير، خروج مبكر، غياب، إضافي ← وينزل في الرواتب. */
'use strict';
const crypto = require('crypto'), fs = require('fs'), path = require('path');

module.exports = function (ctx) {
  const { db, setKv, getKv, log, audit, DATA, HD, hashPw, genPw } = ctx;
  const SELFIES = path.join(DATA, 'selfies');
  fs.mkdirSync(SELFIES, { recursive: true });
  try { db.exec('ALTER TABLE users ADD COLUMN staff_id TEXT'); } catch (e) {}
  db.exec(`CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
  CREATE TABLE IF NOT EXISTS emp_devices(id INTEGER PRIMARY KEY, user_id INTEGER, staff_id TEXT, token TEXT, ua TEXT, status TEXT, created INTEGER, decided_by TEXT, decided_at INTEGER, last INTEGER);
  CREATE TABLE IF NOT EXISTS presence_events(id INTEGER PRIMARY KEY, staff_id TEXT, user_id INTEGER, kind TEXT, at INTEGER, ok INTEGER, reasons TEXT, lat REAL, lng REAL, acc REAL, dist REAL, ip TEXT, device_id INTEGER, selfie TEXT);
  CREATE INDEX IF NOT EXISTS pe_staff ON presence_events(staff_id, at);
  CREATE TABLE IF NOT EXISTS presence_sched(staff_id TEXT PRIMARY KEY, v TEXT);`);
  const getS = (k, def) => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? JSON.parse(r.v) : def; };
  const setS = (k, v) => db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v));

  /* ===== الإعدادات (كلها تتعدل من شاشة شؤون العاملين — ما فيش موقع ولا شبكة مكتوبة في الكود) ===== */
  const DEF = {
    lat: null, lng: null, radius: 100, maxAcc: 50, ips: [], trustProxy: false, selfieDays: 90,
    shifts: [{ id: 'm', name: 'صباحي', start: '08:00', end: '15:00' }, { id: 'e', name: 'مسائي', start: '15:00', end: '22:00' }, { id: 'n', name: 'ليلي', start: '22:00', end: '08:00' }],
    defShift: 'm', defDays: [0, 1, 2, 3, 4, 6], grace: 10, otMin: 30, earlyGrace: 5,
  };
  // السحابة خلف Caddy: عنوان الموظف الحقيقي من X-Forwarded-For (باش شرط «شبكة المستشفى» يخدم على IP المستشفى العام)
  const cfg = () => { const c = Object.assign({}, DEF, getS('presence', {})); if (process.env.TRUST_PROXY === '1') c.trustProxy = true; return c; };
  if (!getS('presence')) setS('presence', DEF);

  const staff = id => (HD.STAFF || []).find(s => s.id === id);
  db.exec('CREATE TABLE IF NOT EXISTS roster(staff_id TEXT, day TEXT, shift TEXT, by TEXT, at INTEGER, PRIMARY KEY(staff_id, day))');
  const rosterOn = (id, k) => (db.prepare('SELECT shift FROM roster WHERE staff_id=? AND day=?').get(id, k) || {}).shift || null;
  /* الجدول ليوم معيّن: الأسبوعي الثابت، ولو فيه مناوبة مكتوبة لليوم هذا في جدول المناوبات تغلبه (وردية ثانية أو راحة) */
  const sched = (id, t = Date.now()) => { const c = cfg(), r = db.prepare('SELECT v FROM presence_sched WHERE staff_id=?').get(id), v = r ? JSON.parse(r.v) : {}; let sh = c.shifts.find(s => s.id === (v.shift || c.defShift)) || c.shifts[0];
    const o = { shift: sh.id, name: sh.name, start: v.start || sh.start, end: v.end || sh.end, days: (v.days || c.defDays).slice(), grace: v.grace != null ? v.grace : c.grace };
    const R = rosterOn(id, ymd(t)), wd = new Date(t).getDay();
    if (R === 'off') { o.days = o.days.filter(x => x !== wd); o.roster = 'off'; }
    else if (R) { const x = c.shifts.find(s => s.id === R); if (x) { Object.assign(o, { shift: x.id, name: x.name, start: x.start, end: x.end }); if (!o.days.includes(wd)) o.days.push(wd); o.roster = x.id; } }
    return o; };
  /* جدول المناوبات لشهر: الأيام، والموظفين، والخانات المكتوبة */
  function roster(month) {
    const [y, m] = String(month || '').split('-').map(Number), Y = y || new Date().getFullYear(), M = m || new Date().getMonth() + 1, n = new Date(Y, M, 0).getDate();
    const days = Array.from({ length: n }, (_, i) => Y + '-' + String(M).padStart(2, '0') + '-' + String(i + 1).padStart(2, '0'));
    const cells = {}; for (const r of db.prepare('SELECT staff_id, day, shift FROM roster WHERE day BETWEEN ? AND ?').all(days[0], days[n - 1])) (cells[r.staff_id] = cells[r.staff_id] || {})[r.day] = r.shift;
    return { month: Y + '-' + String(M).padStart(2, '0'), days, shifts: cfg().shifts, cells, staff: (HD.STAFF || []).map(S => { const b = sched(S.id, 0); return { id: S.id, name: S.name, dept: S.dept || '', base: { shift: b.shift, days: b.days } }; }) };
  }
  function saveRoster(b, by) {
    const ok = new Set(cfg().shifts.map(x => x.id).concat('off')), changed = new Set(), up = db.prepare('INSERT INTO roster(staff_id,day,shift,by,at) VALUES(?,?,?,?,?) ON CONFLICT(staff_id,day) DO UPDATE SET shift=excluded.shift, by=excluded.by, at=excluded.at'), del = db.prepare('DELETE FROM roster WHERE staff_id=? AND day=?');
    for (const [id, D] of Object.entries(b.cells || {})) { if (!staff(id)) continue; for (const [day, v] of Object.entries(D || {})) { if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue; if (!v) del.run(id, day); else if (ok.has(v)) up.run(id, day, v, by.username, Date.now()); else continue; changed.add(id); } }
    if (changed.size) { refresh([...changed]); audit(by, 'roster', 'presence', changed.size + ' موظف'); }
    return { ok: true, changed: [...changed] };
  }
  /* تبديل مناوبة بين موظفين في يوم (بعد موافقة شؤون العاملين) */
  function swap(a, b, day, by) {
    const t = new Date(day + 'T12:00:00').getTime(); if (!staff(a) || !staff(b) || !(t > 0)) return { error: 'بيانات التبديل ناقصة' };
    const eff = id => { const x = sched(id, t); return x.days.includes(new Date(t).getDay()) ? x.shift : 'off'; }, sa = eff(a), sb = eff(b);
    const up = db.prepare('INSERT INTO roster(staff_id,day,shift,by,at) VALUES(?,?,?,?,?) ON CONFLICT(staff_id,day) DO UPDATE SET shift=excluded.shift, by=excluded.by, at=excluded.at');
    up.run(a, day, sb, by.username || '', Date.now()); up.run(b, day, sa, by.username || '', Date.now()); refresh([a, b]); audit(by, 'roster-swap', 'presence', a + '↔' + b + ' ' + day);
    return { ok: true, a: sb, b: sa };
  }
  /* الأسبوع الجاي لموظف (تطبيق الموظف) */
  const week = id => Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); const t = d.getTime() + i * 864e5, x = sched(id, t), on = x.days.includes(new Date(t).getDay()); return { t, on, name: x.name, start: x.start, end: x.end, roster: x.roster || null }; });
  const hm = s => { const [h, m] = String(s).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const dayStart = t => { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime(); };
  const dayKey = t => { const x = new Date(t); return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; };
  // نافذة الوردية ليوم معيّن (تدعم الوردية الليلية اللي تعدّي نص الليل)
  function shiftWin(sc, d0) {
    const s = d0 + hm(sc.start) * 60000; let e = d0 + hm(sc.end) * 60000; if (e <= s) e += 864e5;
    return { s, e, from: s - 3 * 36e5, to: e + 6 * 36e5 };
  }
  // اليوم الحالي للموظف (لو ليلي وتو بعد نص الليل، يتبع وردية امبارح)
  function currentDay(sc, now) {
    const today = dayStart(now);
    if (hm(sc.end) <= hm(sc.start)) { const wy = shiftWin(sc, today - 864e5); if (now <= wy.e + 2 * 36e5 && now < today + hm(sc.start) * 60000 - 3 * 36e5) return today - 864e5; }
    return today;
  }

  /* بصمات أجهزة ZKTeco وملفات الاستيراد (جدول att_raw — integrations.js يربط كل بصمة بالموظف في staff_id) */
  let rawQ = null;
  const rawPunches = (id, a, b) => { try { rawQ = rawQ || db.prepare('SELECT at FROM att_raw WHERE staff_id=? AND done=1 AND at BETWEEN ? AND ? ORDER BY at'); return rawQ.all(id, a, b).map(r => r.at); } catch (e) { return []; } };
  /* الإجازات المعتمدة (طلبات الموظفين اللي وافقت عليها شؤون العاملين) — المصدر جدول emp_requests، فالرفض أو الإلغاء يشيلها وحده */
  const ymd = t => { const x = new Date(t); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  const LTN = { annual: 'إجازة سنوية', sick: 'إجازة مرضية', unpaid: 'إجازة بدون راتب', maternity: 'إجازة أمومة', emergency: 'إجازة طارئة' };
  const leaveRow = r => ({ id: r.id, from: r.d_from, to: r.d_to, why: LTN[r.ltype] || (r.subject && r.subject !== 'طلب إجازة' ? r.subject : 'إجازة معتمدة'), type: r.ltype || 'annual', paid: r.ltype !== 'unpaid' });
  try { db.exec('ALTER TABLE emp_requests ADD COLUMN ltype TEXT'); } catch (e) {}
  const LEAVE_SQL = "SELECT id, staff_id, subject, d_from, d_to, ltype FROM emp_requests WHERE type='leave' AND status IN ('approved','done') AND d_from IS NOT NULL AND d_to IS NOT NULL AND d_to >= ?";
  const leavesOf = (id, since = '0000') => { try { return db.prepare(LEAVE_SQL + ' AND staff_id=? ORDER BY d_from').all(since, id).map(leaveRow); } catch (e) { return []; } };
  function allLeaves(since) { const out = {}; try { for (const r of db.prepare(LEAVE_SQL + ' ORDER BY d_from').all(since)) (out[r.staff_id] = out[r.staff_id] || []).push(leaveRow(r)); } catch (e) {} return out; }
  const leaveOn = (list, t) => { const k = ymd(t); return (list || []).find(x => x.from <= k && k <= x.to) || null; };
  const isEnrolled = id => !!db.prepare('SELECT 1 FROM users WHERE staff_id=? AND active=1').get(id);

  /* ===== تقرير يوم لموظف =====
     o.fp = موظف بالبصمة بس (ما عندهش حساب حضور بالموقع): اليوم اللي ما بصمش فيه يطلع 'nodata' مش غياب
     o.leaves = إجازاته المعتمدة (لو ما تبعتتش تنقرا من قاعدة البيانات) */
  function dayReport(id, d0, now = Date.now(), o = {}) {
    const sc = sched(id, d0), w = shiftWin(sc, d0), wd = new Date(d0).getDay(), scheduled = sc.days.includes(wd);
    const fp = o.fp != null ? o.fp : !isEnrolled(id);
    const ev = db.prepare('SELECT kind, at FROM presence_events WHERE staff_id=? AND ok=1 AND at BETWEEN ? AND ? ORDER BY at').all(id, w.from, w.to);
    const raw = rawPunches(id, w.from, w.to);
    // أول دخول وآخر خروج في اليوم — من الموقع أو من جهاز البصمة (بصمة الجهاز خلال نص ساعة من الدخول ما تتحسبش خروج)
    const ins = ev.filter(e => e.kind === 'in'); let inT = ins.length ? ins[0].at : null;
    if (raw.length && (!inT || raw[0] < inT)) inT = raw[0];
    const outs = ev.filter(e => e.kind === 'out' && (!inT || e.at > inT)).map(e => e.at).concat(inT ? raw.filter(t => t - inT > 30 * 60000) : []);
    const outT = outs.length ? Math.max(...outs) : null;
    const r = { t: d0, key: dayKey(d0), scheduled, shift: sc.name, start: sc.start, end: sc.end, in: inT, out: outT, late: 0, early: 0, ot: 0, st: 'none' };
    if (raw.length) r.via = ev.length ? 'موقع + بصمة' : 'جهاز البصمة';
    const lv = !inT && scheduled ? leaveOn(o.leaves || leavesOf(id), d0) : null;
    if (lv) { r.st = 'leave'; r.why = lv.why; r.paid = lv.paid !== false; return r; } // إجازة معتمدة — ما يتحسبش غياب
    if (!inT && w.e < enrolledAt(id)) return r; // قبل ما يتسجّل في الحضور بالموقع — ما يتحسبش غياب
    if (!scheduled && !inT) { r.st = 'off'; return r; }
    if (inT) {
      r.late = Math.max(0, Math.round((inT - w.s) / 60000));
      r.st = r.late > sc.grace ? 'late' : 'in';
      if (outT) { const c = cfg(); if (outT < w.e - c.earlyGrace * 60000) r.early = Math.round((w.e - outT) / 60000); const ot = Math.round((outT - w.e) / 60000); if (ot >= c.otMin) r.ot = ot; }
      if (!scheduled) { r.st = 'extra'; r.late = 0; r.early = 0; r.ot = outT ? Math.round((outT - inT) / 60000) : 0; }
    } else if (now > w.e) r.st = fp ? 'nodata' : 'absent';
    else if (now > w.s + sc.grace * 60000) r.st = fp ? 'none' : 'notyet-late';
    return r;
  }
  // المسجّلين في الحضور بالموقع = الموظفين اللي عندهم حساب
  const enrolled = () => db.prepare("SELECT staff_id FROM users WHERE staff_id IS NOT NULL AND active=1").all().map(r => r.staff_id);
  const enrolledAt = id => { const r = db.prepare('SELECT MIN(created) c FROM users WHERE staff_id=?').get(id); return r && r.c ? r.c : 0; };
  /* ملخص الشهر لكل الموظفين المسجلين ← يتحفظ في المخزن باش شاشة الرواتب والحضور تقراه */
  function monthSummary(id, now = Date.now(), en) {
    const x = new Date(now), first = new Date(x.getFullYear(), x.getMonth(), 1).getTime(), days = [];
    const o = { fp: !(en || new Set(enrolled())).has(id), leaves: leavesOf(id, ymd(first)) };
    for (let t = first; t <= dayStart(now); t += 864e5) { const t0 = dayStart(t + 36e5); days.push(dayReport(id, t0, now, o)); }
    const sum = (k, f) => days.reduce((s, d) => s + (f ? f(d) : d[k] || 0), 0), sc = sched(id), night = hm(sc.end) <= hm(sc.start);
    const present = days.filter(d => ['in', 'late', 'extra'].includes(d.st)).length;
    return { days: days.map(d => { const v = { t: d.t, st: d.st, late: d.late, early: d.early, ot: d.ot, in: d.in, out: d.out, scheduled: d.scheduled }; if (d.why) v.why = d.why; if (d.paid === false) v.paid = false; return v; }), lateMin: sum('late', d => d.st === 'late' ? d.late : 0), earlyMin: sum('early'), otMin: sum('ot'),
      absent: days.filter(d => d.st === 'absent').length, present, lateDays: days.filter(d => d.st === 'late').length,
      leave: days.filter(d => d.st === 'leave').length, nodata: days.filter(d => d.st === 'nodata').length, nights: night ? present : 0, fp: o.fp };
  }
  // اللي عندهم سجل حقيقي هذا الشهر = المسجلين في الحضور بالموقع + اللي وصلت بصماتهم من أجهزة البصمة أو ملف الاستيراد
  function tracked(first) {
    const s = new Set(enrolled());
    try { for (const r of db.prepare('SELECT DISTINCT staff_id FROM att_raw WHERE staff_id IS NOT NULL AND done=1 AND at >= ?').all(first)) s.add(r.staff_id); } catch (e) {}
    return s;
  }
  function refresh(ids) {
    const now = Date.now(), m = new Date(now), key = m.getFullYear() + '-' + (m.getMonth() + 1), first = new Date(m.getFullYear(), m.getMonth(), 1).getTime();
    const cur = getKv('attReal'); const out = cur && cur.month === key && cur.staff ? cur : { month: key, staff: {} };
    if (out !== cur) ids = null; // شهر جديد — نعاودوا الحساب للكل
    const T = tracked(first), en = new Set(enrolled());
    (ids || [...T]).forEach(id => { if (T.has(id)) out.staff[id] = monthSummary(id, now, en); else delete out.staff[id]; });
    Object.keys(out.staff).forEach(id => { if (!T.has(id)) delete out.staff[id]; });
    out.leaves = allLeaves(ymd(first)); // { E012: [{ id, from, to, why, paid }] } — شاشة الرواتب والحضور تقراها (js/hr.js)
    out.updated = now; setKv('attReal', out);
    syncLeaveAtt(out.leaves, now);
  }
  // لوحة الحضور اليومية (att): اللي في إجازة معتمدة اليوم ومش مسجل حاجة يطلع "إجازة" — ويتشال لو الإجازة اتلغت
  function syncLeaveAtt(leaves, now = Date.now()) {
    const att = getKv('att') || {}, k = dayKey(now), d0 = dayStart(now); let ch = false;
    for (const S of HD.STAFF || []) {
      const a = att[S.id], lv0 = leaveOn(leaves[S.id], d0), lv = lv0 && sched(S.id, d0).days.includes(new Date(d0).getDay()) ? lv0 : null;
      if (lv && (!a || a.day !== k)) { att[S.id] = { day: k, status: 'leave', why: lv.why, auto: 1 }; ch = true; }
      else if (lv && a.auto && a.status === 'leave' && a.why !== lv.why) { a.why = lv.why; ch = true; }
      else if (!lv && a && a.auto && a.status === 'leave') { delete att[S.id]; ch = true; }
    }
    if (ch) setKv('att', att);
  }
  /* ===== لوحة "الطاقم الموجود الآن" — تنبعت لكل الشاشات (الاستقبال، الأقسام، الإدارة، حجز المريض) =====
     المصدر: البصمة من التطبيق للموظفين المسجلين، وغير هكي سجل الحضور اليومي (أجهزة البصمة والـ QR) */
  function duty() {
    const now = Date.now(), today = dayKey(now), att = getKv('att') || {}, en = new Set(enrolled()), out = {};
    for (const S of HD.STAFF || []) {
      let st = 'none', inT = null, outT = null, late = 0;
      if (en.has(S.id)) {
        const sc = sched(S.id), r = dayReport(S.id, currentDay(sc, now), now);
        inT = r.in; outT = r.out; late = r.st === 'late' ? r.late : 0;
        st = r.in ? (r.out ? 'out' : 'in') : r.st === 'off' ? 'off' : r.st === 'absent' ? 'absent' : r.st === 'leave' ? 'leave' : 'none';
      } else {
        const a = att[S.id];
        if (a && a.day === today) { inT = a.in || null; outT = a.out || null; late = a.late || 0; st = a.status === 'out' ? 'out' : a.status === 'in' || a.status === 'late' ? 'in' : a.status === 'absent' ? 'absent' : a.status === 'leave' ? 'leave' : 'none'; }
      }
      out[S.id] = { st, in: inT, out: outT, late, doc: S.doc || null, role: S.role, dept: S.dept, name: S.name, title: S.title };
    }
    return out;
  }
  let lastDuty = '';
  function publishDuty() { try { const d = duty(), s = JSON.stringify(d); if (s !== lastDuty) { lastDuty = s; setKv('onDuty', { updated: Date.now(), staff: d }); } } catch (e) { console.error('duty', e.message); } }
  setInterval(publishDuty, 60000); setTimeout(publishDuty, 4000);
  setInterval(() => refresh(), 15 * 60000); // الغياب يتحسب بعد نهاية الوردية
  setTimeout(() => refresh(), 3000);

  /* ===== الفحوصات ===== */
  const dist = (a, b, c, d) => { const R = 6371000, r = x => x * Math.PI / 180, dl = r(c - a), dg = r(d - b); const h = Math.sin(dl / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(dg / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  const ip4 = s => { const m = String(s).match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/); return m ? ((+m[1] << 24) >>> 0) + (+m[2] << 16) + (+m[3] << 8) + +m[4] : null; };
  function ipAllowed(ip, list) {
    ip = String(ip || '').replace('::ffff:', '');
    return list.some(e => { e = String(e).trim(); if (!e) return false; if (e.includes('/')) { const [base, bits] = e.split('/'), b = ip4(base), v = ip4(ip), n = +bits; if (b == null || v == null || !(n >= 0 && n <= 32)) return false; const mask = n === 0 ? 0 : (~0 << (32 - n)) >>> 0; return ((b & mask) >>> 0) === ((v & mask) >>> 0); } return e === ip; });
  }
  const edgeOk = req => { try { const k = fs.readFileSync(path.join(DATA, 'edge.key'), 'utf8').trim(); return !!k && String(req.headers['x-bh-key'] || '') === k; } catch (e) { return false; } };
  const clientIp = req => { const c = cfg(); const lo = /^(127\.|::1$|::ffff:127\.)/.test(req.socket.remoteAddress || ''); if (lo && req.headers['cf-connecting-ip'] && req.headers['x-bh-ip'] && edgeOk(req)) return String(req.headers['x-bh-ip']).trim(); if (lo && req.headers['cf-connecting-ip']) return String(req.headers['cf-connecting-ip']).trim(); if (c.trustProxy && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim(); return String(req.socket.remoteAddress || '').replace('::ffff:', ''); };
  const tokHash = t => crypto.createHash('sha256').update(String(t)).digest('hex');

  function device(u, token, ua) {
    if (!token || String(token).length < 20) return { ok: false, why: 'المتصفح ما بعتش رمز الجهاز' };
    const h = tokHash(token);
    let d = db.prepare('SELECT * FROM emp_devices WHERE user_id=? AND token=?').get(u.id, h);
    if (!d) {
      const any = db.prepare("SELECT COUNT(*) n FROM emp_devices WHERE user_id=? AND status='approved'").get(u.id).n;
      const st = any ? 'pending' : 'approved'; // أول جهاز يتربط وحده — أي جهاز جديد بعده يحتاج موافقة
      const r = db.prepare('INSERT INTO emp_devices(user_id,staff_id,token,ua,status,created,decided_by,decided_at) VALUES(?,?,?,?,?,?,?,?)').run(u.id, u.staff_id, h, String(ua || '').slice(0, 200), st, Date.now(), st === 'approved' ? 'تلقائي — أول جهاز' : null, st === 'approved' ? Date.now() : null);
      d = db.prepare('SELECT * FROM emp_devices WHERE id=?').get(r.lastInsertRowid);
      if (st === 'pending') log('smartphone', `طلب ربط جهاز جديد: ${(staff(u.staff_id) || {}).name || u.name} — يحتاج موافقة شؤون العاملين`, 'hr');
    }
    db.prepare('UPDATE emp_devices SET last=? WHERE id=?').run(Date.now(), d.id);
    if (d.status === 'approved') return { ok: true, id: d.id };
    return { ok: false, id: d.id, why: d.status === 'pending' ? 'جهاز جديد — بانتظار موافقة شؤون العاملين' : 'هذا الجهاز مرفوض من شؤون العاملين' };
  }
  function saveSelfie(b64, evId) {
    const m = String(b64 || '').match(/^data:image\/jpeg;base64,(.+)$/); if (!m) return null;
    const buf = Buffer.from(m[1], 'base64'); if (buf.length < 2000 || buf.length > 400000 || buf[0] !== 0xFF || buf[1] !== 0xD8) return null;
    const mo = new Date().toISOString().slice(0, 7), dir = path.join(SELFIES, mo); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(mo, 'ev' + evId + '-' + crypto.randomBytes(4).toString('hex') + '.jpg'); fs.writeFileSync(path.join(SELFIES, f), buf); return f;
  }
  // تنظيف السيلفيات القديمة
  setInterval(() => { const lim = Date.now() - cfg().selfieDays * 864e5; for (const r of db.prepare('SELECT id, selfie FROM presence_events WHERE selfie IS NOT NULL AND at<?').all(lim)) { try { fs.rmSync(path.join(SELFIES, r.selfie), { force: true }); } catch (e) {} db.prepare('UPDATE presence_events SET selfie=NULL WHERE id=?').run(r.id); } }, 6 * 36e5);

  /* ===== تسجيل حضور / انصراف ===== */
  function punch(u, b, req) {
    const c = cfg(), now = Date.now(), S = staff(u.staff_id), checks = [], ip = clientIp(req);
    const add = (k, ok, msg) => checks.push({ k, ok, msg });
    const lat = +b.lat, lng = +b.lng, acc = +b.acc;
    let dm = null;
    // وضع التجربة: لو موقع المستشفى مش محدد، أول بصمة تحدده (مكان التجربة) — يتلغى من الإعدادات قبل التشغيل الفعلي
    if (c.trial && (c.lat == null || c.lng == null) && isFinite(lat) && isFinite(lng)) { c.lat = lat; c.lng = lng; setS('presence', c); log('map-pin', 'وضع التجربة: اتحدد موقع المستشفى من أول بصمة', 'hr'); }
    if (c.lat == null || c.lng == null) add('loc', false, 'موقع المستشفى مش محدد في الإعدادات');
    else if (!isFinite(lat) || !isFinite(lng)) add('loc', false, 'ما وصلش الموقع — فعّل الموقع (GPS) في الموبايل');
    else if (!(acc > 0) || acc > c.maxAcc) add('loc', false, `دقة الموقع ضعيفة (${Math.round(acc) || '؟'} متر) — لازم أحسن من ${c.maxAcc} متر. اطلع لمكان مفتوح شوية وجرّب`);
    else { dm = dist(c.lat, c.lng, lat, lng); add('loc', dm <= c.radius, dm <= c.radius ? `داخل المستشفى (${Math.round(dm)} متر من المركز)` : `بعيد عن المستشفى ${Math.round(dm)} متر — لازم تكون داخل ${c.radius} متر`); }
    if (!c.ips.length) add('net', false, 'شبكة المستشفى مش محددة في الإعدادات');
    else add('net', ipAllowed(ip, c.ips), ipAllowed(ip, c.ips) ? 'متصل بشبكة المستشفى' : 'لازم تكون متصل بواي فاي المستشفى (' + ip + ')');
    const dv = device(u, b.token, req.headers['user-agent']); add('dev', dv.ok, dv.ok ? 'جهازك المعتمد' : dv.why);
    const hasSelfie = /^data:image\/jpeg;base64,/.test(String(b.selfie || ''));
    add('selfie', hasSelfie, hasSelfie ? 'تم التقاط الصورة' : 'لازم صورة سيلفي');
    // نوع الحركة: حضور لو ما سجلش حضور في ورديته، وانصراف لو سجل
    const sc = sched(u.staff_id), d0 = currentDay(sc, now), w = shiftWin(sc, d0);
    const lastIn = db.prepare("SELECT MAX(at) t FROM presence_events WHERE staff_id=? AND ok=1 AND kind='in' AND at BETWEEN ? AND ?").get(u.staff_id, w.from, w.to).t;
    const kind = lastIn ? 'out' : 'in';
    // ضغطة مكررة بعد الحضور مباشرة ما تتحسبش انصراف
    if (kind === 'out' && now - lastIn < 5 * 60000) add('dup', false, `سجلت حضورك قبل ${Math.max(1, Math.round((now - lastIn) / 60000))} دقيقة — الانصراف يتسجل بعد 5 دقايق على الأقل`);
    const ok = checks.every(x => x.ok);
    const r = db.prepare('INSERT INTO presence_events(staff_id,user_id,kind,at,ok,reasons,lat,lng,acc,dist,ip,device_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(u.staff_id, u.id, kind, now, ok ? 1 : 0, checks.filter(x => !x.ok).map(x => x.msg).join(' • '), isFinite(lat) ? lat : null, isFinite(lng) ? lng : null, isFinite(acc) ? acc : null, dm, ip, dv.id || null);
    const evId = r.lastInsertRowid;
    if (hasSelfie) { const f = saveSelfie(b.selfie, evId); if (f) db.prepare('UPDATE presence_events SET selfie=? WHERE id=?').run(f, evId); else { checks.find(x => x.k === 'selfie').ok = false; checks.find(x => x.k === 'selfie').msg = 'الصورة مش واضحة — جرّب مرة ثانية'; if (ok) { db.prepare("UPDATE presence_events SET ok=0, reasons='الصورة مش صالحة' WHERE id=?").run(evId); return { ok: false, kind, checks }; } } }
    if (ok) {
      // تحديث شاشة الحضور اليومية + ملخص الشهر للرواتب
      const att = getKv('att') || {}, rep = dayReport(u.staff_id, d0, now), k = dayKey(d0);
      att[u.staff_id] = { day: k, in: rep.in, out: rep.out, late: rep.late > sc.grace ? rep.late : 0, status: rep.out ? 'out' : (rep.late > sc.grace ? 'late' : 'in'), via: 'موقع + سيلفي' };
      setKv('att', att); refresh([u.staff_id]); publishDuty();
      log(kind === 'in' ? 'map-pin-check' : 'log-out', `${kind === 'in' ? 'حضور' : 'انصراف'} بالموقع: ${S ? S.name : u.name}${kind === 'in' && rep.late > sc.grace ? ' — متأخر ' + rep.late + ' د' : ''}`, 'hr');
    }
    return { ok, kind, at: now, checks };
  }

  /* ===== بيانات الموظف (سجله هو بس) ===== */
  function me(u, token) {
    const S = staff(u.staff_id), sc = sched(u.staff_id), now = Date.now(), d0 = currentDay(sc, now), today = dayReport(u.staff_id, d0, now);
    const dev = token ? db.prepare('SELECT status FROM emp_devices WHERE user_id=? AND token=?').get(u.id, tokHash(token)) : null;
    const c = cfg();
    return { staff: S ? { id: S.id, name: S.name, dept: S.dept, title: S.title } : { id: u.staff_id, name: u.name }, sched: sc, today, next: today.in && !today.out ? 'out' : today.in ? 'out' : 'in',
      device: dev ? dev.status : 'new', month: monthSummary(u.staff_id, now), cfg: { radius: c.radius, maxAcc: c.maxAcc, set: c.lat != null && c.ips.length > 0 },
      recent: db.prepare('SELECT kind, at, ok, reasons FROM presence_events WHERE staff_id=? ORDER BY id DESC LIMIT 10').all(u.staff_id) };
  }

  /* ===== شاشة شؤون العاملين ===== */
  function board(now = Date.now()) {
    const ids = enrolled();
    return { now, staff: (HD.STAFF || []).map(S => { const en = ids.includes(S.id), sc = sched(S.id), rep = en ? dayReport(S.id, currentDay(sc, now), now) : null; return { id: S.id, name: S.name, dept: S.dept, title: S.title, enrolled: en, sched: sc, rep }; }),
      pendingDevices: db.prepare("SELECT COUNT(*) n FROM emp_devices WHERE status='pending'").get().n, rejectedToday: db.prepare('SELECT COUNT(*) n FROM presence_events WHERE ok=0 AND at>?').get(dayStart(now)).n };
  }
  const events = (q) => {
    const from = +q.from || dayStart(Date.now()), to = +q.to || Date.now() + 1, wh = ['at BETWEEN ? AND ?'], args = [from, to];
    if (q.staff) { wh.push('staff_id=?'); args.push(q.staff); } if (q.ok === '0' || q.ok === '1') { wh.push('ok=?'); args.push(+q.ok); }
    return db.prepare(`SELECT id, staff_id, kind, at, ok, reasons, acc, dist, ip, device_id, selfie IS NOT NULL AS hasSelfie FROM presence_events WHERE ${wh.join(' AND ')} ORDER BY id DESC LIMIT 500`).all(...args).map(e => Object.assign(e, { name: (staff(e.staff_id) || {}).name || e.staff_id }));
  };
  const selfiePath = id => { const r = db.prepare('SELECT selfie FROM presence_events WHERE id=?').get(id); return r && r.selfie ? path.join(SELFIES, r.selfie) : null; };
  const devices = () => db.prepare('SELECT d.*, u.name uname FROM emp_devices d LEFT JOIN users u ON u.id=d.user_id ORDER BY (d.status=\'pending\') DESC, d.id DESC LIMIT 300').all().map(d => Object.assign(d, { token: undefined, name: (staff(d.staff_id) || {}).name || d.uname }));
  function decide(id, status, by) { if (!['approved', 'rejected'].includes(status)) return; const d = db.prepare('SELECT * FROM emp_devices WHERE id=?').get(id); if (!d) return; db.prepare('UPDATE emp_devices SET status=?, decided_by=?, decided_at=? WHERE id=?').run(status, by.username, Date.now(), id); audit(by, 'device-' + status, 'presence', (staff(d.staff_id) || {}).name || d.staff_id); }
  function setSched(id, v, by) { if (!staff(id)) return; const c = cfg(); const o = { shift: c.shifts.some(s => s.id === v.shift) ? v.shift : c.defShift }; if (Array.isArray(v.days)) o.days = v.days.map(Number).filter(n => n >= 0 && n <= 6); if (v.start) o.start = v.start; if (v.end) o.end = v.end; db.prepare('INSERT INTO presence_sched(staff_id,v) VALUES(?,?) ON CONFLICT(staff_id) DO UPDATE SET v=excluded.v').run(id, JSON.stringify(o)); refresh([id]); audit(by, 'schedule', 'presence', id); }
  function saveCfg(b, by) {
    const c = cfg(), num = (v, lo, hi) => { v = +v; return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined; };
    if (b.lat !== undefined) c.lat = b.lat === null || b.lat === '' ? null : num(b.lat, -90, 90);
    if (b.lng !== undefined) c.lng = b.lng === null || b.lng === '' ? null : num(b.lng, -180, 180);
    ['radius', 'maxAcc', 'grace', 'otMin', 'earlyGrace', 'selfieDays'].forEach(k => { if (b[k] !== undefined) { const v = num(b[k], 0, 100000); if (v !== undefined) c[k] = v; } });
    if (Array.isArray(b.ips)) c.ips = b.ips.map(s => String(s).trim()).filter(Boolean).slice(0, 50);
    if (typeof b.trustProxy === 'boolean') c.trustProxy = b.trustProxy;
    if (Array.isArray(b.shifts)) c.shifts = b.shifts.filter(s => s && s.id && /^\d{1,2}:\d{2}$/.test(s.start) && /^\d{1,2}:\d{2}$/.test(s.end)).map(s => ({ id: String(s.id).slice(0, 10), name: String(s.name || s.id).slice(0, 30), start: s.start, end: s.end }));
    if (b.defShift) c.defShift = b.defShift; if (Array.isArray(b.defDays)) c.defDays = b.defDays.map(Number);
    c.trial = !!b.trial; // أي حفظ من شاشة الإعدادات = إعدادات حقيقية، فوضع التجربة يتلغى
    setS('presence', c); refresh(); audit(by, 'presence-settings', 'presence', ''); return c;
  }
  /* حسابات الموظفين: حساب لكل موظف يسجل بيه من موبايله */
  function makeAccounts(ids, by) {
    const out = [];
    for (const S of (HD.STAFF || []).filter(s => !ids || ids.includes(s.id))) {
      const un = S.id.toLowerCase(); if (db.prepare('SELECT 1 FROM users WHERE username=?').get(un)) continue;
      const pw = genPw(), salt = crypto.randomBytes(16).toString('hex');
      db.prepare("INSERT INTO users(username,name,unit,grp,pages,home,admin,salt,pass,must_change,active,created,pages_locked,staff_id) VALUES(?,?,?,?,?,?,0,?,?,1,1,?,1,?)").run(un, S.name, 'employee', 'الموظفين', JSON.stringify(['emp.html', 'checkin.html']), 'emp.html', salt, hashPw(pw, salt), Date.now(), S.id);
      out.push({ id: S.id, name: S.name, dept: S.dept, username: un, pw });
    }
    if (out.length) { audit(by, 'emp-accounts', 'users', out.length + ' حساب'); refresh(); }
    return out;
  }
  function resetEmp(id, by) { const u = db.prepare('SELECT * FROM users WHERE staff_id=?').get(id); if (!u) return null; const pw = genPw(), salt = crypto.randomBytes(16).toString('hex'); db.prepare('UPDATE users SET salt=?, pass=?, must_change=1 WHERE id=?').run(salt, hashPw(pw, salt), u.id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id); audit(by, 'reset-pw', 'users', u.username); return { username: u.username, pw, name: u.name }; }
  const accounts = () => db.prepare('SELECT id, username, name, staff_id, active, must_change, last_login FROM users WHERE staff_id IS NOT NULL').all();
  const monthOf = (id, t) => monthSummary(id, t ? Math.min(Date.now(), new Date(new Date(+t).getFullYear(), new Date(+t).getMonth() + 1, 0, 23).getTime()) : Date.now());

  // يوم كامل لكل الموظفين المسجلين (للتقرير اليومي) — d = 'YYYY-MM-DD'
  function dayAll(d) {
    const [y, m, dd] = String(d).split('-').map(Number), d0 = new Date(y, m - 1, dd).getTime(), now = Date.now();
    return enrolled().map(id => { const S = staff(id) || {}, sc = sched(id); return Object.assign({ id, name: S.name || id, dept: S.dept || '', shiftName: sc.name }, dayReport(id, d0, now)); });
  }
  const api = { roster, saveRoster, swap, week, publishDuty, dayAll, cfg, saveCfg, punch, me, board, events, selfiePath, devices, decide, setSched, sched, makeAccounts, resetEmp, accounts, monthOf, clientIp, refresh, leavesOf };
  // employee.js و integrations.js يوصلوا للنسخة الشغالة من هنا (require('./presence.js').current) باش يحدّثوا سجل الحضور
  module.exports.current = api;
  return api;
};
