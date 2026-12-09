/* المراقبة الذكية بالكاميرات — جهة المنظومة
   خدمة ai-monitor (بايثون) تتصل هنا برمز سري: تاخذ الإعدادات، وتبعت أرقام وأحداث وصورة مصغرة للتنبيه بس.
   ما يتحفظ أي فيديو. الصور المصغرة تتمسح بعد 7 أيام (تتعدل). */
'use strict';
const crypto = require('crypto'), fs = require('fs'), path = require('path');

module.exports = function (ctx) {
  const { db, DATA, log, audit } = ctx;
  const DIR = path.join(DATA, 'monitor'), TH = path.join(DIR, 'thumbs');
  fs.mkdirSync(TH, { recursive: true });
  db.exec(`CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
  CREATE TABLE IF NOT EXISTS mon_counts(day TEXT, hour INTEGER, cam TEXT, line TEXT, inn INTEGER DEFAULT 0, outn INTEGER DEFAULT 0, PRIMARY KEY(day, hour, cam, line));
  CREATE TABLE IF NOT EXISTS mon_zones(day TEXT, hour INTEGER, cam TEXT, zone TEXT, maxWait INTEGER DEFAULT 0, sumCount REAL DEFAULT 0, n INTEGER DEFAULT 0, emptyMax INTEGER DEFAULT 0, PRIMARY KEY(day, hour, cam, zone));
  CREATE TABLE IF NOT EXISTS mon_events(id INTEGER PRIMARY KEY, at INTEGER, cam TEXT, zone TEXT, type TEXT, level TEXT, msg TEXT, thumb TEXT, ack_by TEXT, ack_at INTEGER);
  CREATE INDEX IF NOT EXISTS mon_ev_at ON mon_events(at);`);
  const getS = (k, def) => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? JSON.parse(r.v) : def; };
  const setS = (k, v) => db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v));

  /* ===== الإعدادات (كلها من شاشة الكاميرات) ===== */
  const DEF = { token: crypto.randomBytes(24).toString('hex'), cameras: [], fps: 1, reportSec: 10, snapshotSec: 300, restartHour: 4, demoFile: 'samples/vtest.avi', keepThumbDays: 7,
    thresholds: { waitMin: 15, deskMin: 10, downMin: 5, forbidCooldownSec: 120 }, telegram: { enabled: false, token: '', chatId: '' } };
  const cfg = () => { const c = Object.assign({}, DEF, getS('monitor', {})); c.thresholds = Object.assign({}, DEF.thresholds, c.thresholds || {}); c.telegram = Object.assign({}, DEF.telegram, c.telegram || {}); return c; };
  if (!getS('monitor')) setS('monitor', DEF);
  const camName = id => (cfg().cameras.find(c => c.id === id) || {}).name || id;
  const zoneName = (cid, zid) => { const c = cfg().cameras.find(x => x.id === cid); const z = c && (c.zones || []).find(x => x.id === zid); return z ? z.name : zid; };

  /* ===== الحالة الحية لكل كاميرا (في الذاكرة) ===== */
  const MANUAL = ['webcam', 'phone']; // كاميرات تتشغّل يدوي: ما فيش تنبيه «متوقفة» لما تكون مسكّرة
  const LIVE = {}; // cam -> { at, ok, err, fps, people, zones, lastFrame }
  const snapMeta = () => getS('monitor_snaps', {});
  const dayKey = t => { const x = new Date(t); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };

  /* ===== تيليجرام (للمدير) ===== */
  async function telegram(text, jpegB64) {
    const t = cfg().telegram; if (!t.enabled || !t.token || !t.chatId) return { ok: false, skipped: true };
    try {
      const base = `https://api.telegram.org/bot${t.token}`;
      let r;
      if (jpegB64) { const fd = new FormData(); fd.append('chat_id', t.chatId); fd.append('caption', text.slice(0, 1000)); fd.append('photo', new Blob([Buffer.from(jpegB64, 'base64')], { type: 'image/jpeg' }), 'alert.jpg'); r = await fetch(base + '/sendPhoto', { method: 'POST', body: fd }); }
      else r = await fetch(base + '/sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: t.chatId, text }) });
      const j = await r.json().catch(() => ({})); return { ok: !!j.ok, error: j.description };
    } catch (e) { return { ok: false, error: 'ما فيش اتصال بالإنترنت' }; }
  }

  /* ===== تسجيل تنبيه ===== */
  function alert(cam, a) {
    let thumb = null;
    const m = String(a.thumb || '').match(/^data:image\/jpeg;base64,(.+)$/);
    const r = db.prepare('INSERT INTO mon_events(at,cam,zone,type,level,msg) VALUES(?,?,?,?,?,?)').run(Date.now(), cam, a.zone || '', a.type, a.level || 'warn', String(a.msg || '').slice(0, 300));
    if (m) { const buf = Buffer.from(m[1], 'base64'); if (buf.length < 300000 && buf[0] === 0xFF && buf[1] === 0xD8) { const d = dayKey(Date.now()); fs.mkdirSync(path.join(TH, d), { recursive: true }); thumb = path.join(d, r.lastInsertRowid + '.jpg'); fs.writeFileSync(path.join(TH, thumb), buf); db.prepare('UPDATE mon_events SET thumb=? WHERE id=?').run(thumb, r.lastInsertRowid); } }
    const text = `${a.level === 'danger' ? '🚨' : a.type === 'down' ? '📵' : a.type === 'up' ? '✅' : '⚠️'} ${a.msg}\n📷 ${camName(cam)} — ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
    if (a.type !== 'up') log(a.level === 'danger' ? 'siren' : 'cctv', a.msg + ' — ' + camName(cam), 'security');
    telegram(text, m ? m[1] : null);
    return r.lastInsertRowid;
  }

  /* ===== استقبال من الخدمة ===== */
  function serviceAuth(req) { const t = String(req.headers['x-monitor-token'] || ''), c = cfg().token; return t.length === c.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(c)); }
  function serviceConfig() { const c = cfg(); return { cameras: c.cameras, fps: c.fps, reportSec: c.reportSec, snapshotSec: c.snapshotSec, restartHour: c.restartHour, demoFile: c.demoFile, thresholds: c.thresholds }; }
  const upCount = db.prepare('INSERT INTO mon_counts(day,hour,cam,line,inn,outn) VALUES(?,?,?,?,?,?) ON CONFLICT(day,hour,cam,line) DO UPDATE SET inn=inn+excluded.inn, outn=outn+excluded.outn');
  const upZone = db.prepare('INSERT INTO mon_zones(day,hour,cam,zone,maxWait,sumCount,n,emptyMax) VALUES(?,?,?,?,?,?,1,?) ON CONFLICT(day,hour,cam,zone) DO UPDATE SET maxWait=MAX(maxWait,excluded.maxWait), sumCount=sumCount+excluded.sumCount, n=n+1, emptyMax=MAX(emptyMax,excluded.emptyMax)');
  function ingest(b) {
    const cam = String(b.cam || ''); if (!cfg().cameras.some(c => c.id === cam)) return { error: 'كاميرا مش معروفة' };
    const now = Date.now(), d = dayKey(now), h = new Date(now).getHours();
    const prev = LIVE[cam] || { since: now };
    LIVE[cam] = { since: prev.since, at: now, ok: !!b.ok, err: b.err || '', fps: b.fps, people: b.people || 0, zones: b.zones || {}, lastOkAt: b.ok ? now : prev.lastOkAt, downAlerted: b.ok ? false : prev.downAlerted };
    if (prev.downAlerted && b.ok) alert(cam, { type: 'up', level: 'info', msg: `الكاميرا ${camName(cam)} رجعت تشتغل` });
    for (const [line, v] of Object.entries(b.lines || {})) if ((v.in || 0) + (v.out || 0) > 0) upCount.run(d, h, cam, line, v.in | 0, v.out | 0);
    for (const [zone, z] of Object.entries(b.zones || {})) upZone.run(d, h, cam, zone, z.maxWait | 0, +z.count || 0, z.emptyFor | 0);
    (b.alerts || []).slice(0, 20).forEach(a => alert(cam, a));
    const c = cfg().cameras.find(x => x.id === cam);
    return { ok: true, snapReq: c && c.snapReq && (!snapMeta()[cam] || snapMeta()[cam].at < c.snapReq) ? 1 : 0 };
  }
  function snapshot(b) {
    const cam = String(b.cam || ''), m = String(b.jpeg || '').match(/^data:image\/jpeg;base64,(.+)$/); if (!m || !cfg().cameras.some(c => c.id === cam)) return { error: 'صورة غير صالحة' };
    const buf = Buffer.from(m[1], 'base64'); if (buf.length > 3e6) return { error: 'كبيرة' };
    fs.writeFileSync(path.join(DIR, 'snap-' + cam.replace(/[^\w-]/g, '') + '.jpg'), buf);
    const s = snapMeta(); s[cam] = { at: Date.now(), w: b.w, h: b.h }; setS('monitor_snaps', s); return { ok: true };
  }

  /* ===== كاميرا التلفون (صفحة phonecam): آخر صورة في الذاكرة بس، ما تتحفظش ===== */
  const PH = { seq: 0, raw: '', at: 0, view: '', vat: 0, people: 0, inZone: false };
  const JPG = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
  function phoneFrame(b) {
    const s = String(b.jpeg || ''); if (s.length > 4e5 || !JPG.test(s)) return { error: 'صورة غير صالحة' };
    const seq = +b.seq || 0; if (seq && seq < PH.seq && Date.now() - PH.at < 3000) return { ok: true }; // صورة قديمة وصلت متأخرة
    PH.seq = seq; PH.raw = s; PH.at = Date.now();
    const c = cfg();
    if (!c.cameras.some(x => x.url === 'phone')) { // أول مرة: تنضاف كاميرا التلفون بخط ومنطقة ممنوعة (تتعدل من شاشة الكاميرات)
      c.cameras.push({ id: 'phone', name: 'كاميرا التلفون', url: 'phone', place: 'other', enabled: true, fps: 2, snapReq: 0,
        lines: [{ id: 'Lp', name: 'خط', a: [0.42, 0], b: [0.42, 1.2], flip: false }],
        zones: [{ id: 'Zp', name: 'منطقة ممنوعة (يمين الصورة)', type: 'forbidden', poly: [[0.68, 0], [1, 0], [1, 1.2], [0.68, 1.2]], limitMin: null }] });
      setS('monitor', c);
    }
    return { ok: true };
  }
  const phoneRaw = () => Date.now() - PH.at < 6000 ? { jpeg: PH.raw, at: PH.at } : { jpeg: '', at: PH.at };
  function phoneAnnotated(b) { const s = String(b.jpeg || ''); if (s.length > 6e5 || !JPG.test(s)) return { error: 'صورة غير صالحة' }; PH.view = s; PH.vat = Date.now(); PH.people = b.people | 0; PH.inZone = !!b.inZone;
    const nums = (a, n) => (Array.isArray(a) ? a : []).slice(0, 30).map(x => (Array.isArray(x) ? x : []).slice(0, n).map(Number));
    PH.boxes = nums(b.boxes, 6); PH.lines = nums(b.lines, 4); PH.polys = (Array.isArray(b.polys) ? b.polys : []).slice(0, 10).map(p => nums(p, 2)); return { ok: true }; }
  const phoneView = lite => { const now = Date.now(), fresh = now - PH.vat < 6000; const day = dayKey(now), n = db.prepare("SELECT COALESCE(SUM(inn),0) i, COALESCE(SUM(outn),0) o FROM mon_counts WHERE day=? AND cam='phone'").get(day), al = db.prepare("SELECT COUNT(*) n FROM mon_events WHERE cam='phone' AND at>=?").get(new Date(now).setHours(0, 0, 0, 0)).n;
    return { jpeg: now - PH.at < 6000 && !lite ? PH.raw : '', inn: n.i, out: n.o, alerts: al, age: now - PH.vat, rawAge: now - PH.at, people: PH.people, inZone: PH.inZone, boxes: PH.boxes || [], lines: PH.lines || [], polys: PH.polys || [] }; };
  /* خدمة ترحيل الفيديو (TURN من Cloudflare): لما التلفون والشاشة ما يقدروش يتصلوا ببعض مباشرة.
     المفتاح في ملف داخل مجلد البيانات، وما يطلعش من السيرفر — المتصفح ياخذ بيانات دخول مؤقتة (24 ساعة) بس. */
  const TURN_FILE = path.join(DATA, 'مفتاح-الترحيل.txt'), STUN = [{ urls: 'stun:stun.cloudflare.com:3478' }];
  if (!fs.existsSync(TURN_FILE)) fs.writeFileSync(TURN_FILE, ['# مفتاح خدمة الترحيل من Cloudflare (باش فيديو كاميرا التلفون يمشي سلس من أي شبكة)',
    '# من لوحة Cloudflare: Realtime ثم TURN Server ثم أنشئ مفتاح. انسخ القيمتين بعد علامة = واحفظ الملف.',
    '# ما تبعتش القيمتين لأي حد.', 'KEY_ID=', 'API_TOKEN=', ''].join('\r\n'));
  let turnCache = { key: '', at: 0, res: null };
  async function ice() {
    let txt = ''; try { txt = fs.readFileSync(TURN_FILE, 'utf8'); } catch (e) {}
    const val = k => ((txt.match(new RegExp('^\\s*' + k + '[ \\t]*=[ \\t]*([\\w.-]+)', 'm')) || [])[1] || '');
    const id = val('KEY_ID'), token = val('API_TOKEN'); if (!id || !token) return { iceServers: STUN, relay: false };
    const key = id + ':' + token;
    if (turnCache.key === key && Date.now() - turnCache.at < (turnCache.res.relay ? 6 * 36e5 : 30000)) return turnCache.res;
    let res;
    try {
      const r = await fetch((process.env.TURN_API || 'https://rtc.live.cloudflare.com') + '/v1/turn/keys/' + encodeURIComponent(id) + '/credentials/generate-ice-servers',
        { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 86400 }), signal: AbortSignal.timeout(8000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !Array.isArray(j.iceServers)) res = { iceServers: STUN, relay: false, error: r.status === 401 || r.status === 403 || r.status === 404 ? 'مفتاح الترحيل غير صحيح' : 'خدمة الترحيل ما ردتش (' + r.status + ')' };
      else res = { iceServers: j.iceServers, relay: true };
    } catch (e) { res = { iceServers: STUN, relay: false, error: 'ما قدرناش نوصلوا لخدمة الترحيل' }; }
    turnCache = { key, at: Date.now(), res }; return res;
  }
  /* تعارف الاتصال المباشر بين التلفون والشاشة (WebRTC) — عناوين اتصال بس، الفيديو ما يمرش من هنا */
  const RTC = new Map();
  const rtcClean = () => { for (const [k, v] of RTC) if (Date.now() - v.at > 20000) RTC.delete(k); };
  function rtcPost(b, canAnswer, canOffer) {
    rtcClean(); const id = String(b.id || ''); if (!/^v[a-z0-9]{4,12}$/.test(id)) return { error: 'طلب غير صالح' };
    const sdp = s => typeof s === 'string' && s.startsWith('v=0') && s.length < 20000;
    if (sdp(b.offer) && canOffer) { if (RTC.size >= 8) return { error: 'مشاهدين واجد' }; RTC.set(id, { offer: b.offer, answer: '', at: Date.now() }); return { ok: true }; }
    if (sdp(b.answer) && canAnswer && RTC.has(id)) { RTC.get(id).answer = b.answer; return { ok: true }; }
    return { error: 'طلب غير صالح' };
  }
  function rtcGet(id, canAnswer) { rtcClean(); if (id) return { answer: (RTC.get(id) || {}).answer || '' }; return { offers: canAnswer ? [...RTC].filter(([, v]) => !v.answer).map(([k, v]) => ({ id: k, offer: v.offer })) : [] }; }

  /* ===== نبضة الصحة: كاميرا وقفت أكثر من 5 دقايق ← تنبيه ===== */
  setInterval(() => {
    const c = cfg(), lim = (c.thresholds.downMin || 5) * 60000, now = Date.now();
    for (const cam of c.cameras.filter(x => x.enabled !== false && !MANUAL.includes(x.url))) {
      const L = LIVE[cam.id] || (LIVE[cam.id] = { since: now, at: 0, ok: false });
      // آخر مرة الكاميرا كانت شغالة صح (أو من وقت ما انضافت لو عمرها ما اشتغلت)
      if (!L.downAlerted && now - (L.lastOkAt || L.since) > lim) {
        L.downAlerted = true;
        alert(cam.id, { type: 'down', level: 'danger', msg: `الكاميرا ${cam.name} متوقفة من أكثر من ${c.thresholds.downMin} دقايق${now - (L.at || 0) > lim ? ' — خدمة المراقبة ما بعتتش منها شي' : L.err ? ' — ' + L.err : ''}` });
      }
    }
  }, 30000);
  // تنظيف الصور المصغرة القديمة
  const clean = () => { const keep = cfg().keepThumbDays || 7, lim = dayKey(Date.now() - keep * 864e5); for (const d of fs.readdirSync(TH)) if (d < lim) fs.rmSync(path.join(TH, d), { recursive: true, force: true }); db.prepare('UPDATE mon_events SET thumb=NULL WHERE at<? AND thumb IS NOT NULL').run(Date.now() - keep * 864e5); };
  setInterval(clean, 6 * 36e5); setTimeout(clean, 5000);

  /* ===== للواجهة ===== */
  function live() {
    const c = cfg(), now = Date.now(), d = dayKey(now);
    const counts = db.prepare('SELECT cam, line, SUM(inn) i, SUM(outn) o FROM mon_counts WHERE day=? GROUP BY cam, line').all(d);
    const hours = db.prepare('SELECT hour, SUM(inn) i, SUM(outn) o FROM mon_counts WHERE day=? GROUP BY hour ORDER BY hour').all(d);
    const totIn = counts.reduce((s, x) => s + x.i, 0), totOut = counts.reduce((s, x) => s + x.o, 0);
    return { now, totIn, totOut, inside: Math.max(0, totIn - totOut), hours,
      cameras: c.cameras.map(cam => { const L = LIVE[cam.id] || {}; const fresh = L.at && now - L.at < 60000; return { id: cam.id, name: cam.name, place: cam.place || '', enabled: cam.enabled !== false, demo: !cam.url || cam.url === 'demo',
        status: cam.enabled === false || (MANUAL.includes(cam.url) && !fresh) ? 'off' : !L.at ? 'never' : fresh && L.ok ? 'ok' : L.downAlerted ? 'down' : 'warn', at: L.at || 0, fps: L.fps || 0, people: fresh ? L.people : 0, err: L.err || '',
        zones: (cam.zones || []).map(z => { const s = (L.zones || {})[z.id] || {}, th = c.thresholds, lim = (z.limitMin || th[z.type + 'Min'] || 15) * 60; let lvl = 'ok';
          if (z.type === 'wait') lvl = s.maxWait > lim ? 'bad' : s.maxWait > lim * 0.6 ? 'mid' : 'ok'; else if (z.type === 'desk') lvl = s.emptyFor > lim ? 'bad' : s.emptyFor > lim * 0.5 ? 'mid' : 'ok'; else if (z.type === 'forbidden') lvl = s.count > 0 ? 'bad' : 'ok';
          return { id: z.id, name: z.name, type: z.type, count: fresh ? s.count || 0 : 0, maxWait: s.maxWait || 0, emptyFor: s.emptyFor || 0, limit: lim, level: fresh ? lvl : 'off' }; }),
        counts: counts.filter(x => x.cam === cam.id) }; }),
      events: db.prepare('SELECT id, at, cam, zone, type, level, msg, thumb IS NOT NULL AS hasThumb, ack_by, ack_at FROM mon_events ORDER BY id DESC LIMIT 30').all().map(e => Object.assign(e, { camName: camName(e.cam) })) };
  }
  const events = q => db.prepare('SELECT id, at, cam, zone, type, level, msg, thumb IS NOT NULL AS hasThumb, ack_by, ack_at FROM mon_events WHERE at BETWEEN ? AND ? ORDER BY id DESC LIMIT 500').all(+q.from || Date.now() - 864e5, +q.to || Date.now() + 1).map(e => Object.assign(e, { camName: camName(e.cam) }));
  const thumbPath = id => { const r = db.prepare('SELECT thumb FROM mon_events WHERE id=?').get(id); return r && r.thumb ? path.join(TH, r.thumb) : null; };
  const snapPath = cam => path.join(DIR, 'snap-' + String(cam).replace(/[^\w-]/g, '') + '.jpg');
  const ack = (id, u) => db.prepare('UPDATE mon_events SET ack_by=?, ack_at=? WHERE id=? AND ack_by IS NULL').run(u.name || u.username, Date.now(), id);
  function settings(u) { const c = cfg(); return Object.assign({}, c, { telegram: Object.assign({}, c.telegram, { token: c.telegram.token ? c.telegram.token.slice(0, 6) + '••••' : '' }), snaps: snapMeta() }); }
  function save(b, u) {
    const c = cfg();
    if (Array.isArray(b.cameras)) c.cameras = b.cameras.slice(0, 64).map((x, i) => ({ id: String(x.id || 'cam' + (i + 1)).replace(/[^\w-]/g, '').slice(0, 20) || 'cam' + (i + 1), name: String(x.name || 'كاميرا ' + (i + 1)).slice(0, 60), url: String(x.url || '').slice(0, 500), place: String(x.place || '').slice(0, 40), enabled: x.enabled !== false, fps: Math.min(5, Math.max(0.2, +x.fps || 1)), snapReq: +x.snapReq || 0,
      lines: (x.lines || []).slice(0, 10).map((l, j) => ({ id: String(l.id || 'L' + (j + 1)).slice(0, 20), name: String(l.name || 'خط').slice(0, 40), a: (l.a || []).slice(0, 2).map(Number), b: (l.b || []).slice(0, 2).map(Number), flip: !!l.flip })),
      zones: (x.zones || []).slice(0, 20).map((z, j) => ({ id: String(z.id || 'Z' + (j + 1)).slice(0, 20), name: String(z.name || 'منطقة').slice(0, 40), type: ['wait', 'desk', 'forbidden'].includes(z.type) ? z.type : 'wait', poly: (z.poly || []).slice(0, 30).map(p => [+p[0], +p[1]]), limitMin: z.limitMin ? Math.max(1, +z.limitMin) : null, staff: (z.staff || []).slice(0, 10).map(String) })) }));
    if (b.thresholds) for (const k of ['waitMin', 'deskMin', 'downMin', 'forbidCooldownSec']) if (b.thresholds[k] != null && isFinite(+b.thresholds[k])) c.thresholds[k] = Math.max(1, +b.thresholds[k]);
    for (const k of ['fps', 'reportSec', 'snapshotSec', 'restartHour', 'keepThumbDays']) if (b[k] != null && isFinite(+b[k])) c[k] = +b[k];
    if (typeof b.demoFile === 'string' && b.demoFile && !b.demoFile.includes('..')) c.demoFile = b.demoFile.slice(0, 200);
    if (b.telegram) { const t = b.telegram; if (typeof t.enabled === 'boolean') c.telegram.enabled = t.enabled; if (typeof t.chatId === 'string') c.telegram.chatId = t.chatId.trim(); if (typeof t.token === 'string' && !t.token.includes('•')) c.telegram.token = t.token.trim(); }
    if (b.newToken) c.token = crypto.randomBytes(24).toString('hex');
    setS('monitor', c); audit(u, 'monitor-settings', 'monitor', ''); return settings(u);
  }
  // تقرير يوم (للمرحلة 3)
  function day(d) {
    d = d || dayKey(Date.now());
    return { day: d, hours: db.prepare('SELECT hour, SUM(inn) i, SUM(outn) o FROM mon_counts WHERE day=? GROUP BY hour ORDER BY hour').all(d), zones: db.prepare('SELECT cam, zone, hour, maxWait, sumCount, n, emptyMax FROM mon_zones WHERE day=? ORDER BY hour').all(d).map(z => Object.assign(z, { camName: camName(z.cam), zoneName: zoneName(z.cam, z.zone) })),
      events: db.prepare("SELECT at, cam, zone, type, level, msg FROM mon_events WHERE at BETWEEN ? AND ? ORDER BY at").all(new Date(d + 'T00:00:00').getTime(), new Date(d + 'T23:59:59').getTime()).map(e => Object.assign(e, { camName: camName(e.cam) })) };
  }
  return { serviceAuth, serviceConfig, ingest, snapshot, live, events, thumbPath, snapPath, ack, settings, save, telegram, day, cfg, LIVE, phoneFrame, phoneRaw, phoneAnnotated, phoneView, rtcPost, rtcGet, ice };
};
