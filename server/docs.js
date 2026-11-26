/* التحقق من المستندات: كل PDF يطلع من المنظومة (تقرير طبي، إجازة مرضية، فاتورة، قسيمة راتب، نتيجة تحليل…)
   يتسجّل هنا برمز، والـ QR اللي عليه يفتح صفحة تقول «مستند صحيح» أو «ملغي» أو «مش موجود».
   الصفحة /v/<الرمز> مفتوحة بدون دخول (لجهة العمل، شركة التأمين، الجامعة…) وتوري أقل معلومات ممكنة */
'use strict';
const crypto = require('crypto'), os = require('os');
module.exports = function (ctx) {
  const { db, meta, audit, HOSP, port } = ctx;
  db.exec(`CREATE TABLE IF NOT EXISTS docs(code TEXT PRIMARY KEY, at INTEGER, user TEXT, unit TEXT, uname TEXT, no TEXT, title TEXT, kind TEXT, mrn TEXT, party TEXT, valid_to TEXT, revoked INTEGER DEFAULT 0, revoked_at INTEGER, revoked_why TEXT, checks INTEGER DEFAULT 0, last_check INTEGER);
CREATE INDEX IF NOT EXISTS docs_unit ON docs(unit, at);`);
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const genCode = () => { let c; do { c = [...crypto.randomBytes(8)].map(b => A[b % A.length]).join(''); } while (db.prepare('SELECT 1 FROM docs WHERE code=?').get(c)); return c; };
  const fmtCode = c => c.slice(0, 4) + '-' + c.slice(4);
  /* رابط التحقق: لو فيه رابط عام (بعد النقل للسحابة) يستعمله، وإلا عنوان السيرفر على شبكة المستشفى */
  function base() {
    const pub = meta('public_url'); if (pub) return pub.replace(/\/+$/, '');
    const ip = Object.values(os.networkInterfaces()).flat().find(i => i && i.family === 'IPv4' && !i.internal);
    return 'http://' + (ip ? ip.address : 'localhost') + ':' + port;
  }
  const SKIP = /هاتف|جوال|موبايل|الرقم الوطني|وطني|phone|iban|حساب|عنوان/i;
  function register(u, b) {
    const code = genCode(), party = (Array.isArray(b.party) ? b.party : []).filter(x => Array.isArray(x) && x.length === 2 && !SKIP.test(String(x[0]))).slice(0, 5).map(([k, v]) => [String(k).slice(0, 40), String(v).slice(0, 120)]);
    db.prepare('INSERT INTO docs(code,at,user,unit,uname,no,title,kind,mrn,party,valid_to) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(code, Date.now(), u.username, u.unit || '', u.name || '', String(b.no || '').slice(0, 40), String(b.title || 'مستند').slice(0, 120), String(b.kind || '').slice(0, 30), String(b.mrn || '').slice(0, 20), JSON.stringify(party), String(b.validTo || '').slice(0, 10));
    return { code, fmt: fmtCode(code), url: base() + '/v/' + code };
  }
  function revoke(u, code, why) {
    const d = db.prepare('SELECT * FROM docs WHERE code=?').get(String(code).replace(/-/g, '').toUpperCase()); if (!d) return { error: 'المستند مش موجود' };
    if (!u.admin && d.unit !== u.unit) return { error: 'المستند هذا طلع من قسم ثاني' };
    db.prepare('UPDATE docs SET revoked=1, revoked_at=?, revoked_why=? WHERE code=?').run(Date.now(), String(why || '').slice(0, 200), d.code);
    audit(u, 'doc-revoke', 'docs', d.code + ' ' + d.title); return { ok: true };
  }
  function list(u, q) {
    const all = u.admin || (u.pagesArr || []).includes('*');
    const rows = all ? db.prepare('SELECT * FROM docs ORDER BY at DESC LIMIT 300').all() : db.prepare('SELECT * FROM docs WHERE unit=? ORDER BY at DESC LIMIT 300').all(u.unit || '');
    return rows.filter(r => !q || (r.code + r.no + r.title + r.party + r.mrn).includes(q)).map(r => Object.assign(r, { party: JSON.parse(r.party || '[]'), fmt: fmtCode(r.code) }));
  }
  /* اسم الشخص يطلع ناقص (الاسم الأول + أول حرف من الباقي) — يكفي للتأكد بدون ما نكشف بيانات */
  const mask = v => { const w = String(v).trim().split(/\s+/); return w.length < 2 ? v : w[0] + ' ' + w.slice(1).map(x => x.replace(/^(ال)?(.).*/, '$2') + '.').join(' '); };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const hits = new Map();
  function page(code, ip) {
    const h = hits.get(ip) || { n: 0, t: Date.now() }; if (Date.now() - h.t > 6e5) { h.n = 0; h.t = Date.now(); } h.n++; hits.set(ip, h);
    if (h.n > 40) return { code: 429, html: shell('#b45309', '!', 'محاولات كثيرة', 'جرّب بعد شوية.') };
    const c = String(code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase(), d = c.length === 8 && db.prepare('SELECT * FROM docs WHERE code=?').get(c);
    if (!d) return { code: 404, html: shell('#b42318', '✕', 'المستند مش مسجّل', 'الرمز <b dir="ltr">' + esc(fmtCode(c || '????????')) + '</b> مش موجود في سجلات ' + esc(HOSP.name) + '. ممكن المستند مزوّر أو الرمز غلط — تواصل مع المستشفى' + (HOSP.hotline ? ' على ' + esc(HOSP.hotline) : '') + '.') };
    db.prepare('UPDATE docs SET checks=checks+1, last_check=? WHERE code=?').run(Date.now(), c);
    const P = JSON.parse(d.party || '[]'), when = new Date(d.at).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' });
    const nameK = /اسم|المريض|الموظف|السيد|المستفيد/;
    const rows = [['نوع المستند', d.title], d.no ? ['رقم المستند', d.no] : null, ['تاريخ الإصدار', when], ['الجهة', d.uname || d.unit], ...P.map(([k, v]) => [k, nameK.test(k) ? mask(v) : v]), d.valid_to ? ['ساري لين', d.valid_to] : null].filter(Boolean);
    const tbl = '<table>' + rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join('') + '</table>';
    if (d.revoked) return { code: 200, html: shell('#b42318', '✕', 'المستند ملغي', 'المستند هذا تلغى بتاريخ ' + esc(new Date(d.revoked_at).toLocaleDateString('en-GB')) + (d.revoked_why ? ' — ' + esc(d.revoked_why) : '') + '. ما يعتمدش عليه.', tbl) };
    const expired = d.valid_to && d.valid_to < new Date().toISOString().slice(0, 10);
    return { code: 200, html: shell(expired ? '#b45309' : '#0e7c4a', expired ? '!' : '✓', expired ? 'مستند صحيح — بس انتهت مدته' : 'مستند صحيح', 'صادر فعلاً من ' + esc(HOSP.name) + ' ومطابق للسجل. قارن البيانات تحت مع الورقة اللي قدامك.', tbl) };
  }
  function shell(color, icon, title, msg, extra) {
    return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} — ${esc(HOSP.name)}</title>
<style>body{margin:0;font-family:'IBM Plex Sans Arabic',Tahoma,Arial,sans-serif;background:#eef3f9;color:#0a1f44}.w{max-width:520px;margin:0 auto;padding:22px 16px}.hd{display:flex;align-items:center;gap:10px;font-weight:700;font-size:15px;margin-bottom:18px}.hd span{width:36px;height:36px;border-radius:10px;background:#14306e;color:#fff;display:grid;place-items:center;font-family:Georgia,serif;font-size:20px}
.c{background:#fff;border-radius:20px;padding:24px 20px;box-shadow:0 10px 30px rgba(10,31,68,.08)}.ic{width:64px;height:64px;border-radius:50%;display:grid;place-items:center;color:#fff;font-size:34px;font-weight:700;margin:0 auto 12px;background:${color}}h1{text-align:center;font-size:21px;margin:0 0 8px;color:${color}}p{text-align:center;font-size:14.5px;line-height:1.9;color:#33476b;margin:0 0 16px}
table{width:100%;border-collapse:collapse;font-size:14px}td{padding:10px 6px;border-top:1px solid #eef2f7;vertical-align:top}td:first-child{color:#6b7d99;width:40%}.f{text-align:center;font-size:12px;color:#8a9bb5;margin-top:16px;line-height:1.8}</style></head>
<body><div class="w"><div class="hd"><span>B</span>${esc(HOSP.name)} — التحقق من المستندات</div><div class="c"><div class="ic">${icon}</div><h1>${esc(title)}</h1><p>${msg}</p>${extra || ''}</div><div class="f">الصفحة هذي تأكد إن المستند صادر من المستشفى. البيانات الشخصية تظهر مختصرة لحماية الخصوصية.<br>${esc(HOSP.site || '')}</div></div></body></html>`;
  }
  return { register, revoke, list, page, base, fmtCode };
};
