/* خادم منظومة مستشفى بيروت — قاعدة بيانات مركزية + حسابات الأقسام + الصلاحيات + التحديث اللحظي
   التشغيل:  node server/app.js        (من فولدر hosp)
   يشتغل على الشبكة الداخلية: كل أجهزة المستشفى تفتح http://<IP-السيرفر>:8767 */
'use strict';
process.removeAllListeners('warning');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');
const { DatabaseSync } = require('node:sqlite');
const ACCESS = require('./access.js');

const ROOT = path.resolve(__dirname, '..'), WEB = path.join(ROOT, 'demo'), DATA = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const PORT = +process.env.PORT || 8767;
fs.mkdirSync(path.join(DATA, 'backups'), { recursive: true });

/* ===== قاعدة البيانات ===== */
const db = new DatabaseSync(path.join(DATA, 'hospital.db'));
db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE, name TEXT, unit TEXT, grp TEXT, pages TEXT, home TEXT, admin INTEGER DEFAULT 0, salt TEXT, pass TEXT, must_change INTEGER DEFAULT 1, active INTEGER DEFAULT 1, last_login INTEGER, created INTEGER);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER, created INTEGER, expires INTEGER, ip TEXT);
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS items(coll TEXT, id TEXT, v TEXT, seq INTEGER, PRIMARY KEY(coll, id));
CREATE INDEX IF NOT EXISTS items_seq ON items(coll, seq);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, at INTEGER, user TEXT, unit TEXT, action TEXT, coll TEXT, ref TEXT, ip TEXT);
CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT);`);
const meta = (k, v) => v === undefined ? (db.prepare('SELECT v FROM meta WHERE k=?').get(k) || {}).v : db.prepare('INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v));
let VER = +(meta('ver') || 0), SEQ = +((db.prepare('SELECT MAX(seq) m FROM items').get() || {}).m || 0);

/* ===== الهيكل والحسابات (من نفس ملف الهيكل التنظيمي اللي تستخدمه الواجهة) ===== */
global.window = global; global.AB = { todayKey: () => '' }; global.HD = {};
eval(fs.readFileSync(path.join(WEB, 'js', 'org.js'), 'utf8'));
const ORG = global.ORG;
// شاشات إضافية يحتاجها كل قسم في شغله اليومي (غير بنود الخطاب)
const EXTRA = {
  director: ['*'], it: ['*'],
  secretary: ['org.html'], media: ['complaints.html', 'queue.html'],
  staff: ['staff.html', 'payroll.html', 'attendance.html', 'org.html', 'presence.html', 'report-day.html'],
  security: ['monitor.html'],
  reception: ['certs.html', 'patients.html', 'access.html', 'messages.html', 'care.html', 'checkups.html', 'queue.html', 'records.html'],
  visitors: ['access.html'], maint: ['devices.html'],
  treasury: ['billing.html', 'payroll.html', 'reports.html'], accounts: ['reports.html', 'billing.html', 'payroll.html'], journal: ['accounting.html'], corp: ['billing.html'], bank: ['accounting.html'], diff: ['billing.html'],
  stores: ['stock.html', 'expiry.html', 'pharmacy.html'], or: ['records.html', 'housekeeping.html'], nursing: ['nurse.html', 'nurseapp.html', 'medrec.html', 'wards.html', 'education.html', 'room.html'],
  medaff: ['records.html', 'certs.html'], supervisor: ['records.html'],
  archive: ['certs.html', 'records.html', 'patients.html'], contract: ['doctors.html', 'payroll.html'], inpatient: ['education.html', 'nursing.html', 'nurseapp.html', 'records.html'], cssd: ['surgery.html'],
  icu: ['records.html', 'medrec.html', 'nursing.html', 'nurseapp.html'], ipc: ['lab.html', 'icu.html', 'wards.html'], lab: ['records.html', 'bloodbank.html', 'lab.html?t=rad'], rad: ['lab.html?t=rad'],
  opd: ['certs.html', 'records.html', 'telemed.html', 'followup.html', 'chronic.html', 'physio.html', 'vaccines.html', 'dialysis.html', 'doctors.html'],
  pharm: ['stock.html', 'medrec.html?t=ph', 'chronic.html', 'expiry.html', 'stores.html'], amb: ['ambulance.html', 'er.html'],
};
function unitAccounts() {
  const out = {};
  ORG.TREE.forEach(g => (g.depts || g.groups.flatMap(x => x.depts)).forEach(d => {
    const a = out[d.k] || (out[d.k] = { unit: d.k, name: d.n, grp: g.name, home: d.href, pages: new Set() });
    a.pages.add(d.href); d.items.forEach(i => a.pages.add(i[1]));
  }));
  Object.values(out).forEach(a => (EXTRA[a.unit] || []).forEach(p => a.pages.add(p)));
  Object.values(out).forEach(a => a.pages.add('docs.html')); // كل قسم يشوف المستندات اللي طلعت منه ويلغي الغلط
  // صفحة فيها تبويبات: لو القسم بيته تبويب معيّن، الرابط العام للصفحة يتحول لتبويبه هو (السكرتارية ما تشوفش لوحة المدير)
  Object.values(out).forEach(a => { const [hf, hq] = a.home.split('?'); if (hq && a.pages.has(hf)) { a.pages.delete(hf); a.pages.add(a.home); } });
  out.screens = { unit: 'screens', name: 'شاشات الانتظار والكشك', grp: 'شاشات عامة', home: 'queue.html', pages: new Set(['queue.html', 'kiosk.html']) };
  return out;
}
const hashPw = (p, salt) => crypto.scryptSync(p, salt, 32).toString('hex');
const genPw = () => { const A = 'abcdefghjkmnpqrstuvwxyz', D = '23456789'; const r = n => crypto.randomInt(n); return A[r(23)].toUpperCase() + A[r(23)] + A[r(23)] + '-' + [0, 0, 0, 0].map(() => D[r(8)]).join('') + '-' + A[r(23)] + A[r(23)]; };
function ensureAccounts() {
  const acc = unitAccounts(), created = [];
  const ins = db.prepare('INSERT INTO users(username,name,unit,grp,pages,home,admin,salt,pass,must_change,active,created) VALUES(?,?,?,?,?,?,?,?,?,1,1,?)');
  try { db.exec('ALTER TABLE users ADD COLUMN pages_locked INTEGER'); } catch (e) {}
  try { db.exec('ALTER TABLE users ADD COLUMN doctor_id TEXT'); } catch (e) {} // حساب طبيب: مربوط بطبيب واحد من قائمة الأطباء
  const upd = db.prepare('UPDATE users SET pages=?, home=?, grp=? WHERE username=? AND pages_locked IS NULL');
  const add = (username, name, unit, grp, pages, home, admin) => {
    const ex = db.prepare('SELECT id FROM users WHERE username=?').get(username);
    if (ex) { upd.run(JSON.stringify(pages), home, grp, username); return; }
    const pw = genPw(), salt = crypto.randomBytes(16).toString('hex');
    ins.run(username, name, unit, grp, JSON.stringify(pages), home, admin ? 1 : 0, salt, hashPw(pw, salt), Date.now());
    created.push([username, pw, name, grp]);
  };
  add('admin', 'مدير المنظومة', 'it', 'الإدارة العامة', ['*'], 'index.html', 1);
  // الحساب الأعلى (Super Admin): يشوف كل شي، وهو اللي ينشئ المستخدمين ويعطيهم الصلاحيات
  add('super', 'المدير الأعلى للمنظومة', 'it', 'الإدارة العامة', ['*'], 'accounts.html', 1);
  // حسابات الأقسام: حتى لو تشوف كل الشاشات (المدير العام، التقنية) ما تديرش الحسابات — هذا للحساب الأعلى بس
  Object.values(acc).forEach(a => add(a.unit, a.name, a.unit, a.grp, [...a.pages], a.home, false));
  if (!meta('roles_v1')) { // مرة وحدة: الحسابات القديمة اللي أخذت "مدير منظومة" لأنها تشوف كل الشاشات ترجع حسابات عادية
    db.prepare("UPDATE users SET admin=0 WHERE admin=1 AND username NOT IN ('admin','super') AND username IN (" + Object.keys(acc).map(() => '?').join(',') + ')').run(...Object.keys(acc));
    meta('roles_v1', Date.now());
  }
  if (created.length) {
    // ملف كلمات المرور يتكتب جنب قاعدة البيانات لو السيرفر شغال على فولدر بيانات ثاني (DATA_DIR)، وإلا في فولدر المشروع زي ما كان
    const f = path.join(process.env.DATA_DIR ? DATA : ROOT, 'حسابات-الأقسام.txt');
    const old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '﻿حسابات أقسام مستشفى بيروت — كلمات المرور المؤقتة\nكل حساب يطلب تغيير كلمة المرور أول ما يدخل. احتفظ بالملف هذا في مكان آمن واحذفه بعد ما توزّع الحسابات.\n' + '='.repeat(60) + '\n';
    fs.writeFileSync(f, old + `\n[${new Date().toLocaleString('en-GB')}]\n` + created.map(([u, p, n, g]) => `${n}  (${g})\n   اسم المستخدم: ${u}\n   كلمة المرور:   ${p}\n`).join('\n'));
    console.log(`  ✓ تم إنشاء ${created.length} حساب — كلمات المرور في ملف: حسابات-الأقسام.txt`);
  }
}
ensureAccounts();
const MAP = ACCESS.build(WEB); // خريطة البيانات: كل شاشة شن تقرا وتكتب
const keyCache = new Map();
const keysOf = u => { const ck = u.id + '|' + u.admin + '|' + u.pages; if (!keyCache.has(ck)) keyCache.set(ck, u.admin ? null : ACCESS.keysFor(MAP, u.pagesArr)); return keyCache.get(ck); };

/* ===== الجلسات ===== */
const SESSION_H = 12;
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(x => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
try { db.exec('ALTER TABLE sessions ADD COLUMN as_by TEXT'); } catch (e) {}
function userOf(req) {
  const t = cookies(req).sid; if (!t) return null;
  const s = db.prepare('SELECT * FROM sessions WHERE token=?').get(t); if (!s || s.expires < Date.now()) return null;
  const u = db.prepare('SELECT * FROM users WHERE id=? AND active=1').get(s.user_id); if (!u) return null;
  u.pagesArr = JSON.parse(u.pages || '[]'); u.token = t;
  // تطبيق الطبيب على الموبايل: كل طبيب عنده doc.html وحدها (حساب طبيب، موظف طبيب، أو قسم العيادات)
  if (!u.pagesArr.includes('*') && !u.pagesArr.includes('doc.html') && (u.doctor_id || u.unit === 'opd' || (u.staff_id && ((HDATA.STAFF || []).find(s => s.id === u.staff_id) || {}).role === 'doctor'))) { u.pagesArr.push('doc.html'); u.pages = JSON.stringify(u.pagesArr); }
  // موظف طبيب: مربوط بطبيبه في قائمة الأطباء (العيادة والطلبات باسمه هو بس) ويفتح العيادة • موظفة تمريض: تمريض العيادات (القياسات قبل الكشف)
  if (u.staff_id && !u.pagesArr.includes('*')) {
    const S = (HDATA.STAFF || []).find(s => s.id === u.staff_id) || {}, add = p => { if (!u.pagesArr.includes(p)) u.pagesArr.push(p); };
    if (S.role === 'doctor') { if (!u.doctor_id && S.doc && (HDATA.DOCTORS || []).some(D => D.id === S.doc)) u.doctor_id = S.doc; add('clinic.html'); add('certs.html'); }
    if (S.role === 'nurse') { add('triage.html'); add('nurseapp.html'); }
    u.pages = JSON.stringify(u.pagesArr);
  }
  if (!u.pagesArr.includes('*') && u.unit === 'opd') { if (!u.pagesArr.includes('triage.html')) u.pagesArr.push('triage.html'); u.pages = JSON.stringify(u.pagesArr); } // قسم العيادات يشوف تمريض العيادات
  if (s.as_by) { u.as_by = s.as_by; u.must_change = 0; } // دخول تجريبي من لوحة التجارب (مدير المنظومة)
  return u;
}
/* ===== لوحة التجارب: الحساب الأعلى بس يدخل بأي حساب بضغطة، ويرجع لحسابه =====
   مقفولة افتراضياً — ما تنفتحش إلا من الحساب الأعلى، وما فيش أي دخول بدون كلمة مرور */
const testingOn = () => { const r = db.prepare("SELECT v FROM meta WHERE k='testing'").get(); return !!r && r.v === 'on'; };
const isMgr = u => !!u && (u.admin || (u.pagesArr || []).includes('*')); // يشوف كل شي (المدير العام، التقنية، الحساب الأعلى)
const BACK_BTN = '<div id="as-back" style="position:fixed;top:10px;left:10px;z-index:99999;display:flex;gap:6px;align-items:center;background:#7c2d12;color:#fff;border-radius:14px;padding:6px 6px 6px 12px;font:600 13px \'IBM Plex Sans Arabic\',Tahoma,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.3)">🧪 تجربة: __NAME__<button onclick="fetch(\'/api/as-back\',{method:\'POST\'}).then(r=>r.json()).then(j=>location.replace(j.go||\'/\'))" style="border:0;border-radius:10px;background:#fff;color:#7c2d12;font:700 12.5px inherit;font-family:inherit;padding:6px 10px;cursor:pointer">↩ رجوع للوحة التجارب</button></div>';
const pub = u => ({ id: u.id, patient_mrn: u.patient_mrn || null, room_bed: u.room_bed || null, staff_id: u.staff_id || null, doctor_id: u.doctor_id || null, username: u.username, name: u.name, unit: u.unit, grp: u.grp, home: u.home, admin: !!u.admin, super: !!u.admin, pages: u.pagesArr, must_change: !!u.must_change });
const TABBED = { 'finance.html': 'tr', 'director.html': 'dash', 'security.html': 'sec', 'support.html': 'it', 'lab.html': 'lab', 'medrec.html': 'rec' };
function canPage(u, file, t) {
  if (u.admin || u.pagesArr.includes('*')) return true;
  if (!t && TABBED[file]) { // بدون تبويب: مسموح لو عنده أي تبويب في الصفحة (الواجهة تحوّله لتبويبه)
    return u.pagesArr.some(p => p.split('?')[0] === file);
  }
  return u.pagesArr.some(p => { const [f, q] = p.split('?'); let pt = q && new URLSearchParams(q).get('t'); if (!pt && TABBED[f]) pt = TABBED[f]; return f === file && (!pt || !t || pt === t); });
}
const loop = req => /^(127\.|::1$|::ffff:127\.)/.test(req.socket.remoteAddress || '');
// جاي من الرابط العام: cloudflared على نفس الجهاز يحط CF-Connecting-IP
const viaTunnel = req => loop(req) && !!req.headers['cf-connecting-ip'];
// العنوان الثابت (Worker على workers.dev): يبعت IP الزائر والعنوان الثابت مع مفتاح سري من فولدر البيانات (edge.key)
let EDGE = { k: null, at: 0 };
const edgeKey = () => { if (Date.now() - EDGE.at > 60000) { try { EDGE = { k: fs.readFileSync(path.join(DATA, 'edge.key'), 'utf8').trim(), at: Date.now() }; } catch (e) { EDGE = { k: '', at: Date.now() }; } } return EDGE.k; };
const viaEdge = req => viaTunnel(req) && !!edgeKey() && String(req.headers['x-bh-key'] || '') === edgeKey();
const ipOf = req => viaEdge(req) && req.headers['x-bh-ip'] ? String(req.headers['x-bh-ip']).trim() : viaTunnel(req) ? String(req.headers['cf-connecting-ip']).trim() : (req.socket.remoteAddress || '').replace('::ffff:', '');
const publicHost = req => viaEdge(req) && /^[a-z0-9.-]+$/i.test(req.headers['x-bh-host'] || '') ? req.headers['x-bh-host'] : req.headers.host;
const audit = (u, action, coll, ref, req) => db.prepare('INSERT INTO audit(at,user,unit,action,coll,ref,ip) VALUES(?,?,?,?,?,?,?)').run(Date.now(), u ? u.username : '-', u ? u.unit : '-', action, coll || '', String(ref || '').slice(0, 200), req ? ipOf(req) : '');

/* ===== حالة المنظومة (نفس شكل المخزن في الواجهة) ===== */
/* ===== التحميل الخفيف: كل شاشة تاخذ البيانات "الحية" بس =====
   الحي = آخر HOT_DAYS يوم (افتراضي 60) + أي شي لسه مفتوح (فاتورة مستحقة، طلب ما خلصش، مريض منوّم…) مهما كان قديم.
   الباقي (التاريخ) محفوظ كامل في قاعدة البيانات ويوصل بالبحث والصفحات (1-2-3…) من /api/hist — ما يتحملش مع كل شاشة */
const HOT_DAYS = Math.max(7, +process.env.HOT_DAYS || 60);
const FINAL = ['paid', 'done', 'closed', 'resolved', 'delivered', 'returned', 'given', 'held', 'cancel', 'cancelled', 'canceled', 'settled', 'rejected', 'discharged', 'out', 'posted', 'issued', 'received', 'approved', 'no-show', 'noshow', 'left'];
const FINAL_SQL = FINAL.map(s => `'${s}'`).join(',');
const hotSince = () => Date.now() - HOT_DAYS * 864e5;
const HOT_WHERE = `(json_extract(v,'$.at') IS NULL OR json_extract(v,'$.at') >= ? OR (json_extract(v,'$.status') IS NOT NULL AND json_extract(v,'$.status') NOT IN (${FINAL_SQL})))`;
function state(keys) { // keys = البيانات المسموحة للحساب (null = كل شي)
  const d = {}, ok = k => ACCESS.allowed(keys, k);
  for (const r of db.prepare('SELECT k,v FROM kv').all()) if (ok(r.k)) d[r.k] = JSON.parse(r.v);
  for (const r of db.prepare(`SELECT coll,v FROM items WHERE ${HOT_WHERE} ORDER BY coll, seq`).all(hotSince())) if (ok(r.coll)) (d[r.coll] || (d[r.coll] = [])).push(JSON.parse(r.v));
  return d;
}
/* البحث في التاريخ: قائمة واحدة أو أكثر، بحث نصي، أرقام ملفات المرضى، تاريخ من/إلى، فلاتر حقول، صفحات */
const FIELD = /^[a-zA-Z_]\w{0,30}$/;
function hist(keys, q) {
  let colls = String(q.get('c') || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 30);
  if (!colls.length) return { error: 'حدد القائمة' };
  const okC = c => /^\w{1,40}$/.test(c) && ACCESS.allowed(keys, c);
  if (q.get('soft') === '1') { colls = colls.filter(okC); if (!colls.length) return { total: 0, offset: 0, limit: 0, items: [] }; } // الملف الطبي: ياخذ اللي من صلاحية الحساب بس
  else if (colls.some(c => !okC(c))) return { error: 'القائمة مش من صلاحية حسابك', status: 403 };
  const W = [`coll IN (${colls.map(() => '?').join(',')})`], P = [...colls];
  const scope = q.get('scope') || 'old'; if (scope === 'old') { W.push(`NOT ${HOT_WHERE}`); P.push(hotSince()); }
  const mrns = String(q.get('mrns') || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 200);
  const text = String(q.get('q') || '').trim().slice(0, 80);
  if (q.get('mrn') === '1' && mrns.length) { W.push(`json_extract(v,'$.mrn') IN (${mrns.map(() => '?').join(',')})`); P.push(...mrns); }
  else if (text || mrns.length) { const ors = []; if (text) { ors.push(`v LIKE ? ESCAPE '!'`); P.push('%' + text.replace(/[!%_]/g, m => '!' + m) + '%'); } if (mrns.length) { ors.push(`json_extract(v,'$.mrn') IN (${mrns.map(() => '?').join(',')})`); P.push(...mrns); } W.push('(' + ors.join(' OR ') + ')'); }
  if (+q.get('from')) { W.push(`json_extract(v,'$.at') >= ?`); P.push(+q.get('from')); }
  if (+q.get('to')) { W.push(`json_extract(v,'$.at') <= ?`); P.push(+q.get('to')); }
  for (const [kind, op] of [['eq', 'IN'], ['ne', 'NOT IN']]) {
    let f = {}; try { f = JSON.parse(q.get(kind) || '{}') || {}; } catch (e) {}
    for (const [k, v] of Object.entries(f)) { if (!FIELD.test(k)) continue; const vals = (Array.isArray(v) ? v : [v]).slice(0, 20).map(String); if (!vals.length) continue;
      W.push(op === 'IN' ? `CAST(json_extract(v,'$.${k}') AS TEXT) IN (${vals.map(() => '?').join(',')})` : `(json_extract(v,'$.${k}') IS NULL OR CAST(json_extract(v,'$.${k}') AS TEXT) NOT IN (${vals.map(() => '?').join(',')}))`); P.push(...vals); }
  }
  const where = W.join(' AND '), limit = Math.min(2000, Math.max(1, +q.get('limit') || 10)), offset = Math.max(0, +q.get('offset') || 0);
  const total = db.prepare(`SELECT COUNT(*) n FROM items WHERE ${where}`).get(...P).n;
  const rows = db.prepare(`SELECT coll, v FROM items WHERE ${where} ORDER BY COALESCE(json_extract(v,'$.at'),0) DESC, seq DESC LIMIT ? OFFSET ?`).all(...P, limit, offset);
  return { total, offset, limit, items: rows.map(r => Object.assign(JSON.parse(r.v), colls.length > 1 ? { _c: r.coll } : {})) };
}
const putItem = db.prepare('INSERT INTO items(coll,id,v,seq) VALUES(?,?,?,?) ON CONFLICT(coll,id) DO UPDATE SET v=excluded.v');
const delItem = db.prepare('DELETE FROM items WHERE coll=? AND id=?');
const setKv = db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
const delKv = db.prepare('DELETE FROM kv WHERE k=?');
const getItem = db.prepare('SELECT v FROM items WHERE coll=? AND id=?'), getKv = db.prepare('SELECT v FROM kv WHERE k=?');
const itemOf = (c, id) => { const r = getItem.get(c, String(id)); return r ? JSON.parse(r.v) : null; };
const kvOf = k => { const r = getKv.get(k); return r ? JSON.parse(r.v) : null; };

/* ===== حماية من حقن الكود: أي نص يدخله مستخدم أو مريض (اسم، ملاحظة، رسالة واتساب) ما يقدرش يصير وسم HTML =====
   "<" قبل حرف يتبدل بـ "‹" (القيم الطبية مثل "<7" تبقى زي ما هي) و علامة " تتبدل بـ ” باش ما تكسرش خصائص HTML */
const SAFE = s => s.replace(/<(?=[A-Za-z\/!?])/g, '‹').replace(/"/g, '”');
function clean(v) {
  if (typeof v === 'string') return SAFE(v);
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = clean(v[i]); return v; }
  if (v && typeof v === 'object') { for (const k of Object.keys(v)) v[k] = clean(v[k]); return v; }
  return v;
}
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
// تعديل جزئي لكائن (الأسرّة، الحضور، الرواتب…): كل جهاز يبعت الحقول اللي غيّرها بس — تعديلين في نفس الوقت على سريرين ما يمسحوش بعض
function mergeInto(cur, changes) {
  const root = isObj(cur) ? cur : {};
  for (const ch of changes || []) {
    if (!ch || !Array.isArray(ch.p) || !ch.p.length || ch.p.length > 3) continue;
    let o = root; for (const k of ch.p.slice(0, -1)) { if (!isObj(o[k])) o[k] = {}; o = o[k]; }
    const last = String(ch.p[ch.p.length - 1]);
    if (ch.d) delete o[last]; else o[last] = ch.v;
  }
  return root;
}

/* ===== أرقام المستندات (INV-…، JE-…، PV-…، RX-…): السيرفر يضمن إن ما فيش رقمين متشابهين =====
   الجهاز يقترح رقم؛ لو الرقم مستخدم من جهاز ثاني، السيرفر يعطيه الرقم اللي بعده ويرجّعه للجهاز */
const noIdx = new Map();
function idxOf(c) {
  if (!noIdx.has(c)) { const m = new Map(); for (const r of db.prepare('SELECT id, v FROM items WHERE coll=?').all(c)) { const v = JSON.parse(r.v); m.set(String((v && v.no) || r.id), r.id); } noIdx.set(c, m); }
  return noIdx.get(c);
}
function nextNo(idx, no) {
  const m = /^(.*?)(\d+)$/.exec(no); if (!m) return no + '-' + crypto.randomBytes(2).toString('hex');
  let max = +m[2]; for (const k of idx.keys()) if (k.startsWith(m[1])) { const r = k.slice(m[1].length); if (/^\d+$/.test(r)) max = Math.max(max, +r); }
  return m[1] + String(max + 1).padStart(m[2].length, '0');
}
function applyOps(ops) {
  const fixed = []; // عناصر السيرفر عدّل رقمها — ترجع للجهاز اللي بعتها
  db.exec('BEGIN');
  try {
    for (const o of ops) {
      if (typeof o.c !== 'string' || o.c.length > 80) continue;
      if (o.v !== undefined) o.v = clean(o.v);
      if (o.op === 'put') {
        const id = String(o.id), v = o.v, ex = itemOf(o.c, id);
        if (isObj(v) && typeof v.no === 'string') {
          const idx = idxOf(o.c), holder = idx.get(v.no), exNo = ex && (ex.no || null);
          if (holder && holder !== id) { v.no = ex && exNo && idx.get(exNo) === id ? exNo : nextNo(idx, v.no); fixed.push(o); }
          if (exNo && exNo !== v.no && idx.get(exNo) === id) idx.delete(exNo);
          idx.set(v.no, id);
        }
        putItem.run(o.c, id, JSON.stringify(v), ++SEQ);
      } else if (o.op === 'del') {
        const ex = noIdx.has(o.c) && itemOf(o.c, o.id); if (ex) { const k = String(ex.no || o.id); if (noIdx.get(o.c).get(k) === String(o.id)) noIdx.get(o.c).delete(k); }
        delItem.run(o.c, String(o.id));
      } else if (o.op === 'list') { noIdx.delete(o.c); const keep = new Set((o.v || []).map((it, i) => String((it && it.id) || '_' + i))); for (const r of db.prepare('SELECT id FROM items WHERE coll=? AND ' + HOT_WHERE).all(o.c, hotSince())) if (!keep.has(r.id)) delItem.run(o.c, r.id); (o.v || []).forEach((it, i) => putItem.run(o.c, (it && it.id) || '_' + i, JSON.stringify(it), ++SEQ)); }
      else if (o.op === 'set') { if (o.v === undefined || o.v === null) delKv.run(o.c); else setKv.run(o.c, JSON.stringify(o.v)); }
      else if (o.op === 'merge') setKv.run(o.c, JSON.stringify(mergeInto(kvOf(o.c), o.v)));
    }
    meta('ver', ++VER); db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); noIdx.clear(); throw e; }
  return fixed;
}

/* ===== قواعد العمل على السيرفر: الشاشة ممكن تتلاعب، السيرفر لا =====
   كل تغيير مرفوض يرجع سببه للجهاز ويتسجل في سجل العمليات */
const PAY_STEPS = ['draft', 'reviewed', 'approved', 'paid', 'sent'];
const PAY_ROLE = { reviewed: ['accounts'], approved: ['director'], paid: ['treasury'], sent: ['staff'] }; // مين يعتمد كل مرحلة
const monthKey = (t = Date.now()) => { const x = new Date(t); return x.getFullYear() + '-' + (x.getMonth() + 1); };
const payEff = p => (!isObj(p) || (p.month && p.month !== monthKey())) ? 'draft' : (p.status || 'draft'); // شهر جديد = مسودة جديدة
const STAGE_NAME = { reviewed: 'المراجعة (قسم الحسابات)', approved: 'الاعتماد (المدير العام)', paid: 'التحويل (الخزينة)', sent: 'إرسال القسائم (شؤون العاملين)' };
const FIN_COLLS = new Set(['invoices', 'je', 'payv', 'approvals', 'claims']);
const dayKey = (t = Date.now()) => { const x = new Date(t); return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; }; // نفس AB.todayKey
// رصيد حساب من القيود + رصيد الافتتاح (الخزينة / المصرف)
const ledgerBal = (acc, k) => +(((kvOf('ls:hosp.fin.open') || {})[k]) || 0) + db.prepare("SELECT v FROM items WHERE coll='je'").all().reduce((t, r) => { const j = JSON.parse(r.v); return t + (j.dr === acc ? +j.amt || 0 : 0) - (j.cr === acc ? +j.amt || 0 : 0); }, 0);
/* إقفال الخزينة: مرة وحدة في اليوم، من الخزينة بس، والوقت من السيرفر. كل إقفال يتحفظ في log (اليوم ← وقت الإقفال)
   عشان أي حركة بعد الإقفال تتحسب على اليوم اللي بعده (AB.finDay) */
function closeRule(me, o) {
  if (!(me.admin || me.unit === 'treasury')) return 'إقفال الخزينة من الخزينة بس';
  const old = kvOf('ls:hosp.fin.closed') || {}, nw = o.op === 'set' ? o.v : o.op === 'merge' ? mergeInto(JSON.parse(JSON.stringify(old)), o.v) : null;
  if (!isObj(nw)) return 'الإقفال ما يتمسحش';
  const day = dayKey(); if (old.day === day && !me.admin) return 'الخزينة اتقفلت اليوم من قبل — ' + (old.by || '');
  const log = Object.assign({}, old.log || {}); if (old.day && old.at) log[old.day] = old.at;
  o.op = 'set'; o.v = Object.assign({}, nw, { day, at: Date.now(), by: me.name || me.username, log }); return null;
}
function guard(me, ops) {
  const ok = [], why = [];
  const canBill = me.admin || me.unit === 'treasury'; // تأكيد الدفع والمرتجع على الفواتير المدفوعة: الخزينة بس (التأمين والحسابات يشوفوا الفواتير وما يقبضوش)
  const spent = {}; // الصرف داخل نفس التغيير (رواتب فيها أكثر من إذن) ينحسب على الرصيد مع بعض
  const money = v => typeof v === 'number' && Number.isFinite(v) && v > 0;
  for (const o of ops) {
    let bad = null;
    // السجلات المالية ما تنمسحش وما تتبدلش كقائمة كاملة (القائمة الكاملة كانت تعدّي من غير ما تتفحص قواعدها)
    if (FIN_COLLS.has(o.c) && (o.op === 'del' || o.op === 'list') && !me.admin) bad = 'حذف أو استبدال السجلات المالية ممنوع';
    else if (o.c === 'seeded') { // وضع المنظومة: لو اتغير من «تشغيل فعلي» يطفّي فحص الرصيد ويخلّي جهاز المدير يمسح البيانات
      if (!me.admin) bad = 'وضع المنظومة يغيّره مدير المنظومة بس';
      else if (kvOf('seeded') === 'live' && o.v !== 'live') bad = 'المنظومة في التشغيل الفعلي — ما ترجعش لبيانات العرض';
    }
    else if (o.c === 'ls:hosp.fin.open' && !(me.admin || me.unit === 'director')) bad = 'أرصدة الافتتاح يحددها المدير العام بس';
    else if (o.c === 'ls:hosp.fin.closed') bad = closeRule(me, o);
    else if (o.c === 'invoices' && o.op === 'put' && isObj(o.v)) {
      const ex = itemOf('invoices', o.id), was = !!ex && ex.status === 'paid', now = o.v.status === 'paid';
      if ((was !== now || (was && JSON.stringify(ex) !== JSON.stringify(o.v))) && !canBill) bad = 'الدفع وتعديل الفواتير المدفوعة من الخزينة بس — الكشك وتطبيق المريض يبعتوا طلب دفع';
      else if (was && !me.admin && (!now || ex.paidAt !== o.v.paidAt || JSON.stringify(ex.items) !== JSON.stringify(o.v.items))) bad = 'الفاتورة ' + (ex.no || '') + ' مدفوعة من قبل — حدّث الشاشة'; // جهاز ثاني (أو ضغطة قديمة) يدفعها مرة ثانية ← القيد يتكرر
    } else if (o.c === 'je' && o.op === 'put' && itemOf('je', o.id) && !me.admin) bad = 'القيد بعد ما يتسجل ما يتعدلش — دير قيد تسوية';
    else if (o.c === 'je' && o.op === 'put' && isObj(o.v)) {
      if (!money(o.v.amt) || !o.v.dr || !o.v.cr || typeof o.v.dr !== 'string' || typeof o.v.cr !== 'string' || o.v.dr === o.v.cr) bad = 'القيد لازم فيه مبلغ موجب وحسابين مختلفين';
      else { o.v.user = me.name || me.username; if (!me.admin) o.v.at = Date.now(); } // اسم الحساب ووقت القيد من السيرفر (ما يتزوّرش ولا يرجع لتاريخ قديم)
    }
    else if (o.c === 'payv' && o.op === 'put' && isObj(o.v)) {
      const ex = itemOf('payv', o.id), toPaid = o.v.status === 'paid' && (!ex || ex.status !== 'paid');
      if (!money(o.v.amt)) bad = 'مبلغ إذن الصرف لازم يكون رقم موجب';
      else if (ex && ex.status === 'paid' && !me.admin && JSON.stringify(ex) !== JSON.stringify(o.v)) bad = 'إذن الصرف ' + (ex.no || '') + ' انصرف من قبل — ما يتعدلش ولا ينصرف مرة ثانية';
      else if (ex && !me.admin && (ex.kind || '') !== (o.v.kind || '')) bad = 'نوع إذن الصرف ما يتغيرش';
      else if (ex && ex.appr && !me.admin && (+ex.amt !== +o.v.amt || ex.to !== o.v.to || ex.appr !== o.v.appr)) bad = 'إذن الصرف ' + (ex.no || '') + ' معتمد — المبلغ والجهة ما يتغيروش (اطلب اعتماد جديد)';
      else if (!ex && o.v.po && db.prepare("SELECT v FROM items WHERE coll='payv'").all().map(r => JSON.parse(r.v)).some(p => p.po === o.v.po && p.status !== 'rejected')) bad = 'أمر الشراء هذا عنده إذن صرف من قبل — حدّث الشاشة';
      else if (toPaid && !(me.admin || me.unit === 'treasury')) bad = 'صرف المدفوعات من الخزينة بس';
      else if (toPaid && o.v.kind === 'payroll' && payEff(kvOf('payroll')) !== 'approved' && !me.admin) bad = 'الرواتب تنصرف مرة وحدة بعد اعتماد المدير العام';
      else if (toPaid) {
        const amt = +o.v.amt;
        if (o.v.kind !== 'payroll') { // فوق حد الاعتماد: لازم اعتماد المدير العام لنفس الإذن (أو أمر الشراء)، والاعتماد يستعمل مرة وحدة
          const lim = +((kvOf('ls:hosp.fin.lim') || {}).amt) || 5000;
          if (amt > lim) { const PV = db.prepare("SELECT v FROM items WHERE coll='payv'").all().map(r => JSON.parse(r.v));
            const ap = o.v.appr && db.prepare("SELECT v FROM items WHERE coll='approvals'").all().map(r => JSON.parse(r.v)).find(a => a.no === o.v.appr && a.status === 'approved' && (+a.amt || 0) >= amt && (a.pv ? a.pv === o.v.id : a.po ? a.po === o.v.po : String(o.v.desc || '').includes(a.no)) && !PV.some(p => p.id !== o.v.id && p.appr === a.no && p.status === 'paid'));
            if (!ap) bad = 'إذن الصرف ' + (o.v.no || '') + ' فوق حد الاعتماد (' + lim + ' د.ل) — يحتاج اعتماد المدير العام'; }
        }
        if (!bad && kvOf('seeded') === 'live') { // الرصيد: ما ينصرفش أكثر من اللي في الخزينة أو المصرف (من القيود + رصيد الافتتاح) — الرواتب كمان
          const cash = o.v.method === 'نقدي', acc = cash ? 'الخزينة الرئيسية' : 'المصرف التجاري الوطني', bal = ledgerBal(acc, cash ? 'cash' : 'bank') - (spent[acc] || 0);
          if (amt > bal) bad = 'رصيد ' + (cash ? 'الخزينة' : 'المصرف') + ' (' + Math.round(bal) + ' د.ل) ما يكفيش لإذن الصرف ' + (o.v.no || '') + ' (' + amt + ' د.ل)';
          else spent[acc] = (spent[acc] || 0) + amt;
        }
      }
    } else if (o.c === 'bookings' && o.op === 'put' && isObj(o.v) && o.v.paid && !canBill) { // الزيارة «مدفوعة» تتعلم من الخزينة بس (لما الفاتورة تندفع)
      const ex = itemOf('bookings', o.id); if (!(ex && ex.paid)) bad = 'الزيارة تتعلم مدفوعة من الخزينة بس';
    } else if (o.c === 'payroll' && (o.op === 'set' || o.op === 'merge')) {
      const old = kvOf('payroll') || {}, nw = o.op === 'set' ? (o.v || {}) : mergeInto(JSON.parse(JSON.stringify(old)), o.v);
      const a = payEff(old), b = (isObj(nw) && nw.status) || 'draft', ai = PAY_STEPS.indexOf(a), bi = PAY_STEPS.indexOf(b);
      const stChanged = b !== (old.status || 'draft') || (nw.month || null) !== (old.month || null);
      if (!me.admin && stChanged && b !== a) {
        if (bi !== ai + 1) bad = 'مراحل الرواتب لازم تمشي بالترتيب';
        else if (!(PAY_ROLE[b] || []).includes(me.unit)) bad = 'مرحلة ' + (STAGE_NAME[b] || b) + ' مش من صلاحية حسابك';
      }
      if (!bad && !me.admin && ai >= 2 && JSON.stringify((isObj(nw) && nw.adj) || {}) !== JSON.stringify(old.adj || {})) bad = 'الرواتب معتمدة — ما يتعدلش الغياب والخصم بعد الاعتماد';
      if (!bad && !me.admin && ai >= 2 && JSON.stringify((isObj(nw) && nw.snap) || null) !== JSON.stringify(old.snap || null)) bad = 'الرواتب معتمدة — المبالغ المعتمدة ما تتغيرش';
    } else if (o.c === 'approvals' && o.op === 'put' && isObj(o.v)) { // قرار الاعتماد: المدير العام بس
      const ex = itemOf('approvals', o.id), dir = me.admin || me.unit === 'director';
      if (!dir && (ex ? ex.status !== o.v.status : (o.v.status || 'new') !== 'new')) bad = 'الاعتماد والرفض من المدير العام بس';
      else if (ex && ex.status !== 'new' && ex.status !== o.v.status && !me.admin) bad = 'الطلب هذا انقرر من قبل';
      else if (ex && !me.admin && ['amt', 'pv', 'po', 'k', 'no'].some(f => JSON.stringify(ex[f]) !== JSON.stringify(o.v[f]))) bad = 'طلب الاعتماد ما يتعدلش بعد ما يتبعت (المبلغ والإذن المربوط)';
    } else if (o.c === 'ls:hosp.fin.lim' && !(me.admin || me.unit === 'director')) bad = 'حد اعتماد المدير يغيّره المدير العام بس';
    else if (o.c === 'claims' && o.op === 'put' && isObj(o.v)) {
      const ex = itemOf('claims', o.id);
      if (!ex) { // مطالبة جديدة: ولا فاتورة فيها تكون في مطالبة ثانية (موظفين في نفس اللحظة ← الثاني يترفض)
        const inv = new Set((o.v.inv || []).map(String)), taken = db.prepare("SELECT v FROM items WHERE coll='claims'").all().map(r => JSON.parse(r.v)).filter(c => c.status !== 'rejected' && (c.inv || []).some(i => inv.has(String(i))));
        if (taken.length) bad = 'فيه فواتير انطالبت من قبل في ' + taken.map(c => c.no).join('، ') + ' — حدّث الشاشة';
      } else if (ex.status === 'settled' && JSON.stringify(ex) !== JSON.stringify(o.v) && !me.admin) bad = 'المطالبة ' + (ex.no || '') + ' مسددة من قبل';
    } else if (o.c === 'guests' && (o.op === 'merge' || o.op === 'set')) { // رقم ملف مستخدم لمريض ثاني ← يترفض (ما يمسحش ملف المريض الأول)
      const cur = kvOf('guests') || {}, news = o.op === 'set' ? Object.entries(isObj(o.v) ? o.v : {}) : (Array.isArray(o.v) ? o.v : []).filter(ch => ch && Array.isArray(ch.p) && ch.p.length === 1 && isObj(ch.v)).map(ch => [String(ch.p[0]), ch.v]);
      const clash = news.find(([m, g]) => isObj(cur[m]) && cur[m].name && g.name && cur[m].name !== g.name);
      if (clash) bad = 'رقم الملف ' + clash[0] + ' مستخدم لمريض ثاني (' + cur[clash[0]].name + ') — سجّل من جديد ياخذ رقم جديد';
    } else if (o.c === 'preauth' && o.op === 'put' && isObj(o.v)) {
      const ex = itemOf('preauth', o.id);
      if (ex && ex.st !== 'pending' && ex.st !== o.v.st && !me.admin) bad = 'الطلب هذا انقرر من قبل (' + (ex.by || '') + ')';
    } else if ((o.c === 'orders' || o.c === 'rx') && o.op === 'put' && me.doctor_id && isObj(o.v) && o.v.doctor && o.v.doctor !== me.doctor_id && !itemOf(o.c, o.id)) bad = 'الطلب لازم يكون باسمك انت';
    if (bad) why.push(bad); else ok.push(o);
  }
  return why.length ? { ok: [], why: [...new Set(why)] } : { ok, why: [] };
}

/* ===== البث اللحظي (SSE) ===== */
const clients = new Set();
const RECENT = []; // آخر التغييرات — للأجهزة اللي ما توصلهاش القناة اللحظية (الرابط العام) تسأل عن الجديد بس
function viewOf(c, msg) { // الرسالة زي ما يسمح حساب الجهاز، أو null لو ما يخصهش شي
  if (!msg.ops) return msg;
  const ops = c.rm ? ROOM.filterOps(c.rm, msg.ops) : c.pm ? PAT.filterOps(c.pm, msg.ops) : c.keys ? msg.ops.filter(o => ACCESS.allowed(c.keys, o.c)) : msg.ops;
  return ops.length ? Object.assign({}, msg, { ops }) : null;
}
function broadcast(msg) { // كل جهاز يوصله بس اللي من صلاحية حسابه
  if (msg.ops) { RECENT.push(msg); if (RECENT.length > 400) RECENT.shift(); }
  for (const c of clients) {
    const m = viewOf(c, msg); if (!m) continue;
    try { c.res.write('data: ' + JSON.stringify(m) + '\n\n'); } catch (e) {}
  }
}
// الجديد من بعد رقم معين؛ لو فيه فجوة (مسح، استرجاع، إعادة تشغيل) الجهاز يعاود ياخذ كل البيانات
function changesSince(who, since) {
  if (since === VER) return { ver: VER, msgs: [] };
  const L = RECENT.filter(m => m.ver > since), have = new Set(L.map(m => m.ver));
  if (since > VER || VER - since > 400) return { ver: VER, full: true };
  for (let v = since + 1; v <= VER; v++) if (!have.has(v)) return { ver: VER, full: true };
  return { ver: VER, msgs: L.map(m => viewOf(who, m)).filter(Boolean) };
}
setInterval(() => { for (const c of clients) { try { c.res.write(': ping\n\n'); } catch (e) {} } }, 25000);

/* ===== الربط الحقيقي: واتساب + البصمة ===== */
// تعديل من السيرفر نفسه (رد واتساب، بصمة من الجهاز) يتحفظ ويوصل للشاشات لحظياً
const serverOps = ops => { applyOps(ops); broadcast({ ver: VER, cid: 'server', by: 'system', ops }); };
const HDATA = (() => { const w = {}; try { new Function('window', fs.readFileSync(path.join(WEB, 'js', 'data.js'), 'utf8'))(w); } catch (e) { console.error('data.js', e.message); } return w.HD || { STAFF: [] }; })();
/* المساعد الذكي — إعداداته في جدول settings والمفتاح في ملف ai.key */
const AI = require('./ai.js')({
  dir: DATA, HD: HDATA, ACCESS, state: k => state(k), keysOf: u => keysOf(u), audit: (u, a, c, r) => audit(u, a, c, r),
  getS: (k, def) => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? JSON.parse(r.v) : def; },
  setS: (k, v) => db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v)),
});
const INT = require('./integrations.js')({
  db, WEB, HD: HDATA,
  put: (c, v) => serverOps([{ c, op: 'put', id: String(v.id), v }]),
  setKv: (k, v) => serverOps([{ c: k, op: 'set', v }]),
  getKv: k => { const r = db.prepare('SELECT v FROM kv WHERE k=?').get(k); return r ? JSON.parse(r.v) : null; },
  log: (icon, text, tag) => { const id = 'ES' + crypto.randomBytes(5).toString('hex'); serverOps([{ c: 'events', op: 'put', id, v: { id, at: Date.now(), icon, text, tag: tag || '' } }]); },
  audit: (u, a, c, r) => audit(u, a, c, r),
});
/* ===== الحضور والانصراف بالموقع ===== */
/* سجل الموظفين الحقيقي (ياخذ مكان الأسماء التجريبية في كل المنظومة) */
const STF = require('./staff.js')({ db, HD: HDATA, meta, audit: (u, a, c, r) => audit(u, a, c, r) });
/* كتالوج الأدوية الحقيقي + جرد أول يوم */
/* إشعارات الموبايل الحقيقية (Web Push) */
const PUSH = require('./push.js')({ db, meta, audit: (u, a, c, r) => audit(u, a, c, r) });
// رسالة/إشعار لموظف (أو لشؤون العاملين، أو تعميم) ← إشعار على موبايلاتهم
function notifyEmp(to, from, text, kind) {
  try {
    to = String(to || ''); const data = { title: (kind === 'notice' ? '🔔 ' : '💬 ') + from, body: String(text || '').slice(0, 200), url: '/emp.html', tag: 'emp-' + to + '-' + Date.now() };
    let ids = [];
    if (to === 'hr') { ids = PUSH.usersWhere("unit='staff' AND (staff_id IS NULL OR staff_id='')"); data.url = '/presence.html'; data.title = '💬 ' + from + ' — تطبيق الموظف'; }
    else if (to === 'all') ids = PUSH.usersWhere("staff_id IS NOT NULL AND staff_id<>''");
    else if (to.startsWith('dept:')) { const S = new Set((HDATA.STAFF || []).filter(s => s.dept === to.slice(5)).map(s => s.id)); ids = db.prepare("SELECT id, staff_id FROM users WHERE active=1 AND staff_id IS NOT NULL").all().filter(u => S.has(u.staff_id)).map(u => u.id); }
    else ids = PUSH.usersWhere('staff_id=?', to);
    PUSH.toUsers(ids, data);
  } catch (e) { console.error('notifyEmp', e.message); }
}
/* السحابة: الرابط العام من البيئة (PUBLIC_URL=https://app.example.com) — يستعمل في الـ QR والروابط والتطبيق */
if (process.env.PUBLIC_URL && /^https:\/\//.test(process.env.PUBLIC_URL) && meta('public_url') !== process.env.PUBLIC_URL.replace(/\/+$/, '')) meta('public_url', process.env.PUBLIC_URL.replace(/\/+$/, ''));
/* إشعارات الأحداث (نتيجة جاهزة، وصفة جديدة، حالة طارئة، تذكير الموعد) */
const NTF = require('./notify.js')({ db, PUSH, HD: HDATA, itemOf: (c, id) => itemOf(c, id), kv: k => kvOf(k) });
/* المراسلات الداخلية بين الأقسام */
const DM = require('./dm.js')({ db, audit: (u, a, c, r) => audit(u, a, c, r) });
const CAT = require('./catalog.js')({ HD: HDATA, meta, kv: kvOf, items: c => db.prepare('SELECT v FROM items WHERE coll=?').all(c).map(r => JSON.parse(r.v)), audit: (u, a, c, r) => audit(u, a, c, r) });
const DRG = require('./drugs.js')({ HD: HDATA, meta, audit: (u, a, c, r) => audit(u, a, c, r), serverOps, getKv: k => { const r = db.prepare('SELECT v FROM kv WHERE k=?').get(k); return r ? JSON.parse(r.v) : null; } });
/* دخول المريض لتطبيقه (رقم الملف + رمز) — يشوف ملفه هو وعيلته بس */
const ROOM = require('./rooms.js')({ db, kv: k => kvOf(k), HD: HDATA });
/* حساب لكل غرفة (رقم الغرفة = اسم المستخدم): يشوف غرفته بس. كلمات المرور في ملف حسابات-الغرف.txt (مرة وحدة، ما تتعاد) */
function ensureRoomAccounts() {
  const NL = String.fromCharCode(10);
  try { db.exec('ALTER TABLE users ADD COLUMN room_bed TEXT'); } catch (e) {}
  // الحساب العام القديم rooms (كان يشوف بيانات أكثر) يتشال
  db.prepare("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE username='rooms' AND room_bed IS NULL)").run();
  db.prepare("DELETE FROM users WHERE username='rooms' AND room_bed IS NULL").run();
  const ins = db.prepare("INSERT INTO users(username,name,unit,grp,pages,home,admin,salt,pass,must_change,active,created,room_bed) VALUES(?,?,'rooms','تابلتات الغرف',?,'room.html',0,?,?,0,1,?,?)");
  const made = [];
  for (const b of (HDATA.bedIds ? HDATA.bedIds() : [])) {
    const no = HDATA.roomNo(b), un = 'room-' + no;
    if (db.prepare('SELECT 1 FROM users WHERE username=?').get(un)) { db.prepare("UPDATE users SET active=1 WHERE username=? AND unit='rooms' AND room_bed='off'").run(un); db.prepare("UPDATE users SET pages=?, home='room.html', room_bed=? WHERE username=? AND unit='rooms'").run('["room.html"]', b, un); continue; }
    const pw = genPw(), salt = crypto.randomBytes(16).toString('hex'), W = (HDATA.WARDS || []).find(w => b.startsWith(w.id + '-'));
    ins.run(un, 'غرفة ' + no + (W ? ' — ' + W.name : ''), '["room.html"]', salt, hashPw(pw, salt), Date.now(), b);
    made.push([un, pw, no, W ? W.name : '']);
  }
  // غرفة ما عادش موجودة (عدد الأسرّة تنقّص): حسابها يتقفل
  const nos = new Set((HDATA.bedIds ? HDATA.bedIds() : []).map(b => 'room-' + HDATA.roomNo(b)));
  if (nos.size) for (const u of db.prepare("SELECT id, username FROM users WHERE unit='rooms' AND room_bed IS NOT NULL AND room_bed!='off'").all()) if (!nos.has(u.username)) { db.prepare("UPDATE users SET active=0, room_bed='off' WHERE id=?").run(u.id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id); }
  if (made.length) {
    const f = path.join(process.env.DATA_DIR ? DATA : ROOT, 'حسابات-الغرف.txt');
    const old = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : String.fromCharCode(0xfeff) + 'حسابات تابلتات الغرف — كل غرفة بحسابها، وتشوف غرفتها بس' + NL + 'سجّل الدخول على التابلت بالحساب، وهو يفتح شاشة الغرفة مباشرة. احتفظ بالملف في مكان آمن.' + NL;
    fs.writeFileSync(f, old + NL + '[' + new Date().toLocaleString('en-GB') + ']' + NL + made.map(([u, p, n, w]) => 'غرفة ' + n + '  (' + w + ')' + NL + '   اسم المستخدم: ' + u + NL + '   كلمة المرور:   ' + p + NL).join(NL));
    console.log('  ✓ تم إنشاء ' + made.length + ' حساب غرفة — كلمات المرور في ملف: حسابات-الغرف.txt');
  }
}
ensureRoomAccounts();
const PAT = require('./patients.js')({ db, hashPw, meta, audit: (u, a, c, r) => audit(u, a, c, r), HD: HDATA, kv: k => kvOf(k) });
/* الأرشفة الرقمية: الملفات الورقية الممسوحة */
const SCN = require('./scans.js')({ db, DATA, audit: (u, a, c, r) => audit(u, a, c, r) });
/* التحقق من المستندات بالـ QR */
const DOCS = require('./docs.js')({ db, meta, audit: (u, a, c, r) => audit(u, a, c, r), HOSP: HDATA.HOSP || { name: 'المستشفى' }, port: PORT });
const PRES = require('./presence.js')({
  db, DATA, HD: HDATA, hashPw, genPw,
  setKv: (k, v) => serverOps([{ c: k, op: 'set', v }]),
  getKv: k => { const r = db.prepare('SELECT v FROM kv WHERE k=?').get(k); return r ? JSON.parse(r.v) : null; },
  log: (icon, text, tag) => { const id = 'ES' + crypto.randomBytes(5).toString('hex'); serverOps([{ c: 'events', op: 'put', id, v: { id, at: Date.now(), icon, text, tag: tag || '' } }]); },
  audit: (u, a, c, r) => audit(u, a, c, r),
});
/* ===== تطبيق الموظف ===== */
const EMP = require('./employee.js')({
  db, WEB, HD: HDATA, PRES, ops: o => serverOps(o), notify: (...a) => notifyEmp(...a), audit: (u, a, c, r) => audit(u, a, c, r),
  getKv: k => { const r = db.prepare('SELECT v FROM kv WHERE k=?').get(k); return r ? JSON.parse(r.v) : null; },
  log: (icon, text, tag) => { const id = 'ES' + crypto.randomBytes(5).toString('hex'); serverOps([{ c: 'events', op: 'put', id, v: { id, at: Date.now(), icon, text, tag: tag || '' } }]); },
});
// حسابات الموظفين: تطبيق الموظف هو بيتهم، وفيه التسجيل بالموقع
db.prepare("UPDATE users SET pages=?, home='emp.html' WHERE staff_id IS NOT NULL AND home='checkin.html'").run(JSON.stringify(['emp.html', 'checkin.html']));
/* ===== المراقبة الذكية بالكاميرات ===== */
const MON = require('./monitor.js')({
  db, DATA, audit: (u, a, c, r) => audit(u, a, c, r),
  log: (icon, text, tag) => { const id = 'ES' + crypto.randomBytes(5).toString('hex'); serverOps([{ c: 'events', op: 'put', id, v: { id, at: Date.now(), icon, text, tag: tag || '' } }]); },
});
const isMonView = u => u.admin || (u.pagesArr || []).includes('*') || u.unit === 'security'; // الأمن: التنبيهات وحالة الكاميرات
// شؤون العاملين + المدير العام + مدير المنظومة
const isHR = u => u.admin || (u.pagesArr || []).includes('*') || u.unit === 'staff';
/* ===== التقرير اليومي ===== */
const REP = require('./reports.js')({
  db, DATA, PRES, MON, port: PORT,
  log: (icon, text, tag) => { const id = 'ES' + crypto.randomBytes(5).toString('hex'); serverOps([{ c: 'events', op: 'put', id, v: { id, at: Date.now(), icon, text, tag: tag || '' } }]); },
});
/* ===== إدارة المستخدمين: التحقق من بيانات الحساب قبل الحفظ ===== */
const PAGE_OK = p => p === '*' || (/^[a-z0-9_-]+\.html(\?t=[a-z0-9_-]+)?$/i.test(p) && fs.existsSync(path.join(WEB, p.split('?')[0])));
function cleanUser(b, cur) {
  const v = {};
  if (typeof b.name === 'string' && b.name.trim()) v.name = b.name.trim().slice(0, 80);
  if (typeof b.unit === 'string') {
    const U = unitAccounts(), t = U[b.unit];
    if (b.unit && !t && b.unit !== 'employee' && b.unit !== 'it') return { error: 'القسم مش معروف' };
    v.unit = b.unit; v.grp = t ? t.grp : b.unit === 'it' ? 'الإدارة العامة' : (cur && cur.grp) || '';
  }
  if (Array.isArray(b.pages)) {
    const pages = [...new Set(b.pages.map(String))].slice(0, 200), bad = pages.filter(x => !PAGE_OK(x));
    if (bad.length) return { error: 'شاشات مش معروفة: ' + bad.slice(0, 3).join('، ') };
    v.pages = pages;
  }
  const pages = v.pages || (cur && (Array.isArray(cur.pages) ? cur.pages : JSON.parse(cur.pages || '[]'))) || [];
  if (typeof b.home === 'string' && b.home) {
    if (!PAGE_OK(b.home) || (!pages.includes('*') && !pages.includes(b.home))) return { error: 'الصفحة الرئيسية لازم تكون من الشاشات المسموحة' };
    v.home = b.home;
  } else if (v.pages && cur && cur.home && !v.pages.includes('*') && !v.pages.includes(cur.home)) v.home = v.pages[0]; // الصفحة الرئيسية القديمة انشالت
  if (b.doctor_id !== undefined) {
    const id = b.doctor_id ? String(b.doctor_id) : null;
    if (id && !(HDATA.DOCTORS || []).some(x => x.id === id)) return { error: 'الطبيب مش موجود في قائمة الأطباء' };
    v.doctor_id = id;
  }
  return v;
}
// يقفل البث اللحظي لأي جهاز فاتح بالحساب — الصفحة تعيد الاتصال وتاخذ الصلاحيات الجديدة (أو ترجع لصفحة الدخول لو الحساب اتوقف)
const kick = uid => { for (const c of clients) if (c.uid === uid) { try { c.res.write('data: ' + JSON.stringify({ reload: true }) + '\n\n'); c.res.end(); } catch (e) {} clients.delete(c); } };
const rawBody = (req, max = 2e6) => new Promise((ok, no) => { let b = ''; req.on('data', c => { b += c; if (b.length > max) { no(new Error('large')); req.destroy(); } }); req.on('end', () => ok(b)); });

/* ===== أدوات HTTP ===== */
const TYPES = { '.webmanifest': 'application/manifest+json; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const send = (res, code, obj, headers) => { res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {})); res.end(JSON.stringify(obj)); };
const body = (req, max = 8e6) => new Promise((ok, no) => { let b = ''; req.on('data', c => { b += c; if (b.length > max) { no(new Error('large')); req.destroy(); } }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { no(e); } }); });
const PUBLIC = new Set(['login.html', 'denied.html', 'cert.html', 'app.html', 'offline.html', 'guide.html']);
const fails = new Map(); // محاولات دخول فاشلة لكل IP

const handler = async (req, res) => {
  const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname);
  try {
    /* ---------- أجهزة البصمة ZKTeco (ADMS) — الجهاز يتصل بدون حساب، والسيرفر ما يقبل بصماته إلا بعد موافقة المدير ---------- */
    if (p.startsWith('/iclock/')) {
      const raw = req.method === 'POST' ? await rawBody(req) : '';
      INT.lastIp = ipOf(req);
      res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(INT.iclock(p, url.searchParams, raw, req.method));
    }
    /* ---------- شهادة المستشفى (عامة — تتثبت على الأجهزة باش الرابط الآمن ما يطلعش تحذير) ---------- */
    if (p === '/test.html' || p === '/test' || p === '/tests') { res.writeHead(302, { Location: '/testing.html' }); return res.end(); } // اختصار للوحة التجارب
    // صفحة التحقق من مستند (مفتوحة بدون دخول — لجهة العمل أو التأمين)
    if (p.startsWith('/v/')) { const r = DOCS.page(p.slice(3), ipOf(req)); res.writeHead(r.code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }); return res.end(r.html); }
    if (p === '/favicon.ico') { res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=86400' }); return fs.createReadStream(path.join(WEB, 'img', 'logo-mark.svg')).pipe(res); }
    if (p === '/ca.crt' || p === '/beirut-hospital-ca.crt') {
      const f = path.join(DATA, 'certs', 'ca.crt'); if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/x-x509-ca-cert', 'Content-Disposition': 'attachment; filename="beirut-hospital-ca.crt"' }); return fs.createReadStream(f).pipe(res);
    }
    /* ---------- طباعة التقرير بمتصفح السيرفر (رابط مؤقت لمدة 5 دقايق) ---------- */
    if (p === '/api/report/data' && REP.tokenDay(url.searchParams.get('rt'))) return send(res, 200, REP.build(REP.tokenDay(url.searchParams.get('rt'))));
    /* ---------- خدمة ai-monitor (برمز سري، مش بحساب مستخدم) ---------- */
    if (p === '/api/monitor/config' || p === '/api/monitor/ingest' || p === '/api/monitor/snapshot' || p === '/api/monitor/frame' || p === '/api/monitor/view') {
      if (!MON.serviceAuth(req)) return send(res, 401, { error: 'رمز الخدمة غلط' });
      if (p === '/api/monitor/config') return send(res, 200, MON.serviceConfig());
      if (p === '/api/monitor/frame') return send(res, 200, MON.phoneRaw());
      const b = await body(req, 8e6);
      if (p === '/api/monitor/view') return send(res, 200, MON.phoneAnnotated(b));
      return send(res, 200, p === '/api/monitor/ingest' ? MON.ingest(b) : MON.snapshot(b));
    }
    /* ---------- Webhook واتساب من ميتا ---------- */
    if (p === '/api/wa/webhook') {
      if (req.method === 'GET') { const ch = INT.waVerify(url.searchParams); res.writeHead(ch ? 200 : 403, { 'Content-Type': 'text/plain' }); return res.end(ch || 'forbidden'); }
      const raw = await rawBody(req); const ok = INT.waHook(raw, req.headers['x-hub-signature-256']);
      res.writeHead(ok ? 200 : 401); return res.end();
    }
    /* ---------- الدخول ---------- */
    if (p === '/api/login' && req.method === 'POST') {
      const ip = ipOf(req), f = fails.get(ip) || { n: 0, until: 0 };
      if (f.until > Date.now()) return send(res, 429, { error: 'محاولات كثيرة — استنى دقيقة وجرّب' });
      const { u, pw } = await body(req);
      const user = db.prepare('SELECT * FROM users WHERE username=?').get(String(u || '').trim().toLowerCase());
      if (user && user.active && user.must_change && viaTunnel(req) && hashPw(String(pw || ''), user.salt) === user.pass) { audit(user, 'login-blocked-temp', '', 'رابط عام', req); return send(res, 403, { error: 'كلمة المرور المؤقتة ما تنفعش من برا المستشفى — ادخل مرة من شبكة المستشفى وغيّرها، وبعدها تقدر تدخل من أي مكان' }); }
      if (!user || !user.active || hashPw(String(pw || ''), user.salt) !== user.pass) {
        f.n++; if (f.n >= 5) { f.until = Date.now() + 60000; f.n = 0; } fails.set(ip, f);
        audit(user, 'login-fail', '', u, req); return send(res, 401, { error: 'اسم المستخدم أو كلمة المرور غلط' });
      }
      fails.delete(ip);
      const token = crypto.randomBytes(32).toString('hex');
      db.prepare('INSERT INTO sessions(token,user_id,created,expires,ip) VALUES(?,?,?,?,?)').run(token, user.id, Date.now(), Date.now() + SESSION_H * 36e5, ip);
      db.prepare('UPDATE users SET last_login=? WHERE id=?').run(Date.now(), user.id);
      audit(user, 'login', '', '', req);
      return send(res, 200, { ok: true, home: user.home, must_change: !!user.must_change }, { 'Set-Cookie': `sid=${token}; HttpOnly; SameSite=Lax; Path=/;${process.env.PUBLIC_URL ? ' Secure;' : ''} Max-Age=${SESSION_H * 3600}` });
    }
    /* رابط فتح المنظومة من الموبايل (الرابط الآمن على شبكة المستشفى أو الرابط العام) — لصفحة تنزيل التطبيق */
    if (p === '/api/pub/app' && viaTunnel(req) && /^[a-z0-9.-]+$/i.test(publicHost(req) || '')) return send(res, 200, { base: 'https://' + publicHost(req), http: 'https://' + publicHost(req), secure: true, cert: false, tunnel: true });
    if (p === '/api/pub/app') { let fixed = ''; try { fixed = fs.readFileSync(path.join(DATA, 'fixed-url.txt'), 'utf8').trim(); } catch (e) {} if (/^https:\/\/[a-z0-9.-]+$/i.test(fixed) && !req.socket.encrypted && url.searchParams.get('fixed') === '1') return send(res, 200, { base: fixed, http: fixed, secure: true, cert: false, fixed }); }
    if (p === '/api/pub/app') return send(res, 200, { base: appBase(), http: DOCS.base(), secure: !!req.socket.encrypted, cert: fs.existsSync(path.join(DATA, 'certs', 'ca.crt')) && !meta('public_url') });
    if (p === '/api/plogin' && req.method === 'POST') {
      const ip = ipOf(req), f = fails.get('p:' + ip) || { n: 0, until: 0 };
      if (f.until > Date.now()) return send(res, 429, { error: 'محاولات كثيرة — استنى دقيقة وجرّب' });
      // طريقتين: رقم الهاتف + رمز الإيصال (من الـ QR) — أو رقم الملف + رمز الاستقبال
      const b = await body(req), r = b.phone !== undefined ? PAT.qrLogin(b.phone, b.code) : PAT.login(b.mrn, b.pin);
      if (r.error) { f.n++; if (f.n >= 10) { f.until = Date.now() + 60000; f.n = 0; } fails.set('p:' + ip, f); audit(null, 'patient-login-fail', 'patients', String(b.phone !== undefined ? 'هاتف ' + b.phone : b.mrn || '').slice(0, 24), req); return send(res, 401, { error: r.error }); }
      fails.delete('p:' + ip);
      const token = crypto.randomBytes(32).toString('hex'), days = 30;
      db.prepare('INSERT INTO sessions(token,user_id,created,expires,ip) VALUES(?,?,?,?,?)').run(token, r.user.id, Date.now(), Date.now() + days * 864e5, ip);
      db.prepare('UPDATE users SET last_login=? WHERE id=?').run(Date.now(), r.user.id); audit(r.user, 'patient-login', 'patients', r.user.patient_mrn, req);
      return send(res, 200, { ok: true, home: 'patient.html' }, { 'Set-Cookie': `sid=${token}; HttpOnly; SameSite=Lax; Path=/;${process.env.PUBLIC_URL ? ' Secure;' : ''} Max-Age=${days * 86400}` });
    }
    const me = userOf(req);
    if (p === '/api/logout') { if (me) { db.prepare('DELETE FROM sessions WHERE token=?').run(me.token); audit(me, 'logout', '', '', req); } return send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' }); }

    /* ---------- الملفات ---------- */
    if (!p.startsWith('/api/')) {
      let rel = p.replace(/^\/+/, '') || '';
      if (!rel) { if (!me) { res.writeHead(302, { Location: '/login.html' }); return res.end(); } res.writeHead(302, { Location: '/' + (me.must_change ? 'account.html' : me.home) }); return res.end(); }
      const file = path.join(WEB, rel); if (!file.startsWith(WEB)) { res.writeHead(403); return res.end(); }
      if (rel.endsWith('.html') && !PUBLIC.has(rel) && !(rel === 'report-day.html' && REP.tokenDay(url.searchParams.get('rt')))) {
        if (!me) { res.writeHead(302, { Location: '/login.html?next=' + encodeURIComponent(req.url) }); return res.end(); }
        if (me.must_change && rel !== 'account.html') { res.writeHead(302, { Location: '/account.html' }); return res.end(); }
        if (rel !== 'account.html' && rel !== 'how.html' && !canPage(me, rel, url.searchParams.get('t'))) { audit(me, 'denied', '', rel, req); res.writeHead(302, { Location: '/denied.html?p=' + encodeURIComponent(rel) }); return res.end(); }
      }
      return fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('غير موجود'); }
        // دخول تجريبي: زر "رجوع للوحة التجارب" على كل شاشة
        // القائمة الحقيقية للموظفين والأطباء تتحقن بعد البيانات الثابتة (الرواتب والحسابات المصرفية بس لشؤون العاملين والمالية)
        if (rel === 'js/data.js' && me) { const P = STF.payload(me.admin || (me.pagesArr || []).includes('*') || ['payroll.html', 'hr.html', 'staff.html'].some(x => canPage(me, x))); if (P) data = Buffer.concat([data, Buffer.from('\n;(function(R){if(!window.HD)return;HD.STAFF.splice(0,HD.STAFF.length,...R.staff);if(R.doctors)HD.DOCTORS.splice(0,HD.DOCTORS.length,...R.doctors);HD.STAFF_REAL=true;var od=HD.doc,os=HD.staff;HD.doc=function(i){return od(i)||{id:i,name:\'طبيب\',full:\'طبيب\',dept:\'int\',title:\'\',fee:0,room:\'—\',days:[],hours:[9,14],pct:0,rating:5,yrs:0};};HD.staff=function(i){return os(i)||null;};})(' + JSON.stringify(P).replace(/</g, '\\u003c') + ');\n')]); }
        if (rel === 'js/data.js' && me) { const K = CAT.inject(); if (K) data = Buffer.concat([data, Buffer.from(K)]); }
        if (rel === 'js/data.js' && me) { const D = DRG.payload(); if (D) data = Buffer.concat([data, Buffer.from(';(function(L){if(window.HD)HD.DRUGS.splice(0,HD.DRUGS.length,...L);HD.DRUGS_REAL=true;})(' + JSON.stringify(D).replace(/</g, '\\u003c') + ');\n')]); }
        if (me && me.as_by && rel.endsWith('.html')) { const h = String(data), i = h.lastIndexOf('</body>'), btn = BACK_BTN.replace('__NAME__', String(me.name).replace(/[<>&"']/g, '')); data = Buffer.from(i < 0 ? h + btn : h.slice(0, i) + btn + h.slice(i)); } // قبل آخر </body> (مش اللي داخل كود الصفحة)
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(data);
      });
    }

    /* ---------- كل الـ API بعدها تحتاج دخول ---------- */
    if (!me) return send(res, 401, { error: 'لازم تسجّل دخول' });
    if (me.patient_mrn && !PAT.API_OK.has(p)) return send(res, 403, { error: 'مش متاح من تطبيق المريض' });
    // حساب الكاميرا (تلفون يتحط في مكان): يبعت صورة ويشوفها بس، ولا أي بيانات ثانية
    if (me.unit === 'camera' && p.startsWith('/api/') && !['/api/mon/phone', '/api/mon/view', '/api/mon/rtc', '/api/mon/ice', '/api/me', '/api/logout'].includes(p)) return send(res, 403, { error: 'حساب الكاميرا للتصوير بس' });
    if (me.room_bed && !ROOM.API_OK.has(p)) return send(res, 403, { error: 'مش متاح من تابلت الغرفة' });
    if (p === '/api/me') return send(res, 200, Object.assign(pub(me), { as_by: me.as_by || null }));
    /* ---------- لوحة التجارب ---------- */
    if (p === '/api/as-back' && req.method === 'POST') {
      const back = cookies(req).sid_back, s = back && db.prepare('SELECT * FROM sessions WHERE token=?').get(back);
      const ok = s && s.expires > Date.now() && db.prepare('SELECT admin FROM users WHERE id=?').get(s.user_id);
      if (me.as_by) db.prepare('DELETE FROM sessions WHERE token=?').run(me.token);
      if (!ok || !ok.admin) return send(res, 200, { go: testingOn() ? '/testing.html' : '/login.html' }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' });
      return send(res, 200, { go: '/testing.html' }, { 'Set-Cookie': [`sid=${back}; HttpOnly; SameSite=Lax; Path=/;${process.env.PUBLIC_URL ? ' Secure;' : ''} Max-Age=${SESSION_H * 3600}`, 'sid_back=; Path=/; Max-Age=0'] });
    }
    if (p === '/api/test/list') {
      if (!me.admin || me.as_by || me.must_change) return send(res, 403, { error: 'لوحة التجارب للحساب الأعلى بس' });
      if (!testingOn()) return send(res, 403, { error: 'لوحة التجارب مقفولة' });
      return send(res, 200, db.prepare("SELECT username, name, grp, home, staff_id FROM users WHERE active=1 AND admin=0 AND patient_mrn IS NULL AND username NOT LIKE 'qa-%' ORDER BY id").all());
    }
    if ((p === '/api/admin/as' || p === '/api/test/as') && req.method === 'POST' && viaTunnel(req)) return send(res, 403, { error: 'الدخول باسم حساب ثاني من داخل المستشفى بس' });
    if ((p === '/api/admin/as' || p === '/api/test/as') && req.method === 'POST') {
      if (!me.admin || me.as_by || me.must_change) return send(res, 403, { error: 'لوحة التجارب للحساب الأعلى بس' });
      if (!testingOn()) return send(res, 403, { error: 'لوحة التجارب مقفولة — افتحها من صفحة التجارب' });
      const b = await body(req), t = db.prepare('SELECT * FROM users WHERE username=? AND active=1').get(String(b.u || ''));
      if (!t || t.admin) return send(res, 404, { error: 'الحساب مش موجود أو موقوف (وما تقدرش تدخل بحساب أعلى ثاني)' });
      const token = crypto.randomBytes(32).toString('hex');
      db.prepare('INSERT INTO sessions(token,user_id,created,expires,ip,as_by) VALUES(?,?,?,?,?,?)').run(token, t.id, Date.now(), Date.now() + 4 * 36e5, ipOf(req), me.username);
      audit(me, 'impersonate', 'users', 'دخول تجريبي كـ ' + t.username, req);
      const page = String(b.page || '').replace(/[^\w.?=&-]/g, '') || t.home;
      return send(res, 200, { go: '/' + page }, { 'Set-Cookie': [`sid=${token}; HttpOnly; SameSite=Lax; Path=/;${process.env.PUBLIC_URL ? ' Secure;' : ''} Max-Age=${4 * 3600}`, `sid_back=${me.token}; HttpOnly; SameSite=Lax; Path=/;${process.env.PUBLIC_URL ? ' Secure;' : ''} Max-Age=${SESSION_H * 3600}`] });
    }
    if (p === '/api/admin/testing' && req.method === 'POST') {
      if (!me.admin || me.as_by || me.must_change) return send(res, 403, { error: 'للحساب الأعلى بس' });
      const b = await body(req); meta('testing', b.on ? 'on' : 'off'); if (!b.on) db.prepare('DELETE FROM sessions WHERE as_by IS NOT NULL').run();
      audit(me, 'testing', '', b.on ? 'فتح لوحة التجارب' : 'قفل لوحة التجارب', req); return send(res, 200, { on: testingOn() });
    }
    if (p === '/api/admin/testing') { if (!me.admin) return send(res, 403, {}); return send(res, 200, { on: testingOn(), users: db.prepare('SELECT username, name, unit, grp, home, staff_id, active FROM users ORDER BY id').all() }); }
    if (p === '/api/password' && req.method === 'POST') {
      const { old, pw } = await body(req);
      if (hashPw(String(old || ''), me.salt) !== me.pass) return send(res, 400, { error: 'كلمة المرور الحالية غلط' });
      if (String(pw || '').length < 8) return send(res, 400, { error: 'كلمة المرور الجديدة لازم 8 حروف على الأقل' });
      const salt = crypto.randomBytes(16).toString('hex');
      db.prepare('UPDATE users SET salt=?, pass=?, must_change=0 WHERE id=?').run(salt, hashPw(pw, salt), me.id);
      db.prepare('DELETE FROM sessions WHERE user_id=? AND token<>?').run(me.id, me.token);
      audit(me, 'password', '', '', req); return send(res, 200, { ok: true, home: me.home });
    }
    if (me.must_change) return send(res, 403, { error: 'غيّر كلمة المرور أولاً' });

    /* ---------- المراقبة بالكاميرات: الأمن (عرض) + المدير ومدير المنظومة (إعدادات) ---------- */
    if (p.startsWith('/api/mon/')) {
      if (!isMonView(me) && me.unit !== 'camera') return send(res, 403, { error: 'هذا للأمن والمدير العام' });
      const q = url.searchParams, sub = p.slice(9);
      const img = f => { if (!f || !fs.existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' }); return fs.createReadStream(f).pipe(res); };
      if (sub === 'live') return send(res, 200, MON.live());
      if (sub === 'events') return send(res, 200, MON.events(Object.fromEntries(q)));
      if (sub === 'thumb') return img(MON.thumbPath(+q.get('id')));
      if (sub === 'day') return send(res, 200, MON.day(q.get('d')));
      if (sub === 'view') return send(res, 200, MON.phoneView(q.get('lite') === '1'));
      if (sub === 'ice') return send(res, 200, await MON.ice());
      if (sub === 'rtc') {
        const cam = !me.as_by && (isMgr(me) || me.unit === 'camera'); // اللي يصوّر
        if (req.method !== 'POST') return send(res, 200, MON.rtcGet(q.get('id'), cam));
        const r = MON.rtcPost(await body(req, 5e4), cam, !me.as_by); return send(res, r.error ? 400 : 200, r);
      }
      if (sub === 'ack' && req.method === 'POST') { const b = await body(req); MON.ack(+b.id, me); return send(res, 200, { ok: true }); }
      if (sub === 'phone' && req.method === 'POST') { if (me.as_by || !(isMgr(me) || me.unit === 'camera')) return send(res, 403, { error: 'للمدير وحساب الكاميرا بس' }); const r = MON.phoneFrame(await body(req, 5e5)); return send(res, r.error ? 400 : 200, r); }
      if (!isMgr(me) || me.as_by) return send(res, 403, { error: 'إعدادات الكاميرات للمدير ومدير المنظومة بس' });
      if (sub === 'snap') return img(MON.snapPath(q.get('cam')));
      if (sub === 'settings') { if (req.method === 'POST') return send(res, 200, MON.save(await body(req), me)); return send(res, 200, MON.settings(me)); }
      if (sub === 'snapreq' && req.method === 'POST') { const b = await body(req), c = MON.cfg(), cam = c.cameras.find(x => x.id === b.cam); if (cam) { cam.snapReq = Date.now(); MON.save({ cameras: c.cameras }, me); } return send(res, 200, { ok: true }); }
      if (sub === 'telegram-test' && req.method === 'POST') return send(res, 200, await MON.telegram('✅ رسالة تجربة من منظومة مستشفى بيروت — تنبيهات الكاميرات توصلك هنا'));
    }
    /* ---------- التقرير اليومي: شؤون العاملين والمدير العام ---------- */
    if (p.startsWith('/api/report/')) {
      if (!isHR(me)) return send(res, 403, { error: 'التقرير لشؤون العاملين والمدير العام' });
      const q = url.searchParams, sub = p.slice(12);
      if (sub === 'data') return send(res, 200, REP.build(q.get('d')));
      if (sub === 'files') return send(res, 200, REP.files());
      if (sub === 'pdf') {
        const d = q.get('d'), today = !d || d === new Date().toISOString().slice(0, 10);
        let f = !today && q.get('fresh') !== '1' ? REP.file(d) : null;
        try { if (!f) f = await REP.pdf(d); } catch (e) { return send(res, 500, { error: e.message }); }
        audit(me, 'report-pdf', 'report', d || 'اليوم');
        res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(path.basename(f)), 'Cache-Control': 'no-store' }); return fs.createReadStream(f).pipe(res);
      }
      if (!isMgr(me) || me.as_by) return send(res, 403, { error: 'للمدير ومدير المنظومة' });
      if (sub === 'settings') { if (req.method === 'POST') return send(res, 200, REP.save(await body(req))); return send(res, 200, REP.cfg()); }
      if (sub === 'run' && req.method === 'POST') return send(res, 200, await REP.daily(true));
    }
    /* ---------- تطبيق الموظف: بياناته هو بس ---------- */
    if (p.startsWith('/api/emp/')) {
      if (!me.staff_id) return send(res, 403, { error: 'الحساب هذا مش مربوط بموظف' });
      const sub = p.slice(9);
      if (sub === 'me') return send(res, 200, { profile: EMP.profile(me.staff_id), presence: PRES.me(me, req.headers['x-device']), payslip: EMP.payslip(me.staff_id), requests: EMP.mine(me), types: EMP.TYPES, leave: EMP.leave(me.staff_id), notices: EMP.notices(me.staff_id), week: PRES.week(me.staff_id), colleagues: (HDATA.STAFF || []).filter(s => s.id !== me.staff_id).map(s => ({ id: s.id, name: s.name, dept: s.dept || '' })), salary: EMP.salary(), agenda: EMP.agenda(me.staff_id), unread: EMP.unread(me.staff_id), alerts: EMP.alerts(me.staff_id), slips: EMP.slips(me.staff_id), loans: EMP.loansOf(me.staff_id), ltypes: EMP.LTYPES, secure: !!req.socket.encrypted });
      if (sub === 'msgs') { if (req.method === 'POST') { const b = await body(req, 1e5); return send(res, 200, EMP.msgSend(me.staff_id, me.name, b.to, b.text, false)); } return send(res, 200, EMP.msgsFor(me.staff_id)); }
      if (sub === 'read' && req.method === 'POST') { const b = await body(req); return send(res, 200, b.alert ? EMP.alertDone(me.staff_id, b.alert) : EMP.msgRead(me.staff_id, b.with)); }
      if (sub === 'requests') { if (req.method === 'POST') return send(res, 200, EMP.create(me, await body(req, 1e5))); return send(res, 200, EMP.mine(me)); }
    }
    /* ---------- الحضور بالموقع: الموظف ---------- */
    /* ===== رمز تطبيق المريض (الاستقبال وسجل المرضى) ===== */
    if (p === '/api/patient-pin' && req.method === 'POST') {
      if (!(isMgr(me) || canPage(me, 'patients.html') || canPage(me, 'reception.html'))) return send(res, 403, { error: 'للاستقبال بس' });
      const b = await body(req), r = PAT.issue(String(b.mrn || ''), me); if (r.ok) r.app = (meta('public_url') || DOCS.base().replace(/^http:\/\/([^:/]+):\d+/, 'https://$1:' + HTTPS_PORT)).replace(/\/+$/, '') + '/login.html?p=1'; return send(res, r.error ? 400 : 200, r);
    }
    if (p === '/api/patient-pin') { if (!(isMgr(me) || canPage(me, 'patients.html') || canPage(me, 'reception.html'))) return send(res, 403, {}); return send(res, 200, { info: PAT.info(url.searchParams.get('mrn')) }); }
    /* ===== رمز التطبيق اللي تحت الـ QR في إيصال الزيارة: الاستقبال يطبعه، والمريض يدخل بيه مع رقم هاتفه ===== */
    if (p === '/api/patient-qr' && req.method === 'POST') {
      if (!(isMgr(me) || canPage(me, 'reception.html') || canPage(me, 'patients.html'))) return send(res, 403, { error: 'للاستقبال بس' });
      const b = await body(req), r = b.rotate ? PAT.qrRotate(String(b.mrn || ''), me) : PAT.qrCode(String(b.mrn || ''));
      if (r.ok) r.url = appBase() + '/login.html?p=1&c=' + r.code.replace(/-/g, ''); // الرابط اللي الموبايل يفتحه لما يمسح الـ QR
      return send(res, r.error ? 400 : 200, r);
    }
    /* ===== المستندات المسجّلة (QR التحقق) ===== */
    if (p === '/api/docs/register' && req.method === 'POST') return send(res, 200, DOCS.register(me, await body(req)));
    if (p === '/api/docs/revoke' && req.method === 'POST') {
      const b = await body(req), r = DOCS.revoke(me, b.code, b.why); if (r.error) return send(res, 400, r);
      // لو المستند تقرير طبي/إجازة، شاشة التقارير تعرف إنه ملغي (حتى لو الإلغاء صار من سجل المستندات)
      const code = String(b.code || '').replace(/-/g, '').toUpperCase();
      for (const row of db.prepare("SELECT id, v FROM items WHERE coll='medcerts'").all()) { const v = JSON.parse(row.v); if (v.code === code && !v.revoked) { v.revoked = Date.now(); v.why = String(b.why || '').slice(0, 200); serverOps([{ c: 'medcerts', op: 'put', id: row.id, v }]); } }
      return send(res, 200, r);
    }
    if (p === '/api/docs/list') return send(res, 200, { base: DOCS.base(), list: DOCS.list(me, String(url.searchParams.get('q') || '').trim()) });
    /* ===== الأرشفة الرقمية (الأرشيف والملف الطبي) ===== */
    /* ===== مستندات الموظفين (عقد، هوية، شهادات) — لشؤون العاملين بس ===== */
    if (p.startsWith('/api/staffdocs/')) {
      if (!isHR(me)) return send(res, 403, { error: 'لشؤون العاملين بس' });
      const sub = p.slice(15), q = url.searchParams, sid = String(q.get('staff') || '');
      if (sub === 'upload' && req.method === 'POST') { if (!/^E\d{3,5}$/.test(sid)) return send(res, 400, { error: 'الموظف مش محدد' }); const qq = new URLSearchParams(q); qq.set('mrn', 'HR-' + sid); const r = await SCN.upload(req, me, qq); if (r.ok || r.id) { const nid = r.id || (r.scan && r.scan.id); if (nid) SCN.setExp(nid, q.get('exp')); } return send(res, r.error ? 400 : 200, r); }
      if (sub === 'list') return send(res, 200, { list: sid ? SCN.list('HR-' + sid) : [], expiring: SCN.expiring(+q.get('days') || 60).map(s => Object.assign(s, { staff: s.mrn.slice(3), name: ((HDATA.STAFF || []).find(x => x.id === s.mrn.slice(3)) || {}).name || s.mrn.slice(3) })) });
      if (sub === 'file') { const x = SCN.file(q.get('id')); if (!x || !String(x.s.mrn).startsWith('HR-')) return send(res, 404, { error: 'مش موجود' }); res.writeHead(200, { 'Content-Type': x.s.mime, 'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(x.s.title + '.' + x.s.ext) }); return fs.createReadStream(x.f).pipe(res); }
      if (sub === 'del' && req.method === 'POST') { const b = await body(req), x = SCN.file(b.id); if (!x || !String(x.s.mrn).startsWith('HR-')) return send(res, 404, {}); SCN.del(b.id); audit(me, 'staffdoc-del', 'hr', x.s.mrn + ' ' + x.s.title); return send(res, 200, { ok: true }); }
      return send(res, 404, {});
    }
    if (p.startsWith('/api/scans/')) {
      const sub = p.slice(11), ctOk = isMgr(me) || canPage(me, 'contracts.html'), recOk = isMgr(me) || canPage(me, 'archive.html') || canPage(me, 'records.html');
      const ctReq = sub === 'file' ? String(((SCN.file(url.searchParams.get('id')) || {}).s || {}).mrn || '').startsWith('CT-') : String(url.searchParams.get('mrn') || '').startsWith('CT-');
      if (!(ctReq ? ctOk : recOk)) return send(res, 403, { error: ctReq ? 'مرفقات العقود لقسم المتعاقدين بس' : 'للأرشيف والملف الطبي بس' });
      if (sub === 'upload' && req.method === 'POST') { const r = await SCN.upload(req, me, url.searchParams); return send(res, r.error ? 400 : 200, r); }
      if (sub === 'list') return send(res, 200, { list: SCN.list(url.searchParams.get('mrn')), stats: SCN.stats(), consent: recOk ? SCN.consent() : [] });
      if (sub === 'file') { const x = SCN.file(url.searchParams.get('id')); if (!x) return send(res, 404, { error: 'مش موجود' }); if (String(x.s.mrn).startsWith('HR-') && !isHR(me)) return send(res, 403, { error: 'مستند موظف — لشؤون العاملين بس' }); audit(me, 'scan-view', 'scans', x.s.mrn + ' ' + x.s.title, req); res.writeHead(200, { 'Content-Type': x.s.mime, 'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(x.s.title + '.' + x.s.ext), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); return fs.createReadStream(x.f).pipe(res); }
      return send(res, 404, { error: 'مش موجود' });
    }
    /* ===== القوائم الأساسية: الأسعار والتأمين والأجهزة والشركاء والباقات (المدير والإدارة) ===== */
    if (p.startsWith('/api/catalog/')) {
      const sub = p.slice(13);
      if (!(me.admin || isMgr(me) || canPage(me, 'catalog.html'))) return send(res, 403, { error: 'للإدارة بس' });
      if (sub === 'get') return send(res, 200, CAT.info());
      if (sub === 'save' && req.method === 'POST') { const b = await body(req); if (!Array.isArray(b.rows)) return send(res, 400, { error: 'ما فيش صفوف' }); const r = CAT.save(String(b.section || ''), b.rows.slice(0, 2000), me); if (!r.error && b.section === 'wards') { ensureRoomAccounts(); setTimeout(() => broadcast({ ver: VER, reload: true }), 1500); } return send(res, r.error ? 400 : 200, r); }
      if (sub === 'reset' && req.method === 'POST') { const b = await body(req); if (liveNow()) return send(res, 400, { error: 'المنظومة في التشغيل الفعلي — ما ترجعش للقوائم التجريبية' }); return send(res, 200, CAT.reset(String(b.section || ''), me)); }
      return send(res, 404, { error: 'مش موجود' });
    }
    /* ===== كتالوج الأدوية والجرد (الصيدلية والمخازن) ===== */
    if (p.startsWith('/api/drugs/')) {
      if (!(isMgr(me) || canPage(me, 'pharmacy.html') || canPage(me, 'stores.html'))) return send(res, 403, { error: 'للصيدلية والمخازن بس' });
      const sub = p.slice(11);
      if (sub === 'list') return send(res, 200, DRG.info());
      if (sub === 'import' && req.method === 'POST') { const b = await body(req); if (!Array.isArray(b.rows) || !b.rows.length) return send(res, 400, { error: 'ما فيش صفوف' }); const r = DRG.importRows(b.rows.slice(0, 5000), !!b.replace, me); return send(res, r.error ? 400 : 200, r); }
      if (sub === 'demo' && req.method === 'POST') { if (liveNow()) return send(res, 400, { error: 'المنظومة في التشغيل الفعلي — ما ينفعش ترجع للأصناف التجريبية' }); return send(res, 200, DRG.reset(me)); }
      return send(res, 404, { error: 'مش موجود' });
    }
    /* ===== سجل الموظفين الحقيقي (شؤون العاملين) ===== */
    if (p.startsWith('/api/staff/')) {
      if (!isHR(me)) return send(res, 403, { error: 'لشؤون العاملين بس' });
      const sub = p.slice(11), b = req.method === 'POST' ? await body(req) : {}, done = r => { return send(res, r && r.error ? 400 : 200, r); };
      if (sub === 'list') return send(res, 200, STF.info());
      if (sub === 'save' && req.method === 'POST') return done(STF.save(b, me));
      if (sub === 'active' && req.method === 'POST') return done(STF.setActive(String(b.id || ''), !!b.on, me));
      if (sub === 'import' && req.method === 'POST') { if (!Array.isArray(b.rows) || !b.rows.length) return send(res, 400, { error: 'ما فيش صفوف' }); return done(STF.importRows(b.rows.slice(0, 3000), !!b.replace, me)); }
      if (sub === 'activate' && req.method === 'POST') { if (!b.on && liveNow()) return send(res, 400, { error: 'المنظومة في التشغيل الفعلي — ما ينفعش ترجع للأسماء التجريبية' }); return done(STF.activate(!!b.on, me)); }
      return send(res, 404, { error: 'مش موجود' });
    }
    if (p === '/api/presence/me') { if (!me.staff_id) return send(res, 403, { error: 'الحساب هذا مش مربوط بموظف' }); return send(res, 200, PRES.me(me, req.headers['x-device'])); }
    if (p === '/api/presence/punch' && req.method === 'POST') { if (!me.staff_id) return send(res, 403, { error: 'الحساب هذا مش مربوط بموظف' }); return send(res, 200, PRES.punch(me, await body(req, 1e6), req)); }
    /* ---------- قسائم الرواتب لتطبيق الموظف: شؤون العاملين وشاشة الرواتب ---------- */
    if (p === '/api/payslip/send' && req.method === 'POST') { if (!(isHR(me) || canPage(me, 'payroll.html'))) return send(res, 403, { error: 'لشؤون العاملين والرواتب بس' }); const b = await body(req); return send(res, 200, EMP.sendSlips(b.all ? null : (Array.isArray(b.ids) ? b.ids : [b.id]).filter(Boolean), me)); }
    /* ===== إشعارات الموبايل: الاشتراك من التطبيق ===== */
    if (p.startsWith('/api/push/')) {
      if (p === '/api/push/key') return send(res, 200, { key: PUSH.publicKey(), n: PUSH.mine(me) });
      if (p === '/api/push/sub' && req.method === 'POST') { const r = PUSH.subscribe(me, await body(req), req.headers['user-agent']); return send(res, r.error ? 400 : 200, r); }
      if (p === '/api/push/unsub' && req.method === 'POST') { const b = await body(req); return send(res, 200, PUSH.unsubscribe(me, b.endpoint)); }
      if (p === '/api/push/test' && req.method === 'POST') return send(res, 200, { sent: PUSH.toUsers([me.id], { title: '✅ الإشعارات شغالة', body: 'من هنا توصلك رسائل ' + (me.staff_id ? 'شؤون العاملين والراتب والجدول' : 'الأقسام') + ' حتى والتطبيق مسكّر', url: me.patient_mrn ? '/patient.html' : me.staff_id ? '/emp.html' : '/', tag: 'test' }) });
      return send(res, 404, {});
    }
    /* ===== المراسلات الداخلية بين الأقسام ===== */
    if (p === '/api/dm' || p.startsWith('/api/dm/')) {
      if (!DM.allowed(me)) return send(res, 403, { error: 'المراسلات الداخلية لحسابات الأقسام' });
      if (p === '/api/dm/n') return send(res, 200, DM.count(me));
      if (p === '/api/dm/read' && req.method === 'POST') { const b = await body(req); return send(res, 200, DM.read(me, b.with)); }
      if (p === '/api/dm' && req.method === 'POST') { const b = await body(req, 1e5), r = DM.send(me, b);
        if (!r.error) { const to = String(b.to || ''), ids = to === 'all' ? PUSH.usersWhere("(staff_id IS NULL OR staff_id='') AND (patient_mrn IS NULL OR patient_mrn='') AND username<>'screens' AND unit<>'rooms' AND username<>?", me.username) : PUSH.usersWhere('username=?', to); PUSH.toUsers(ids, { title: '📨 ' + (me.name || me.username), body: String(b.text || '').slice(0, 200), url: '/#dm', tag: 'dm-' + me.username }); }
        return send(res, r.error ? 400 : 200, r); }
      return send(res, 200, DM.list(me));
    }
    if (p === '/api/payroll/docshare') { if (!(isHR(me) || canPage(me, 'payroll.html'))) return send(res, 403, {}); return send(res, 200, EMP.docShares()); }
    /* ===== مكالمات الفيديو (Jitsi) — الإعداد للمدير، والقراءة للأطباء والأقسام ===== */
    if (p === '/api/video') { let v = {}; try { v = JSON.parse(meta('video') || '{}'); } catch (e) {} return send(res, 200, { on: !!v.on, server: v.server || 'https://meet.jit.si' }); }
    if (p === '/api/payroll/archive') { if (!(isHR(me) || canPage(me, 'payroll.html'))) return send(res, 403, {}); if (req.method === 'POST') return send(res, 200, EMP.closeMonth(me)); const k = url.searchParams.get('month'); return send(res, 200, k ? (EMP.archived(k) || { error: 'الشهر مش في الأرشيف' }) : EMP.archive()); }
    if (p === '/api/payslip/sent') { if (!(isHR(me) || canPage(me, 'payroll.html'))) return send(res, 403, {}); return send(res, 200, EMP.slipsSent(String(url.searchParams.get('month') || ''))); }
    /* ---------- الحضور بالموقع: شؤون العاملين والمدير ---------- */
    if (p.startsWith('/api/presence/hr/')) {
      if (!isHR(me)) return send(res, 403, { error: 'هذا لشؤون العاملين والمدير العام' });
      const q = url.searchParams, sub = p.slice(17);
      if (sub === 'board') return send(res, 200, Object.assign(PRES.board(), { openRequests: EMP.openCount(), unreadMsgs: EMP.unread('hr') }));
      if (sub === 'requests') { if (req.method === 'POST') return send(res, 200, EMP.answer(await body(req), me)); return send(res, 200, EMP.all(Object.fromEntries(q))); }
      if (sub === 'payslip') return send(res, 200, EMP.payslip(q.get('staff')));
      if (sub === 'evals') { if (req.method === 'POST') { const r = EMP.saveEval(await body(req), me); return send(res, r.error ? 400 : 200, r); } return send(res, 200, { crit: EMP.CRIT, list: EMP.evals(String(q.get('staff') || '')) }); }
      if (sub === 'eos') { if (req.method === 'POST') { const b = await body(req), r = EMP.eosDone(String(b.staff || ''), b.last, b.reason, me); if (r.ok) STF.setActive(String(b.staff), false, me); return send(res, r.error ? 400 : 200, r); } return send(res, 200, EMP.eos(String(q.get('staff') || ''), q.get('last'), q.get('reason'))); }
      if (sub === 'roster') { if (req.method === 'POST') { const b = await body(req, 2e6), r = PRES.saveRoster(b, me);
          if (b.notify && r.changed.length) { const [y, m] = String(b.month || '').split('-'); r.changed.forEach(id => EMP.msgSend('hr', me.name || 'شؤون العاملين', id, `جدول مناوباتك لشهر ${m}/${y} نزل 📅\nشوفه في «حضوري» ← جدول دوامي.`, true, 'notice')); }
          return send(res, 200, r); } return send(res, 200, PRES.roster(q.get('month'))); }
      if (sub === 'msgs') { if (req.method === 'POST') { const b = await body(req, 1e5); return send(res, 200, EMP.msgSend('hr', me.name || 'شؤون العاملين', b.to, b.text, true, b.kind)); } if (q.get('staff')) return send(res, 200, { msgs: EMP.thread(q.get('staff')) }); return send(res, 200, EMP.hrMsgs()); }
      if (sub === 'read' && req.method === 'POST') { const b = await body(req); return send(res, 200, EMP.msgRead('hr', b.with)); }
      if (sub === 'events') return send(res, 200, PRES.events(Object.fromEntries(q)));
      if (sub === 'selfie') { const f = PRES.selfiePath(+q.get('id')); if (!f || !fs.existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' }); return fs.createReadStream(f).pipe(res); }
      if (sub === 'month') return send(res, 200, PRES.monthOf(q.get('staff'), q.get('t')));
      if (sub === 'devices') { if (req.method === 'POST') { const b = await body(req); PRES.decide(+b.id, b.status, me); } return send(res, 200, PRES.devices()); }
      if (sub === 'sched' && req.method === 'POST') { const b = await body(req); (Array.isArray(b.ids) ? b.ids : [b.id]).forEach(id => PRES.setSched(String(id), b, me)); return send(res, 200, { ok: true }); }
      if (sub === 'settings') { if (req.method === 'POST') PRES.saveCfg(await body(req), me); return send(res, 200, Object.assign({ myIp: PRES.clientIp(req) }, PRES.cfg())); }
      if (sub === 'accounts') { if (req.method === 'POST') { const b = await body(req); return send(res, 200, b.reset ? { reset: PRES.resetEmp(String(b.reset), me) } : { created: PRES.makeAccounts(Array.isArray(b.ids) ? b.ids : null, me) }); } return send(res, 200, PRES.accounts()); }
    }
    if (p === '/api/state') { const c = PRES.cfg(); return send(res, 200, { ver: VER, me: Object.assign(pub(me), { hosp: c.lat != null && c.lng != null ? { lat: c.lat, lng: c.lng } : null }), state: me.patient_mrn ? PAT.state(me.patient_mrn) : me.room_bed ? ROOM.state(me.room_bed) : state(keysOf(me)), hot: { days: HOT_DAYS, final: FINAL } }); }
    if (p === '/api/hist') { const r = hist(keysOf(me), url.searchParams); return send(res, r.error ? (r.status || 400) : 200, r); }
    if (p === '/api/ai/status') return send(res, 200, me.patient_mrn || me.as_by ? { on: false } : AI.status(me));
    if (p === '/api/ai/ask' && req.method === 'POST') { if (me.patient_mrn || me.as_by) return send(res, 403, { error: 'مش مسموح' }); const r = await AI.ask(me, await body(req)); return send(res, r.status || 200, r); }
    if (p === '/api/patch' && req.method === 'POST') {
      const { cid, ops, ifVer, seed } = await body(req);
      if (!Array.isArray(ops) || !ops.length) return send(res, 200, { ver: VER });
      if (ifVer !== undefined && ifVer !== VER) return send(res, 409, { error: 'البيانات اتغيرت', ver: VER });
      const PG = me.patient_mrn ? PAT.guard(me, ops) : me.room_bed ? ROOM.guard(me, ops) : null; // المريض: إضافات لملفه هو بس
      const keys = keysOf(me), allowed = PG ? PG.ok : ops.filter(o => ACCESS.allowed(keys, o.c)), noPerm = ops.length - allowed.length;
      const demoSeed = seed && isMgr(me) && !me.as_by && (kvOf('seeded') || '') !== 'live'; // تجديد بيانات العرض اليومي: يستبدل كل شي، ما يمشيش على قواعد العمل اليومي
      const G = demoSeed ? { ok: allowed, why: [] } : guard(me, allowed), okOps = G.ok, dropped = ops.length - okOps.length, why = G.why.slice();
      if (noPerm) { why.push('بيانات مش من صلاحية حسابك'); audit(me, 'denied-write', [...new Set(ops.filter(o => !allowed.includes(o)).map(o => o.c))].slice(0, 6).join(','), noPerm + ' تغيير مرفوض', req); }
      if (G.why.length) audit(me, 'denied-rule', [...new Set(allowed.filter(o => !okOps.includes(o)).map(o => o.c))].join(','), G.why.join(' • '), req);
      if (!okOps.length) return send(res, 200, { ver: VER, dropped, why });
      const waIds = okOps.filter(o => o.c === 'wa' && o.op === 'put').map(o => String(o.id));
      const before = new Set(waIds.filter(id => db.prepare("SELECT 1 FROM items WHERE coll='wa' AND id=?").get(id)));
      const prevN = new Map(); for (const o of okOps) if (o.op === 'put' && NTF.watch.has(o.c)) prevN.set(o.c + '|' + o.id, itemOf(o.c, o.id));
      const fixed = applyOps(okOps);
      if (prevN.size) setImmediate(() => NTF.onChange(okOps.filter(o => NTF.watch.has(o.c)), prevN));
      if (waIds.length) INT.onOps(okOps, before); // رسائل واتساب جديدة ← تنبعت فعلياً
      const colls = [...new Set(okOps.map(o => o.c))].filter(c => c !== 'events').slice(0, 6).join(',');
      if (colls) audit(me, 'write', colls, ops.length + ' تغيير', req);
      broadcast({ ver: VER, cid, by: me.username, ops: okOps });
      return send(res, 200, { ver: VER, dropped, why, fix: fixed });
    }
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write('retry: 3000\n\n'); res.write('data: ' + JSON.stringify({ hello: VER }) + '\n\n'); const c = { res, user: me.username, uid: me.id, keys: keysOf(me), pm: me.patient_mrn || null, rm: me.room_bed || null }; clients.add(c); req.on('close', () => clients.delete(c)); return;
    }
    if (p === '/api/changes') return send(res, 200, changesSince({ keys: keysOf(me), pm: me.patient_mrn || null, rm: me.room_bed || null }, Math.max(0, +url.searchParams.get('since') || 0)));
    if (p === '/api/online') return send(res, 200, [...clients].map(c => c.user));

    /* ---------- إدارة الحسابات (مدير المنظومة) ---------- */
    if (p.startsWith('/api/admin/')) {
      if (me.as_by) return send(res, 403, { error: 'الإعدادات الحساسة مقفولة في الدخول التجريبي' });
      if (!me.admin) return send(res, 403, { error: 'هذا لمدير المنظومة بس' });
      if (p === '/api/admin/users') return send(res, 200, db.prepare('SELECT id,username,name,unit,grp,pages,home,admin,active,must_change,last_login,staff_id,doctor_id FROM users WHERE patient_mrn IS NULL ORDER BY id').all().map(u => Object.assign(u, { pages: JSON.parse(u.pages), online: [...clients].some(c => c.uid === u.id) })));
      if (p === '/api/admin/audit') {
        const q = url.searchParams; if (!q.has('limit')) return send(res, 200, db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT ?').all(Math.min(1000, +q.get('n') || 300)));
        // سجل العمليات بالصفحات: بحث (حساب، عملية، تفاصيل، جهاز) + من/إلى تاريخ
        const W = [], P = [], t = String(q.get('q') || '').trim().slice(0, 80);
        if (t) { W.push("(user LIKE ? ESCAPE '!' OR action LIKE ? ESCAPE '!' OR coll LIKE ? ESCAPE '!' OR ref LIKE ? ESCAPE '!' OR ip LIKE ? ESCAPE '!')"); const v = '%' + t.replace(/[!%_]/g, m => '!' + m) + '%'; P.push(v, v, v, v, v); }
        if (+q.get('from')) { W.push('at >= ?'); P.push(+q.get('from')); } if (+q.get('to')) { W.push('at <= ?'); P.push(+q.get('to')); }
        const where = W.length ? 'WHERE ' + W.join(' AND ') : '', limit = Math.min(200, Math.max(1, +q.get('limit') || 10)), offset = Math.max(0, +q.get('offset') || 0);
        return send(res, 200, { total: db.prepare('SELECT COUNT(*) n FROM audit ' + where).get(...P).n, items: db.prepare('SELECT * FROM audit ' + where + ' ORDER BY id DESC LIMIT ? OFFSET ?').all(...P, limit, offset) });
      }
      // قوالب الأقسام: كل قسم وشاشاته الافتراضية — الحساب الجديد ياخذها وبعدين تتعدل شاشة شاشة
      if (p === '/api/admin/units') return send(res, 200, Object.values(unitAccounts()).map(a => ({ unit: a.unit, name: a.name, grp: a.grp, home: a.home, pages: [...a.pages] })));
      if (p === '/api/admin/user' && req.method === 'POST') {
        const b = await body(req), u = db.prepare('SELECT * FROM users WHERE id=?').get(+b.id); if (!u) return send(res, 404, { error: 'الحساب مش موجود' });
        if (u.id === me.id && (b.active === false || b.super === false)) return send(res, 400, { error: 'ما تقدرش توقّف حسابك انت أو تشيل منه صلاحية الحساب الأعلى' });
        const supers = () => db.prepare('SELECT COUNT(*) n FROM users WHERE admin=1 AND active=1').get().n;
        if (u.admin && (b.active === false || b.super === false) && supers() <= 1) return send(res, 400, { error: 'لازم يبقى حساب أعلى واحد مفعّل على الأقل' });
        const v = cleanUser(b, u); if (v.error) return send(res, 400, v);
        let out = { ok: true };
        if (typeof b.active === 'boolean') { db.prepare('UPDATE users SET active=? WHERE id=?').run(b.active ? 1 : 0, u.id); if (!b.active) db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id); audit(me, b.active ? 'user-on' : 'user-off', 'users', u.username, req); }
        if (b.reset) { const pw = genPw(), salt = crypto.randomBytes(16).toString('hex'); db.prepare('UPDATE users SET salt=?, pass=?, must_change=1 WHERE id=?').run(salt, hashPw(pw, salt), u.id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id); audit(me, 'reset-pw', 'users', u.username, req); out.pw = pw; }
        if (v.pages) { db.prepare('UPDATE users SET pages=?, pages_locked=1 WHERE id=?').run(JSON.stringify(v.pages), u.id); audit(me, 'pages', 'users', u.username + ': ' + v.pages.length + ' شاشة', req); }
        if (v.name) db.prepare('UPDATE users SET name=? WHERE id=?').run(v.name, u.id);
        if (v.unit !== undefined) db.prepare('UPDATE users SET unit=?, grp=? WHERE id=?').run(v.unit, v.grp, u.id);
        if (v.home) db.prepare('UPDATE users SET home=? WHERE id=?').run(v.home, u.id);
        if (v.doctor_id !== undefined) { db.prepare('UPDATE users SET doctor_id=? WHERE id=?').run(v.doctor_id, u.id); audit(me, 'doctor-link', 'users', u.username + ' ← ' + (v.doctor_id || 'بدون طبيب'), req); }
        if (typeof b.super === 'boolean' && !!u.admin !== b.super) { db.prepare('UPDATE users SET admin=? WHERE id=?').run(b.super ? 1 : 0, u.id); audit(me, b.super ? 'super-on' : 'super-off', 'users', u.username, req); }
        kick(u.id); // أي جهاز فاتح بالحساب هذا يعيد التحميل بالصلاحيات الجديدة (أو يطلع لو اتوقف)
        return send(res, 200, out);
      }
      if (p === '/api/admin/user-new' && req.method === 'POST') {
        const b = await body(req), un = String(b.username || '').trim().toLowerCase();
        if (!/^[a-z][a-z0-9._-]{2,30}$/.test(un)) return send(res, 400, { error: 'اسم المستخدم بالإنجليزي، 3 حروف على الأقل، بدون مسافات' });
        if (db.prepare('SELECT 1 FROM users WHERE username=?').get(un)) return send(res, 400, { error: 'اسم المستخدم موجود من قبل' });
        if (!String(b.name || '').trim()) return send(res, 400, { error: 'اكتب اسم صاحب الحساب' });
        // من قالب قسم (unit) أو نسخة من حساب موجود (like) — وبعدها الشاشات المختارة لو انبعتت
        const src = b.like ? db.prepare('SELECT * FROM users WHERE username=?').get(String(b.like)) || {} : {};
        const tpl = b.unit ? unitAccounts()[String(b.unit)] : null;
        const base = { unit: tpl ? tpl.unit : src.unit || '', grp: tpl ? tpl.grp : src.grp || '', pages: tpl ? [...tpl.pages] : JSON.parse(src.pages || '[]'), home: tpl ? tpl.home : src.home || 'index.html' };
        const v = cleanUser(Object.assign({ unit: base.unit }, b), base); if (v.error) return send(res, 400, v);
        const pages = v.pages || base.pages, superU = b.super === true;
        if (!superU && !pages.length) return send(res, 400, { error: 'اختار شاشة وحدة على الأقل' });
        const pw = genPw(), salt = crypto.randomBytes(16).toString('hex');
        db.prepare('INSERT INTO users(username,name,unit,grp,pages,home,admin,salt,pass,must_change,active,created,pages_locked,doctor_id) VALUES(?,?,?,?,?,?,?,?,?,1,1,?,1,?)').run(un, v.name || un, v.unit !== undefined ? v.unit : base.unit, v.grp !== undefined ? v.grp : base.grp, JSON.stringify(superU ? ['*'] : pages), v.home || (superU ? 'accounts.html' : base.home), superU ? 1 : 0, salt, hashPw(pw, salt), Date.now(), v.doctor_id || null);
        audit(me, 'user-new', 'users', un + (superU ? ' (حساب أعلى)' : ''), req); return send(res, 200, { ok: true, pw });
      }
      if (p === '/api/admin/video' && req.method === 'POST') { const b = await body(req), srv = String(b.server || 'https://meet.jit.si').trim().replace(/\/+$/, ''); if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(srv)) return send(res, 400, { error: 'رابط سيرفر الفيديو لازم يكون https' }); meta('video', JSON.stringify({ on: !!b.on, server: srv })); audit(me, 'video-' + (b.on ? 'on' : 'off'), 'integrations', srv, req); return send(res, 200, { ok: true }); }
      if (p === '/api/admin/ai') { const r = req.method === 'POST' ? await AI.save(await body(req), me) : await AI.info(); return send(res, r.error ? 400 : 200, r); }
      if (p === '/api/admin/integrations') { if (req.method === 'POST') INT.save(await body(req), me); return send(res, 200, INT.info()); }
      if (p === '/api/admin/wa-test' && req.method === 'POST') { const b = await body(req); return send(res, 200, await INT.testSend(String(b.phone || ''), String(b.text || ''), me)); }
      if (p === '/api/admin/att-import' && req.method === 'POST') { const b = await body(req); if (!Array.isArray(b.rows)) return send(res, 400, { error: 'الملف فاضي' }); return send(res, 200, INT.importRows(b.rows.slice(0, 50000), me)); }
      if (p === '/api/admin/backup' && req.method === 'POST') { const f = backup(); audit(me, 'backup', '', path.basename(f), req); return send(res, 200, { ok: true, file: path.basename(f) }); }
      /* ===== النسخ الاحتياطي: مكان ثاني + تنزيل + استرجاع ===== */
      if (p === '/api/admin/backups') return send(res, 200, backupsInfo());
      if (p === '/api/admin/backup-dir' && req.method === 'POST') {
        const b = await body(req), d = String(b.dir || '').trim();
        if (!d) { meta('backup_dir', ''); meta('mirror_err', ''); audit(me, 'backup-dir', '', '(بدون)', req); return send(res, 200, backupsInfo()); }
        if (!path.isAbsolute(d)) return send(res, 400, { error: 'اكتب المسار كامل، مثلاً E:\\ أو D:\\Backups' });
        if (path.resolve(d).toLowerCase().startsWith(path.resolve(DATA).toLowerCase())) return send(res, 400, { error: 'اختار مكان برا فولدر المنظومة' });
        try { fs.mkdirSync(path.join(d, 'نسخ-منظومة-مستشفى-بيروت'), { recursive: true }); const t = path.join(d, 'نسخ-منظومة-مستشفى-بيروت', '.test'); fs.writeFileSync(t, 'ok'); fs.rmSync(t); }
        catch (e) { return send(res, 400, { error: 'ما نقدروش نكتبوا في المكان هذا: ' + e.message }); }
        meta('backup_dir', d); audit(me, 'backup-dir', '', d, req); backup(); return send(res, 200, backupsInfo());
      }
      if (p === '/api/admin/backup-file') {
        const n = path.basename(String(url.searchParams.get('f') || '')), f = path.join(DATA, 'backups', n);
        if (!(n.startsWith('hospital-') && n.endsWith('.db')) || !fs.existsSync(f)) return send(res, 404, { error: 'مش موجودة' });
        audit(me, 'backup-download', '', n, req);
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="' + n + '"', 'Content-Length': fs.statSync(f).size }); return fs.createReadStream(f).pipe(res);
      }
      if (p === '/api/admin/restore' && req.method === 'POST') {
        const b = await body(req), n = path.basename(String(b.f || '')), f = path.join(DATA, 'backups', n);
        if (b.confirm !== 'استرجاع') return send(res, 400, { error: 'اكتب «استرجاع» للتأكيد' });
        if (!(n.startsWith('hospital-') && n.endsWith('.db')) || !fs.existsSync(f)) return send(res, 404, { error: 'النسخة مش موجودة' });
        if (!process.env.HOSP_SUPERVISED) return send(res, 400, { error: 'السيرفر شغال بدون المشغّل — طفّيه وشغّله من «تشغيل-دائم.vbs» وبعدها جرّب' });
        try { const chk = new DatabaseSync(f, { readOnly: true }); const ok = chk.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name IN ('users','items','kv')").get().n === 3; chk.close(); if (!ok) throw new Error('الملف مش نسخة من المنظومة'); } catch (e) { return send(res, 400, { error: 'النسخة خربانة: ' + e.message }); }
        const cur = backup('before-restore'); if (!fs.existsSync(cur)) return send(res, 500, { error: 'ما قدرناش ناخذو نسخة من الوضع الحالي — الاسترجاع اتلغى' }); audit(me, 'restore', '', n, req);
        const tmp = path.join(DATA, 'restore-pending.db'); fs.copyFileSync(f, tmp); // نسخة ثابتة من النسخة المختارة قبل أي تنظيف
        send(res, 200, { ok: true, saved: path.basename(cur) });
        broadcast({ reload: true });
        setTimeout(() => { try { db.close(); const D = path.join(DATA, 'hospital.db'); ['-wal', '-shm'].forEach(x => fs.rmSync(D + x, { force: true })); fs.copyFileSync(tmp, D); fs.rmSync(tmp, { force: true }); console.log('  ✓ استرجاع النسخة ' + n); } catch (e) { console.error('restore', e.message); } process.exit(75); }, 400);
        return;
      }
      // رابط التحقق العام (بعد النقل للسحابة) — الـ QR على المستندات الجديدة يستعمله
      if (p === '/api/admin/public-url' && req.method === 'POST') {
        const b = await body(req), u = String(b.url || '').trim().replace(/\/+$/, '');
        if (u && !/^https?:\/\/[^\s/]+(:\d+)?(\/[^\s]*)?$/i.test(u)) return send(res, 400, { error: 'الرابط لازم يبدا بـ https:// مثلاً https://beirut-hospital.ly' });
        meta('public_url', u); audit(me, 'public-url', '', u || '(شبكة المستشفى)', req); return send(res, 200, { ok: true, base: DOCS.base() });
      }
      /* ===== الجاهزية للتشغيل الفعلي ===== */
      if (p === '/api/admin/readiness') return send(res, 200, readiness());
      if (p === '/api/admin/go-live' && req.method === 'POST') {
        if (me.as_by) return send(res, 403, { error: 'لمدير المنظومة' });
        const b = await body(req); if (b.confirm !== 'تشغيل فعلي') return send(res, 400, { error: 'اكتب «تشغيل فعلي» بالضبط للتأكيد' });
        const f = backup(); if (!fs.existsSync(f)) return send(res, 500, { error: 'النسخة الاحتياطية ما اتعملتش — ما مسحناش حاجة' });
        db.exec('BEGIN');
        try {
          db.exec('DELETE FROM items'); noIdx.clear();
          const keep = new Set(LIVE_KEEP); for (const r of db.prepare('SELECT k FROM kv').all()) if (!keep.has(r.k)) delKv.run(r.k);
          setKv.run('seeded', JSON.stringify('live'));
          // سيارات الإسعاف كلها في المستشفى وجاهزة
          const units = {}; (HDATA.UNITS || []).forEach(u => { units[u.id] = { status: 'free', x: HDATA.HOSP_POS ? HDATA.HOSP_POS[0] : u.x, y: HDATA.HOSP_POS ? HDATA.HOSP_POS[1] : u.y, mission: null }; }); setKv.run('units', JSON.stringify(units));
          if (b.clearTests) db.exec("DELETE FROM presence_events; DELETE FROM emp_requests; DELETE FROM wa_log; DELETE FROM att_raw; DELETE FROM mon_events; DELETE FROM mon_counts; DELETE FROM emp_devices WHERE status!='approved';");
          meta('testing', 'off'); db.prepare('DELETE FROM sessions WHERE as_by IS NOT NULL').run(); // لوحة التجارب تتقفل
          meta('live_at', Date.now()); meta('ver', ++VER); db.exec('COMMIT');
        } catch (e) { db.exec('ROLLBACK'); console.error('go-live', e); return send(res, 500, { error: 'صار خطأ وما تغيّر شي: ' + e.message }); }
        try { if (b.clearTests) PRES.publishDuty(); } catch (e) {}
        audit(me, 'go-live', '', path.basename(f), req);
        broadcast({ ver: VER, reload: true }); return send(res, 200, { ok: true, backup: path.basename(f) });
      }
      if (p === '/api/admin/wipe' && req.method === 'POST') {
        const b = await body(req); if (b.confirm !== 'WIPE') return send(res, 400, { error: 'لازم تأكيد' });
        backup(); db.exec('DELETE FROM items'); noIdx.clear(); { const keep = new Set(LIVE_KEEP); for (const r of db.prepare('SELECT k FROM kv').all()) if (!keep.has(r.k)) delKv.run(r.k); } meta('ver', ++VER); audit(me, 'wipe', '', b.reseed ? 'reseed' : 'empty', req);
        if (!b.reseed) applyOps([{ c: 'seeded', op: 'set', v: 'live' }]);
        broadcast({ ver: VER, reload: true }); return send(res, 200, { ok: true });
      }
    }
    send(res, 404, { error: 'غير موجود' });
  } catch (e) { console.error(e); try { send(res, 500, { error: 'خطأ في السيرفر' }); } catch (x) {} }
};
const server = http.createServer(handler);

/* ===== التشغيل الفعلي: اللي يتحفظ عند مسح البيانات التجريبية (حضور حقيقي وإعدادات) ===== */
const LIVE_KEEP = ['attReal', 'onDuty', 'ls:hosp.perm', 'ls:hosp.users.act', 'ls:hosp.wa.rules', 'ls:hosp.rep.sched', 'ls:hosp.amb.unit'];
// العنوان اللي موبايلات المرضى تفتحه: الرابط العام (بعد السحابة)، وإلا الرابط الآمن https على شبكة المستشفى لو الشهادة موجودة، وإلا عنوان السيرفر على الشبكة
const appBase = () => (meta('public_url') || (fs.existsSync(path.join(DATA, 'certs', 'server.crt')) ? DOCS.base().replace(/^http:\/\/([^:/]+):\d+/, 'https://$1:' + (+process.env.HTTPS_PORT || 8443)) : DOCS.base())).replace(/\/+$/, '');
const liveNow = () => (db.prepare("SELECT v FROM kv WHERE k='seeded'").get() || {}).v === '"live"';
function readiness() {
  const c = PRES.cfg(), seeded = (db.prepare("SELECT v FROM kv WHERE k='seeded'").get() || {}).v, live = seeded === '"live"';
  const users = db.prepare("SELECT username, name, must_change FROM users WHERE active=1 AND staff_id IS NULL").all();
  const defPw = users.filter(u => u.must_change && u.username !== 'admin'), admin = users.find(u => u.username === 'admin');
  const bk = fs.readdirSync(path.join(DATA, 'backups')).filter(x => x.endsWith('.db')).sort(), lastBk = bk.length ? fs.statSync(path.join(DATA, 'backups', bk[bk.length - 1])).mtimeMs : 0;
  const I = INT.info(), M = MON.cfg(), cams = (M.cameras || []), realCams = cams.filter(x => /^rtsp|^http/i.test(String(x.url || x.src || '')));
  const zk = Object.values(I.att.devices || {}), zkOk = zk.filter(x => x && (x.status === 'approved' || x.approved === true || x.ok));
  const R = []; const add = (k, t, st, why, fix, href) => R.push({ k, t, st, why, fix, href });
  add('mode', 'وضع المنظومة', live ? 'ok' : 'todo', live ? 'تشغيل فعلي من ' + new Date(+meta('live_at') || Date.now()).toLocaleDateString('en-GB') : 'لسه وضع العرض — بيانات تجريبية تتجدد كل يوم', 'اضغط «ابدأ التشغيل الفعلي» تحت');
  add('loc', 'موقع المستشفى للبصمة والإسعاف', c.lat == null ? 'bad' : c.trial ? 'warn' : 'ok', c.lat == null ? 'ما تحددش' : c.trial ? 'وضع التجربة شغال — الموقع المسجّل هو مكان التجربة مش المستشفى' : 'محدد • نصف القطر ' + c.radius + 'م', 'من داخل المستشفى: الحضور بالموقع ← الإعدادات ← «موقعي الحالي» ← حفظ', 'presence.html');
  add('test', 'لوحة التجارب (دخول بدون كلمة مرور)', testingOn() ? 'bad' : 'ok', testingOn() ? 'مفتوحة — أي حد على الشبكة يدخل الأقسام' : 'مقفولة', 'تتقفل وحدها مع التشغيل الفعلي، أو من لوحة التجارب', 'testing.html');
  add('pw', 'كلمات مرور الأقسام', defPw.length ? 'warn' : 'ok', defPw.length ? defPw.length + ' حساب لسه على كلمة المرور المؤقتة (تتغير إجبارياً أول دخول)' : 'كل الأقسام غيّروها', 'سلّم كل قسم كرته — أول دخول يغيّرها', 'accounts.html');
  add('admin', 'كلمة مرور مدير المنظومة', admin && !admin.must_change ? 'ok' : 'bad', admin && !admin.must_change ? 'متغيّرة' : 'لسه الافتراضية', 'حسابي ← كلمة المرور', 'account.html');
  add('https', 'الرابط الآمن (للموبايلات: البصمة والـ GPS)', fs.existsSync(path.join(DATA, 'certs', 'server.crt')) ? 'ok' : 'bad', fs.existsSync(path.join(DATA, 'certs', 'server.crt')) ? 'شغال على 8443 — كل موبايل يركّب الشهادة مرة من cert.html' : 'ما فيش شهادة', 'node tools/make-cert.js', 'cert.html');
  const mOk = +meta('mirror_ok') || 0, mDir = meta('backup_dir'), mErr = meta('mirror_err');
  add('backup', 'النسخ الاحتياطي', !lastBk ? 'bad' : mDir && !mErr && Date.now() - mOk < 26 * 36e5 ? 'ok' : mDir && mErr ? 'bad' : 'warn', !lastBk ? 'ما فيش نسخ' : mDir ? (mErr ? 'النسخة الثانية فشلت: ' + mErr : 'كل يوم نسختين: على الجهاز + ' + mDir + ' (آخر وحدة ' + new Date(mOk).toLocaleString('en-GB') + ')') : 'آخر نسخة ' + new Date(lastBk).toLocaleString('en-GB') + ' — ' + bk.length + ' نسخة، كلها على نفس الجهاز', 'حدد مكان ثاني للنسخ (هارد خارجي أو فولدر OneDrive) — لو الجهاز خرب تضيع كل البيانات', 'backup.html');
  add('staff', 'قائمة الموظفين والأطباء الحقيقية', STF.isReal() ? 'ok' : 'todo', STF.isReal() ? 'مفعّلة — ' + HDATA.STAFF.length + ' موظف حقيقي' : 'الأسماء الحالية (' + (HDATA.STAFF || []).length + ' موظف) تجريبية — الرواتب والبصمة والحجز يعتمدوا عليها', 'شؤون العاملين ← سجل الموظفين: لصق من إكسل أو إدخال واحد واحد، وبعدها «فعّل القائمة»', 'staff.html');
  add('stock', 'جرد الصيدلية والمخازن وبنك الدم', DRG.isReal() && meta('stock_counted') ? 'ok' : 'todo', DRG.isReal() && meta('stock_counted') ? 'الأصناف الحقيقية (' + HDATA.DRUGS.length + ' صنف) — آخر جرد ' + new Date(+meta('stock_counted')).toLocaleDateString('en-GB') + ' • بنك الدم يتدخل من شاشته' : live ? 'المخزون يبدا صفر في التشغيل الفعلي — لازم يتدخل الجرد الحقيقي' : 'الأصناف والكميات الحالية تجريبية', 'الصيدلي أو أمين المخزن: «جرد وأصناف الأدوية» ← استيراد من إكسل', 'stock.html');
  { const miss = ['prices', 'insurers', 'partners'].filter(x => !CAT.isReal(x)); add('catalog', 'الأسعار وشركات التأمين والشركاء', miss.length ? 'todo' : 'ok', miss.length ? 'لسه تجريبية: ' + miss.map(x => ({ prices: 'أسعار التحاليل والأشعة', insurers: 'شركات التأمين', partners: 'الشركاء' })[x]).join('، ') : 'الحقيقية مدخلة', 'catalog.html'); }
  add('wa', 'واتساب الرسمي', I.wa.mode === 'live' && I.wa.hasToken ? 'ok' : 'todo', I.wa.mode === 'live' ? 'مربوط' : 'وضع ' + (I.wa.mode || 'off') + ' — الرسايل ما تطلعش للمرضى', 'حساب Meta Business ورقم مخصص', 'integrations.html');
  add('zk', 'أجهزة البصمة', zkOk.length ? 'ok' : 'todo', zkOk.length ? zkOk.length + ' جهاز معتمد' : 'ما فيش جهاز مربوط — الموظفين يبصموا من التطبيق بس', 'نوع الجهاز من المستشفى', 'integrations.html');
  add('cam', 'الكاميرات', realCams.length ? 'ok' : 'todo', realCams.length ? realCams.length + ' كاميرا حقيقية' : 'مجرّبة على فيديو تجريبي بس', 'روابط RTSP من المستشفى', 'cameras.html');
  const pubU = meta('public_url');
  add('qr', 'رابط التحقق من المستندات (QR)', pubU ? 'ok' : 'todo', pubU ? 'عام: ' + pubU : 'الـ QR يفتح بس من داخل شبكة المستشفى (' + DOCS.base() + ')', 'بعد النقل للسحابة حط الرابط العام تحت — جهة العمل أو التأمين يقدروا يتحققوا من أي مكان', 'docs.html');
  add('tg', 'تنبيهات تيليجرام', M.telegram && M.telegram.token ? 'ok' : 'todo', M.telegram && M.telegram.token ? 'مربوط' : 'مش مربوط — التقرير اليومي وتنبيهات الكاميرات ما يوصلوش للموبايل', 'بوت تيليجرام من المستشفى', 'cameras.html');
  const n = k => db.prepare('SELECT COUNT(*) n FROM ' + k).get().n;
  return { live, publicUrl: meta('public_url') || '', items: R, counts: { items: n('items'), presence: n('presence_events'), requests: n('emp_requests'), wa: n('wa_log'), mon: n('mon_events'), pendingDevices: db.prepare("SELECT COUNT(*) n FROM emp_devices WHERE status!='approved'").get().n }, keep: LIVE_KEEP };
}

/* ===== النسخ الاحتياطي اليومي ===== */
function backup(tag) { // الاسم فيه الثواني باش نسختين في نفس الدقيقة ما يكتبوش على بعض
  const f = path.join(DATA, 'backups', 'hospital-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + (tag ? '-' + tag : '') + '.db');
  try { fs.rmSync(f, { force: true }); db.exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`); } catch (e) { console.error('backup', e.message); }
  const all = fs.readdirSync(path.join(DATA, 'backups')).filter(x => x.endsWith('.db')).sort();
  all.slice(0, Math.max(0, all.length - 30)).forEach(x => fs.rmSync(path.join(DATA, 'backups', x), { force: true }));
  mirror(f);
  return f;
}
/* نسخة ثانية برا الجهاز (هارد خارجي، فلاشة، فولدر OneDrive/Google Drive، أو جهاز ثاني على الشبكة) */
const MIRROR_KEEP = 60;
function mirrorDir() { const d = meta('backup_dir'); return d ? path.join(d, 'نسخ-منظومة-مستشفى-بيروت') : null; }
function mirror(f) {
  const d = mirrorDir(); if (!d || !fs.existsSync(f)) return;
  try {
    fs.mkdirSync(d, { recursive: true }); fs.copyFileSync(f, path.join(d, path.basename(f)));
    const L = fs.readdirSync(d).filter(x => /^hospital-.*\.db$/.test(x)).sort(); L.slice(0, Math.max(0, L.length - MIRROR_KEEP)).forEach(x => fs.rmSync(path.join(d, x), { force: true }));
    // الملفات الممسوحة (أرشيف المرضى) ما تدخلش في ملف القاعدة — تتنسخ وحدها للمكان الثاني (الجديد بس)
    const SD = path.join(DATA, 'scans'); if (fs.existsSync(SD)) { const MD = path.join(d, 'scans'); fs.mkdirSync(MD, { recursive: true }); for (const x of fs.readdirSync(SD)) if (!fs.existsSync(path.join(MD, x))) fs.copyFileSync(path.join(SD, x), path.join(MD, x)); }
    meta('mirror_ok', Date.now()); meta('mirror_err', '');
  } catch (e) { meta('mirror_err', new Date().toLocaleString('en-GB') + ' — ' + e.message); console.error('mirror', e.message); }
}
function backupsInfo() {
  const B = path.join(DATA, 'backups'), list = fs.readdirSync(B).filter(x => x.endsWith('.db')).sort().reverse().map(x => { const st = fs.statSync(path.join(B, x)); return { f: x, size: st.size, at: st.mtimeMs }; });
  const d = mirrorDir(); let ml = [];
  try { if (d && fs.existsSync(d)) ml = fs.readdirSync(d).filter(x => x.endsWith('.db')); } catch (e) {}
  const drives = process.platform === 'win32' ? 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').filter(L => { try { return fs.existsSync(L + ':\\'); } catch (e) { return false; } }).map(L => L + ':\\') : [];
  return { list, dir: meta('backup_dir') || '', mirrorOk: +meta('mirror_ok') || 0, mirrorErr: meta('mirror_err') || '', mirrorCount: ml.length, drives, home: os.homedir(), supervised: !!process.env.HOSP_SUPERVISED, local: B };
}
setInterval(backup, 24 * 36e5);
/* ===== سجل الأحداث (events) يكبر كل دقيقة: السيرفر يحتفظ بآخر 5000 حدث — باقي البيانات (فواتير، قيود، حجوزات…) ما تتمسحش أبداً ===== */
const pruneEvents = () => { try { db.prepare("DELETE FROM items WHERE coll='events' AND seq < (SELECT MIN(seq) FROM (SELECT seq FROM items WHERE coll='events' ORDER BY seq DESC LIMIT 5000))").run(); } catch (e) { console.error('prune', e.message); } };
setInterval(pruneEvents, 36e5); pruneEvents();
/* مرة وحدة: تنظيف أي نص قديم محفوظ قبل حماية حقن الكود */
if (!meta('sanitized_v1')) {
  db.exec('BEGIN');
  for (const r of db.prepare('SELECT coll, id, v FROM items').all()) { const s = JSON.stringify(clean(JSON.parse(r.v))); if (s !== r.v) db.prepare('UPDATE items SET v=? WHERE coll=? AND id=?').run(s, r.coll, r.id); }
  for (const r of db.prepare('SELECT k, v FROM kv').all()) { const s = JSON.stringify(clean(JSON.parse(r.v))); if (s !== r.v) setKv.run(r.k, s); }
  meta('sanitized_v1', Date.now()); db.exec('COMMIT');
}
/* مرة وحدة: المطالبات وطلبات الموافقة المسبقة كانت قيمة وحدة (اثنين يحفظوا مع بعض ← واحد يمسح الثاني) — توا كل وحدة سجل مستقل */
if (!meta('lists_v2')) {
  db.exec('BEGIN');
  for (const [k, c] of [['ls:hosp.ins.claims', 'claims'], ['ls:hosp.ins.pa', 'preauth']]) {
    const v = kvOf(k); if (!Array.isArray(v)) continue;
    v.forEach((it, i) => { if (!isObj(it)) return; if (!it.id) it.id = c + '-' + i; if (c === 'preauth' && it.st && !it.status) it.status = it.st; putItem.run(c, String(it.id), JSON.stringify(it), ++SEQ); });
    delKv.run(k);
  }
  meta('lists_v2', Date.now()); meta('ver', ++VER); db.exec('COMMIT');
}
setInterval(() => db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now()), 36e5);

// رابط آمن https على الشبكة الداخلية (الموبايل ما يعطيش الموقع والكاميرا إلا على https) — الشهادة من data/certs
const HTTPS_PORT = +process.env.HTTPS_PORT || 8443, CERT = path.join(DATA, 'certs');
// عنوان الجهاز على الشبكة تغيّر؟ نجددوا شهادة السيرفر للعناوين الجديدة (بنفس شهادة المستشفى) — باش الموبايلات ما يطلعلهاش تحذير
try {
  const ext = path.join(CERT, 'server.ext');
  if (fs.existsSync(path.join(CERT, 'ca.key')) && fs.existsSync(ext)) {
    const san = fs.readFileSync(ext, 'utf8'), now = Object.values(require('os').networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
    const miss = now.filter(ip => !san.includes('IP:' + ip));
    if (miss.length) { require('child_process').execFileSync(process.execPath, [path.join(ROOT, 'tools', 'make-cert.js')], { env: Object.assign({}, process.env, { CERT_DIR: CERT }), stdio: 'ignore', timeout: 60000 }); console.log('  ✓ شهادة الرابط الآمن اتجددت للعناوين: ' + now.join('، ')); }
  }
} catch (e) { console.error('cert refresh', e.message); }
if (fs.existsSync(path.join(CERT, 'server.key')) && fs.existsSync(path.join(CERT, 'server.crt'))) {
  try { require('https').createServer({ key: fs.readFileSync(path.join(CERT, 'server.key')), cert: fs.readFileSync(path.join(CERT, 'server.crt')) }, handler).on('error', e => console.error('https', e.message)).listen(HTTPS_PORT, '0.0.0.0', () => console.log('  الرابط الآمن (للموبايل): https://<IP>:' + HTTPS_PORT)); } catch (e) { console.error('https', e.message); }
}
server.on('error', e => { if (e.code === 'EADDRINUSE') { console.log('المنظومة شغالة من قبل — افتح http://localhost:' + PORT); process.exit(0); } throw e; });
server.listen(PORT, process.env.HOST || '0.0.0.0', () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
  console.log('\n  منظومة مستشفى بيروت شغالة ✓');
  console.log('  على هذا الجهاز:      http://localhost:' + PORT);
  ips.forEach(ip => console.log('  من أجهزة المستشفى:   http://' + ip + ':' + PORT));
  console.log('  قاعدة البيانات: data/hospital.db  — نسخة احتياطية كل يوم في data/backups\n');
  backup();
});
