/* المراسلات الداخلية بين الأقسام — كل حساب قسم (الاستقبال، شؤون الموظفين، المختبر…) يراسل أي قسم ثاني
   الرسالة تتربط اختيارياً بمريض (رقم الملف). المدير ومدير المنظومة يقدروا يبعتوا تعميم لكل الأقسام.
   كل قسم يشوف محادثاته هو بس (السيرفر يفلتر) — حسابات الموظفين والمرضى عندهم تطبيقاتهم */
'use strict';
module.exports = function ({ db, audit }) {
  db.exec(`CREATE TABLE IF NOT EXISTS dept_msgs(id INTEGER PRIMARY KEY, from_u TEXT, from_name TEXT, to_u TEXT, text TEXT, mrn TEXT, at INTEGER, read_at INTEGER);
  CREATE INDEX IF NOT EXISTS dm_to ON dept_msgs(to_u, at); CREATE INDEX IF NOT EXISTS dm_from ON dept_msgs(from_u, at);
  CREATE TABLE IF NOT EXISTS dept_seen(u TEXT PRIMARY KEY, all_id INTEGER DEFAULT 0);`);
  const allowed = me => !!me && !me.staff_id && !me.patient_mrn && !['screens', 'rooms'].includes(me.username);
  const units = () => db.prepare("SELECT username id, name, grp FROM users WHERE active=1 AND (staff_id IS NULL OR staff_id='') AND (patient_mrn IS NULL OR patient_mrn='') AND username NOT IN ('screens','rooms') ORDER BY grp, name").all();
  const nameOf = u => u === 'all' ? '📢 تعميم لكل الأقسام' : ((db.prepare('SELECT name FROM users WHERE username=?').get(u) || {}).name || u);
  const seenAll = u => (db.prepare('SELECT all_id FROM dept_seen WHERE u=?').get(u) || {}).all_id || 0;
  const row = r => ({ id: r.id, from: r.from_u, fromName: r.from_name, to: r.to_u, text: r.text, mrn: r.mrn || '', at: r.at, read: !!r.read_at });
  function list(me) {
    const u = me.username, sa = seenAll(u), T = {};
    const rows = db.prepare("SELECT * FROM dept_msgs WHERE to_u=? OR from_u=? OR to_u='all' ORDER BY id DESC LIMIT 800").all(u, u).reverse();
    for (const r of rows) {
      const other = r.to_u === 'all' ? 'all' : (r.from_u === u ? r.to_u : r.from_u);
      const t = T[other] = T[other] || { with: other, name: nameOf(other), broadcast: other === 'all', msgs: [], unread: 0 };
      t.msgs.push(row(r)); if (r.from_u !== u && (other === 'all' ? r.id > sa : !r.read_at)) t.unread++;
    }
    const threads = Object.values(T).map(t => Object.assign(t, { last: t.msgs[t.msgs.length - 1] })).sort((a, b) => b.last.at - a.last.at);
    return { me: { id: u, name: me.name }, canAll: !!(me.admin || (me.pagesArr || []).includes('*')), units: units().filter(x => x.id !== u), threads, unread: threads.reduce((s, t) => s + t.unread, 0) };
  }
  function count(me) {
    const u = me.username, a = db.prepare('SELECT COUNT(*) n FROM dept_msgs WHERE to_u=? AND read_at IS NULL').get(u).n, b = db.prepare("SELECT COUNT(*) n FROM dept_msgs WHERE to_u='all' AND from_u<>? AND id>?").get(u, seenAll(u)).n;
    const last = db.prepare("SELECT id, from_name, text FROM dept_msgs WHERE (to_u=? OR to_u='all') AND from_u<>? ORDER BY id DESC LIMIT 1").get(u, u);
    return { n: a + b, last: last || null };
  }
  function send(me, b) {
    const to = String(b.to || ''), text = String(b.text || '').trim().slice(0, 2000), mrn = String(b.mrn || '').trim().slice(0, 20);
    if (!text) return { error: 'اكتب الرسالة' };
    if (to === 'all') { if (!(me.admin || (me.pagesArr || []).includes('*'))) return { error: 'التعميم للمدير ومدير المنظومة بس' }; }
    else if (!units().some(x => x.id === to) || to === me.username) return { error: 'القسم مش موجود' };
    if (mrn && !/^[\w-]{1,20}$/.test(mrn)) return { error: 'رقم الملف مش صحيح' };
    const r = db.prepare('INSERT INTO dept_msgs(from_u,from_name,to_u,text,mrn,at) VALUES(?,?,?,?,?,?)').run(me.username, me.name || me.username, to, text, mrn || null, Date.now());
    if (to === 'all') audit(me, 'dept-broadcast', 'dm', text.slice(0, 80));
    return { ok: true, id: r.lastInsertRowid };
  }
  function read(me, w) {
    const u = me.username;
    if (w === 'all') { const m = (db.prepare("SELECT MAX(id) m FROM dept_msgs WHERE to_u='all'").get() || {}).m || 0; db.prepare('INSERT INTO dept_seen(u,all_id) VALUES(?,?) ON CONFLICT(u) DO UPDATE SET all_id=excluded.all_id').run(u, m); }
    else db.prepare('UPDATE dept_msgs SET read_at=? WHERE to_u=? AND from_u=? AND read_at IS NULL').run(Date.now(), u, String(w || ''));
    return { ok: true };
  }
  return { allowed, list, count, send, read };
};
