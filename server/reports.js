/* التقرير اليومي: الحضور + الزحمة + أوقات الانتظار + التنبيهات + مقارنة الحضور المسجّل بالموبايل مع التواجد الفعلي في المكتب
   آخر النهار (الساعة من الإعدادات) السيرفر يطبع التقرير PDF بمتصفح Chrome/Edge الموجود على الجهاز، ويحفظه، ويبعته تيليجرام. */
'use strict';
const crypto = require('crypto'), fs = require('fs'), path = require('path'), { execFile } = require('child_process');

module.exports = function (ctx) {
  const { db, DATA, PRES, MON, log, port } = ctx;
  const DIR = path.join(DATA, 'reports'); fs.mkdirSync(DIR, { recursive: true });
  const getS = (k, def) => { const r = db.prepare('SELECT v FROM settings WHERE k=?').get(k); return r ? JSON.parse(r.v) : def; };
  const setS = (k, v) => db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v));
  const DEF = { hour: 22, telegram: true, browser: '', deskOk: 0.5 };
  const cfg = () => Object.assign({}, DEF, getS('report', {}));
  const dayKey = t => { const x = new Date(t); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const validDay = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? d : dayKey(Date.now());

  /* ===== بيانات التقرير ===== */
  function build(d) {
    d = validDay(d);
    const people = PRES.dayAll(d), mon = MON.day(d), M = MON.cfg(), byId = Object.fromEntries(people.map(p => [p.id, p]));
    // مقارنة: الموظف سجّل حضور بالموبايل — هل كان فعلاً في مكتبه؟ (مناطق "مكتب" المربوطة بموظفين)
    const compare = [];
    for (const cam of M.cameras) for (const z of (cam.zones || []).filter(z => z.type === 'desk' && (z.staff || []).length)) {
      const rows = mon.zones.filter(r => r.cam === cam.id && r.zone === z.id), occ = Object.fromEntries(rows.map(r => [r.hour, r.n ? r.sumCount / r.n : 0]));
      for (const sid of z.staff) {
        const p = byId[sid]; if (!p) continue;
        const r = { id: sid, name: p.name, dept: p.dept, zone: z.name, cam: cam.name, in: p.in, out: p.out, st: p.st, hours: 0, seen: 0, ratio: null, flag: '' };
        if (p.in) {
          const h0 = new Date(p.in).getHours(), h1 = new Date(p.out || Math.min(Date.now(), new Date(d + 'T23:59:00').getTime())).getHours();
          for (let h = h0; h <= h1; h++) if (occ[h] != null) { r.hours++; if (occ[h] >= 0.3) r.seen++; }
          if (r.hours) { r.ratio = r.seen / r.hours; if (r.ratio < cfg().deskOk) r.flag = 'مسجّل حضور لكن مكتبه فاضي أغلب الوقت'; } else r.flag = 'ما فيش بيانات كاميرا لساعات دوامه';
        } else {
          const busy = Object.values(occ).filter(v => v >= 0.3).length;
          if (busy >= 2) r.flag = 'مكتبه فيه حد لكن ما سجّلش حضور';
        }
        compare.push(r);
      }
    }
    const peak = mon.hours.reduce((a, h) => (h.i > (a ? a.i : -1) ? h : a), null);
    return { day: d, generated: Date.now(), people, mon, compare,
      sum: { enrolled: people.length, present: people.filter(p => p.in).length, late: people.filter(p => p.st === 'late').length, absent: people.filter(p => p.st === 'absent').length, early: people.filter(p => p.early).length, ot: people.filter(p => p.ot).length,
        totIn: mon.hours.reduce((s, h) => s + h.i, 0), totOut: mon.hours.reduce((s, h) => s + h.o, 0), peak: peak && peak.i ? peak.hour : null, peakIn: peak ? peak.i : 0, alerts: mon.events.filter(e => e.type !== 'up').length },
      cams: M.cameras.map(c => ({ id: c.id, name: c.name })) };
  }

  /* ===== رابط مؤقت للطباعة (المتصفح على السيرفر يفتح التقرير بدون حساب) ===== */
  const TOK = new Map();
  const printToken = d => { const t = crypto.randomBytes(18).toString('hex'); TOK.set(t, { d, exp: Date.now() + 5 * 60000 }); return t; };
  const tokenDay = t => { const x = TOK.get(String(t || '')); return x && x.exp > Date.now() ? x.d : null; };

  /* ===== PDF بمتصفح Chrome / Edge ===== */
  function browser() {
    const c = cfg().browser; if (c && fs.existsSync(c)) return c;
    const cands = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
      '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/microsoft-edge'];
    return cands.find(p => fs.existsSync(p)) || null;
  }
  function pdf(d) {
    d = validDay(d);
    return new Promise((ok, no) => {
      const b = browser(); if (!b) return no(new Error('ما لقيناش متصفح Chrome أو Edge على السيرفر — ثبّت واحد أو حدد مساره في الإعدادات'));
      const out = path.join(DIR, `تقرير-${d}.pdf`), url = `http://127.0.0.1:${port}/report-day.html?d=${d}&rt=${printToken(d)}`;
      execFile(b, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(DIR, '.browser'), '--no-pdf-header-footer', '--virtual-time-budget=20000', '--run-all-compositor-stages-before-draw', '--print-to-pdf=' + out, url], { timeout: 90000, windowsHide: true }, err => {
        if (fs.existsSync(out) && fs.statSync(out).size > 3000) return ok(out);
        no(new Error('ما قدرناش نطبعوا PDF' + (err ? ': ' + err.message.slice(0, 120) : '')));
      });
    });
  }
  async function sendTelegram(file, d) {
    const t = MON.cfg().telegram; if (!t.enabled || !t.token || !t.chatId) return { ok: false, skipped: true };
    try { const fd = new FormData(); fd.append('chat_id', t.chatId); fd.append('caption', '📊 التقرير اليومي — مستشفى بيروت — ' + d); fd.append('document', new Blob([fs.readFileSync(file)], { type: 'application/pdf' }), path.basename(file));
      const r = await fetch(`https://api.telegram.org/bot${t.token}/sendDocument`, { method: 'POST', body: fd }); const j = await r.json().catch(() => ({})); return { ok: !!j.ok, error: j.description }; }
    catch (e) { return { ok: false, error: 'ما فيش إنترنت' }; }
  }
  // آخر النهار: يطبع ويحفظ ويبعت — مرة وحدة في اليوم
  async function daily(force) {
    const d = dayKey(Date.now());
    if (!force && getS('report_done', '') === d) return;
    setS('report_done', d);
    try { const f = await pdf(d); const tg = cfg().telegram ? await sendTelegram(f, d) : { skipped: true }; log('file-text', `التقرير اليومي ${d} جاهز${tg.ok ? ' وانبعت على تيليجرام' : ''}`, 'report'); return { ok: true, file: path.basename(f), telegram: tg }; }
    catch (e) { log('triangle-alert', 'التقرير اليومي ما اطبعش: ' + e.message, 'report'); return { ok: false, error: e.message }; }
  }
  setInterval(() => { const now = new Date(); if (now.getHours() === +cfg().hour && now.getMinutes() < 10) daily(false); }, 60000);
  const files = () => fs.readdirSync(DIR).filter(f => f.endsWith('.pdf')).sort().reverse().slice(0, 120).map(f => ({ f, d: f.replace(/^تقرير-|\.pdf$/g, ''), size: fs.statSync(path.join(DIR, f)).size }));
  const file = d => { const f = path.join(DIR, `تقرير-${validDay(d)}.pdf`); return fs.existsSync(f) ? f : null; };
  const save = b => { const c = cfg(); if (b.hour != null && +b.hour >= 0 && +b.hour <= 23) c.hour = +b.hour; if (typeof b.telegram === 'boolean') c.telegram = b.telegram; if (typeof b.browser === 'string') c.browser = b.browser.trim(); if (b.deskOk != null && +b.deskOk > 0 && +b.deskOk <= 1) c.deskOk = +b.deskOk; setS('report', c); return Object.assign({ found: browser() }, c); };
  return { build, tokenDay, pdf, daily, files, file, cfg: () => Object.assign({ found: browser() }, cfg()), save };
};
