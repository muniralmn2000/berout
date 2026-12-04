/* الأرشفة الرقمية: الملفات الورقية القديمة (تقارير، أشعة، موافقات…) تتمسح وتترفع لملف المريض
   الملف يتحفظ في data/scans على السيرفر، والسجل في قاعدة البيانات (مين رفعه ومتى) */
'use strict';
const fs = require('fs'), path = require('path');
module.exports = function (ctx) {
  const { db, DATA, audit } = ctx;
  const DIR = path.join(DATA, 'scans'); fs.mkdirSync(DIR, { recursive: true });
  db.exec('CREATE TABLE IF NOT EXISTS scans(id INTEGER PRIMARY KEY, mrn TEXT, title TEXT, kind TEXT, mime TEXT, ext TEXT, size INTEGER, at INTEGER, user TEXT, unit TEXT, uname TEXT); CREATE INDEX IF NOT EXISTS scans_mrn ON scans(mrn, at);');
  const OK = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const MAX = 15 * 1048576;
  const readBuf = req => new Promise((ok, no) => { const ch = []; let n = 0; req.on('data', c => { n += c.length; if (n > MAX) { no(new Error('large')); req.destroy(); } else ch.push(c); }); req.on('end', () => ok(Buffer.concat(ch))); req.on('error', no); });
  async function upload(req, u, q) {
    const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase(), ext = OK[mime];
    if (!ext) return { error: 'الملف لازم يكون PDF أو صورة (JPG / PNG)' };
    const mrn = String(q.get('mrn') || '').trim().slice(0, 20), title = String(q.get('title') || 'مستند ممسوح').trim().slice(0, 120), kind = String(q.get('kind') || 'other').slice(0, 20);
    if (!mrn) return { error: 'اختار المريض' };
    let buf; try { buf = await readBuf(req); } catch (e) { return { error: 'الملف أكبر من 15 ميغا — امسحه بدقة أقل' }; }
    if (!buf.length) return { error: 'الملف فاضي' };
    // نتأكدوا إن المحتوى فعلاً PDF/صورة (مش ملف ثاني باسم مزيف)
    const sig = buf.slice(0, 4).toString('hex'), good = ext === 'pdf' ? buf.slice(0, 4).toString() === '%PDF' : ext === 'jpg' ? sig.startsWith('ffd8') : ext === 'png' ? sig === '89504e47' : buf.slice(8, 12).toString() === 'WEBP';
    if (!good) return { error: 'محتوى الملف مش مطابق لنوعه' };
    const r = db.prepare('INSERT INTO scans(mrn,title,kind,mime,ext,size,at,user,unit,uname) VALUES(?,?,?,?,?,?,?,?,?,?)').run(mrn, title, kind, mime, ext, buf.length, Date.now(), u.username, u.unit || '', u.name || '');
    fs.writeFileSync(path.join(DIR, r.lastInsertRowid + '.' + ext), buf);
    audit(u, 'scan-upload', 'scans', mrn + ' ' + title);
    return { ok: true, id: Number(r.lastInsertRowid) };
  }
  try { db.exec('ALTER TABLE scans ADD COLUMN exp TEXT'); } catch (e) {} // تاريخ انتهاء (عقود ومستندات الموظفين)
  const list = mrn => mrn ? db.prepare('SELECT * FROM scans WHERE mrn=? ORDER BY at DESC').all(String(mrn)) : db.prepare("SELECT * FROM scans WHERE mrn NOT LIKE 'HR-%' AND mrn NOT LIKE 'CT-%' ORDER BY at DESC LIMIT 100").all(); // مستندات الموظفين ما تطلعش للأرشيف الطبي
  const setExp = (id, exp) => db.prepare('UPDATE scans SET exp=? WHERE id=?').run(/^\d{4}-\d{2}-\d{2}$/.test(exp || '') ? exp : null, +id);
  const del = id => { const s = db.prepare('SELECT * FROM scans WHERE id=?').get(+id); if (!s) return; db.prepare('DELETE FROM scans WHERE id=?').run(s.id); try { fs.unlinkSync(path.join(DIR, s.id + '.' + s.ext)); } catch (e) {} };
  const expiring = days => db.prepare("SELECT * FROM scans WHERE mrn LIKE 'HR-%' AND exp IS NOT NULL AND exp <= ? ORDER BY exp").all(new Date(Date.now() + days * 864e5).toISOString().slice(0, 10));
  const stats = () => db.prepare("SELECT COUNT(*) n, COUNT(DISTINCT mrn) p, COALESCE(SUM(size),0) bytes FROM scans WHERE mrn NOT LIKE 'HR-%' AND mrn NOT LIKE 'CT-%'").get();
  const consent = () => db.prepare("SELECT DISTINCT mrn FROM scans WHERE kind='consent'").all().map(x => x.mrn);
  function file(id) { const s = db.prepare('SELECT * FROM scans WHERE id=?').get(+id); if (!s) return null; const f = path.join(DIR, s.id + '.' + s.ext); return fs.existsSync(f) ? { s, f } : null; }
  return { consent, setExp, del, expiring, upload, list, stats, file };
};
