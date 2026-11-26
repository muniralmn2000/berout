/* الربط الحقيقي: واتساب (واجهة ميتا الرسمية) + أجهزة البصمة ZKTeco (بروتوكول ADMS/Push) + استيراد ملفات الحضور
   كل الإعدادات تتحفظ في قاعدة البيانات وتتعدل من شاشة "الربط والتكاملات" (لمدير المنظومة) */
'use strict';
const crypto = require('crypto'), fs = require('fs'), path = require('path');

module.exports = function (ctx) {
  const { db, put, setKv, getKv, audit, log, WEB } = ctx;
  db.exec(`CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
  CREATE TABLE IF NOT EXISTS att_raw(id INTEGER PRIMARY KEY, sn TEXT, pin TEXT, at INTEGER, status TEXT, src TEXT, done INTEGER DEFAULT 0, note TEXT, UNIQUE(sn, pin, at));
  CREATE TABLE IF NOT EXISTS wa_log(id INTEGER PRIMARY KEY, at INTEGER, msg TEXT, phone TEXT, ok INTEGER, info TEXT);`);
  const getS = (k, def) => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? JSON.parse(r.v) : def; };
  const setS = (k, v) => db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v));

  // بيانات الموظفين (لربط رقم البصمة بالموظف)
  const HD = ctx.HD || (() => { const w = { HD: null }; try { new Function('window', fs.readFileSync(path.join(WEB, 'js', 'data.js'), 'utf8'))(w); } catch (e) { console.error('data.js', e.message); } return w.HD || { STAFF: [], staff: () => null }; })();

  /* ====================== واتساب ====================== */
  const WA_DEF = { mode: 'test', phoneId: '', token: '', appSecret: '', verify: crypto.randomBytes(12).toString('hex'), template: '', lang: 'ar', apiVer: 'v21.0' };
  const waCfg = () => Object.assign({}, WA_DEF, getS('wa', {}));
  if (!getS('wa')) setS('wa', WA_DEF);
  // أرقام ليبيا: 091xxxxxxx ← 21891xxxxxxx
  const normPhone = p => { let s = String(p || '').replace(/[^\d+]/g, ''); if (s.startsWith('+')) s = s.slice(1); if (s.startsWith('00')) s = s.slice(2); if (/^0?9\d{8}$/.test(s)) s = '218' + s.replace(/^0/, ''); return /^\d{9,15}$/.test(s) ? s : ''; };
  const lastIn = phone => +(getS('wa_in:' + phone, 0));
  const waLog = (msg, phone, ok, info) => db.prepare('INSERT INTO wa_log(at,msg,phone,ok,info) VALUES(?,?,?,?,?)').run(Date.now(), msg || '', phone || '', ok ? 1 : 0, String(info || '').slice(0, 400));
  const clean = t => String(t || '').replace(/[\n\t]+/g, ' — ').replace(/ {4,}/g, '   ').slice(0, 1000);

  async function waSend(m) { // m = عنصر من قائمة wa
    const c = waCfg(), phone = normPhone(m.to);
    const upd = patch => put('wa', Object.assign({}, m, patch));
    if (!phone) { upd({ st: 'nophone' }); return waLog(m.id, m.to, 0, 'ما فيش رقم صالح'); }
    if (c.mode === 'off') return;
    if (c.mode === 'test') { upd({ st: 'test', phone }); return waLog(m.id, phone, 1, 'وضع التجربة — ما انبعتتش فعلياً'); }
    if (!c.phoneId || !c.token) { upd({ st: 'failed', err: 'إعدادات الواتساب ناقصة' }); return waLog(m.id, phone, 0, 'إعدادات ناقصة'); }
    // داخل 24 ساعة من آخر رسالة من الشخص: نص عادي. غير هكي: قالب معتمد من ميتا
    const free = Date.now() - lastIn(phone) < 23.5 * 36e5 || !c.template;
    const body = free ? { messaging_product: 'whatsapp', to: phone, type: 'text', text: { body: String(m.text || '').slice(0, 4000) } }
      : { messaging_product: 'whatsapp', to: phone, type: 'template', template: { name: c.template, language: { code: c.lang || 'ar' }, components: [{ type: 'body', parameters: [{ type: 'text', text: clean(m.text) }] }] } };
    try {
      const r = await fetch(`https://graph.facebook.com/${c.apiVer}/${c.phoneId}/messages`, { method: 'POST', headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { const e = (j.error && (j.error.error_user_msg || j.error.message)) || ('HTTP ' + r.status); upd({ st: 'failed', err: e, phone }); return waLog(m.id, phone, 0, e); }
      upd({ st: 'sent', wamid: j.messages && j.messages[0] && j.messages[0].id, phone, via: free ? 'text' : 'template' }); waLog(m.id, phone, 1, free ? 'نص' : 'قالب ' + c.template);
    } catch (e) { upd({ st: 'failed', err: 'ما فيش اتصال بالإنترنت', phone }); waLog(m.id, phone, 0, e.message); }
  }
  // يتنادى بعد كل تعديل من الواجهة: أي رسالة جديدة طالعة تنبعت
  function onOps(ops, before) {
    for (const o of ops) if (o.c === 'wa' && o.op === 'put' && !before.has(String(o.id)) && o.v && !o.v.inbound && !o.v.st) waSend(o.v);
  }
  // Webhook من ميتا: رسائل واردة + حالة الرسائل (وصلت/انقرت)
  function waVerify(q) { const c = waCfg(); return q.get('hub.mode') === 'subscribe' && q.get('hub.verify_token') === c.verify ? q.get('hub.challenge') : null; }
  function waHook(raw, sig) {
    const c = waCfg();
    if (c.appSecret) { const h = 'sha256=' + crypto.createHmac('sha256', c.appSecret).update(raw).digest('hex'); if (!sig || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(String(sig).padEnd(h.length).slice(0, h.length)))) return false; }
    let j; try { j = JSON.parse(raw); } catch (e) { return false; }
    for (const en of j.entry || []) for (const ch of en.changes || []) {
      const v = ch.value || {}, names = Object.fromEntries((v.contacts || []).map(x => [x.wa_id, x.profile && x.profile.name]));
      for (const m of v.messages || []) {
        setS('wa_in:' + m.from, Date.now());
        const text = m.text ? m.text.body : m.button ? m.button.text : m.interactive ? JSON.stringify(m.interactive).slice(0, 200) : '[' + m.type + ']';
        put('wa', { id: 'WI' + crypto.randomBytes(5).toString('hex'), at: (+m.timestamp || Date.now() / 1000) * 1000, inbound: true, to: '0' + String(m.from).replace(/^218/, ''), phone: m.from, name: names[m.from] || m.from, text, kind: 'inbound', group: '0' + String(m.from).replace(/^218/, ''), st: 'read' });
        log('message-circle', `رسالة واتساب واردة من ${names[m.from] || m.from}: ${text.slice(0, 60)}`, 'wa');
      }
      for (const s of v.statuses || []) {
        const row = db.prepare("SELECT v FROM items WHERE coll='wa' AND v LIKE ?").get('%"wamid":"' + s.id + '"%');
        if (row) { const m = JSON.parse(row.v), rank = { sent: 1, delivered: 2, read: 3, failed: 4 }; if ((rank[s.status] || 0) > (rank[m.st] || 0) || s.status === 'failed') put('wa', Object.assign(m, { st: s.status, err: s.errors && s.errors[0] && (s.errors[0].title || s.errors[0].message) })); }
      }
    }
    return true;
  }

  /* ====================== البصمة ====================== */
  const ATT_DEF = { shiftStart: 8, grace: 10, pinRule: 'E###', map: {}, tz: 2 };
  const attCfg = () => Object.assign({}, ATT_DEF, getS('att', {}));
  const devices = () => getS('att_devices', {});
  const pinToStaff = pin => { const c = attCfg(), p = String(pin).trim(); if (c.map[p]) return c.map[p]; if (HD.staff && HD.staff(p)) return p; const n = parseInt(p, 10); if (!isNaN(n)) { const id = 'E' + String(n).padStart(3, '0'); if (!HD.staff || HD.staff(id)) return id; } return null; };
  const dayKey = t => { const x = new Date(t); return `${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}`; };
  /* كل بصمة اتطبقت تتربط برقم الموظف (att_raw.staff_id) — presence.js يبني منها السجل الحقيقي لكل يوم (attReal):
     أول دخول وآخر خروج، والتأخير على وردية الموظف — نفس حساب الحضور بالموقع */
  try { db.exec('ALTER TABLE att_raw ADD COLUMN staff_id TEXT'); } catch (e) {}
  db.exec('CREATE INDEX IF NOT EXISTS att_raw_staff ON att_raw(staff_id, at)');
  { // بصمات قديمة اتطبقت قبل هذا التعديل: نربطوها باش تاريخها يدخل في السجل
    const link = db.prepare('UPDATE att_raw SET staff_id=? WHERE id=?');
    for (const r of db.prepare("SELECT id, pin FROM att_raw WHERE done=1 AND staff_id IS NULL AND (note IS NULL OR note='')").all()) { const id = pinToStaff(r.pin); if (id) link.run(id, r.id); }
  }
  const pres = () => { try { return ctx.PRES || require('./presence.js').current || null; } catch (e) { return null; } };
  // لوحة اليوم (att): نفس منطق AB.punch في الواجهة، بس بوقت البصمة الحقيقي من الجهاز — بصمات الأيام اللي فاتت تمشي للسجل الحقيقي بس
  function applyPunches(rows) { // rows: [{rid, pin, at, sn, src}]
    if (!rows.length) return { ok: 0, unknown: [], ids: [] };
    const c = attCfg(), att = getKv('att') || {}, unknown = new Set(), ids = new Set(), today = dayKey(Date.now()), link = db.prepare('UPDATE att_raw SET staff_id=? WHERE id=?'); let ok = 0, attCh = false;
    rows.sort((a, b) => a.at - b.at);
    for (const r of rows) {
      const id = pinToStaff(r.pin); if (!id) { unknown.add(r.pin); continue; }
      if (r.rid) link.run(id, r.rid);
      ids.add(id); ok++;
      const S = HD.staff ? HD.staff(id) : null, k = dayKey(r.at);
      if (k !== today) continue;
      let a = att[id]; if (!a || a.day !== k || a.status === 'absent' || (a.status === 'leave' && a.auto)) a = att[id] = { day: k }; // البصمة الحقيقية أولى من إجازة اتحطت وحدها
      if (a.status === 'leave') continue;
      attCh = true;
      if (!a.in) { const st = new Date(r.at); st.setHours(c.shiftStart, c.grace, 0, 0); a.in = r.at; a.late = Math.max(0, Math.round((r.at - st) / 60000)); a.status = a.late ? 'late' : 'in'; a.via = 'بصمة ' + (r.src || ''); log('scan-line', `بصمة دخول: ${S ? S.name : id}${a.late ? ' — متأخر ' + a.late + ' د' : ''}`, 'hr'); }
      else if (r.at - a.in > 30 * 60000 && (!a.out || r.at > a.out)) { // بصمة مكررة خلال نص ساعة ما تتحسبش خروج
        const first = !a.out; a.out = r.at; a.status = 'out'; if (first) log('log-out', `بصمة خروج: ${S ? S.name : id}`, 'hr');
      }
    }
    if (attCh) setKv('att', att);
    return { ok, unknown: [...unknown], ids: [...ids] };
  }
  function processPending() {
    const devs = devices(), rows = db.prepare('SELECT * FROM att_raw WHERE done=0 ORDER BY at').all().filter(r => r.src === 'file' || (devs[r.sn] && devs[r.sn].approved));
    if (!rows.length) return { ok: 0, unknown: [] };
    const res = applyPunches(rows.map(r => ({ rid: r.id, pin: r.pin, at: r.at, sn: r.sn, src: r.src === 'file' ? 'ملف' : (devs[r.sn] || {}).name || r.sn })));
    const mark = db.prepare('UPDATE att_raw SET done=1, note=? WHERE id=?');
    rows.forEach(r => mark.run(res.unknown.includes(r.pin) ? 'رقم بصمة مش مربوط بموظف' : '', r.id));
    // السجل الحقيقي للشهر (attReal) للموظفين اللي وصلت بصماتهم ← شاشة الرواتب والحضور
    const P = res.ids.length ? pres() : null;
    if (P) { try { P.refresh(res.ids); P.publishDuty(); } catch (e) { console.error('att refresh', e.message); } }
    return res;
  }
  // وقت الجهاز ("2026-11-23 08:04:11") بتوقيت ليبيا
  const devTime = s => { const m = String(s).match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):?(\d{2})?/); if (!m) return NaN; return Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - attCfg().tz * 36e5; };
  const insRaw = db.prepare('INSERT OR IGNORE INTO att_raw(sn,pin,at,status,src) VALUES(?,?,?,?,?)');
  // بروتوكول ZKTeco ADMS (الجهاز يبعت للسيرفر مباشرة)
  function iclock(p, q, body, method) {
    const sn = String(q.get('SN') || '').slice(0, 40); if (!sn) return 'ERROR';
    const devs = devices(); const d = devs[sn] || (devs[sn] = { name: 'جهاز ' + sn, approved: false, first: Date.now() }); d.last = Date.now(); d.ip = ctx.lastIp || ''; setS('att_devices', devs);
    if (p === '/iclock/cdata' && method === 'GET') return `GET OPTION FROM: ${sn}\nATTLOGStamp=None\nOPERLOGStamp=9999\nATTPHOTOStamp=None\nErrorDelay=30\nDelay=10\nTransTimes=00:00;14:05\nTransInterval=1\nTransFlag=TransData AttLog\nTimeZone=${attCfg().tz}\nRealtime=1\nEncrypt=None\n`;
    if (p === '/iclock/cdata' && method === 'POST') {
      if ((q.get('table') || '').toUpperCase() !== 'ATTLOG') return 'OK';
      let n = 0; for (const line of String(body).split(/\r?\n/)) { const f = line.split('\t'); if (f.length < 2 || !f[0].trim()) continue; const at = devTime(f[1]); if (isNaN(at)) continue; insRaw.run(sn, f[0].trim(), at, f[2] || '', 'zk'); n++; }
      d.count = (d.count || 0) + n; setS('att_devices', devs);
      if (d.approved) processPending();
      return 'OK: ' + n;
    }
    return 'OK'; // getrequest / devicecmd
  }
  // استيراد ملف (CSV من أي جهاز بصمة أو من Excel)
  function importRows(rows, me) {
    let n = 0, bad = 0;
    for (const r of rows) { const pin = String(r[0] || '').trim(), at = typeof r[1] === 'number' ? r[1] : devTime(String(r[1] || '').replace(/\//g, '-')); if (!pin || isNaN(at)) { bad++; continue; } insRaw.run('file', pin, at, '', 'file'); n++; }
    const res = processPending(); audit(me, 'att-import', 'att', n + ' بصمة');
    return { rows: n, bad, applied: res.ok, unknown: res.unknown };
  }

  /* ====================== واجهة الإعدادات (لمدير المنظومة) ====================== */
  const mask = s => s ? s.slice(0, 4) + '••••••' + s.slice(-4) : '';
  function info() {
    const c = waCfg(), since = Date.now() - 864e5;
    const ips = Object.values(require('os').networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
    return {
      ips, port: +process.env.PORT || 8767,
      wa: { mode: c.mode, phoneId: c.phoneId, token: mask(c.token), hasToken: !!c.token, appSecret: c.appSecret ? '••••' : '', verify: c.verify, template: c.template, lang: c.lang,
        stats: db.prepare('SELECT SUM(ok) ok, COUNT(*)-SUM(ok) bad FROM wa_log WHERE at>?').get(since), log: db.prepare('SELECT * FROM wa_log ORDER BY id DESC LIMIT 30').all() },
      att: { cfg: attCfg(), devices: devices(), pending: db.prepare('SELECT COUNT(*) n FROM att_raw WHERE done=0').get().n,
        raw: db.prepare('SELECT * FROM att_raw ORDER BY id DESC LIMIT 40').all(), staff: (HD.STAFF || []).map(s => [s.id, s.name, s.dept]) },
    };
  }
  function save(b, me) {
    if (b.wa) {
      const c = waCfg(), w = b.wa;
      ['mode', 'phoneId', 'template', 'lang'].forEach(k => { if (typeof w[k] === 'string') c[k] = w[k].trim(); });
      if (typeof w.token === 'string' && !w.token.includes('•')) c.token = w.token.trim(); // فاضي = مسح
      if (typeof w.appSecret === 'string' && !w.appSecret.includes('•')) c.appSecret = w.appSecret.trim();
      if (w.newVerify) c.verify = crypto.randomBytes(12).toString('hex');
      if (!['off', 'test', 'live'].includes(c.mode)) c.mode = 'test';
      setS('wa', c); audit(me, 'integration', 'wa', 'الوضع: ' + c.mode);
    }
    if (b.att) {
      const c = attCfg(), a = b.att;
      if (a.shiftStart != null) c.shiftStart = Math.min(23, Math.max(0, +a.shiftStart || 8));
      if (a.grace != null) c.grace = Math.min(120, Math.max(0, +a.grace || 0));
      if (a.map && typeof a.map === 'object') c.map = Object.fromEntries(Object.entries(a.map).filter(([k, v]) => k && v).slice(0, 2000));
      setS('att', c); audit(me, 'integration', 'att', 'إعدادات البصمة');
    }
    if (b.device) { const devs = devices(), d = devs[b.device.sn]; if (d) { if (typeof b.device.name === 'string') d.name = b.device.name.slice(0, 60); if (typeof b.device.approved === 'boolean') d.approved = b.device.approved; if (b.device.remove) delete devs[b.device.sn]; setS('att_devices', devs); audit(me, 'integration', 'att', 'جهاز ' + b.device.sn); if (d && d.approved) processPending(); } }
  }
  async function testSend(phone, text, me) {
    const m = { id: 'WT' + crypto.randomBytes(4).toString('hex'), at: Date.now(), to: phone, name: 'رسالة تجربة', text: text || 'رسالة تجربة من منظومة مستشفى بيروت ✅', kind: 'info', group: phone };
    put('wa', m); await waSend(m); audit(me, 'wa-test', 'wa', phone);
    return db.prepare('SELECT * FROM wa_log ORDER BY id DESC LIMIT 1').get();
  }

  return { onOps, waVerify, waHook, iclock, importRows, info, save, testSend, processPending, normPhone };
};
