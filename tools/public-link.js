/* الرابط العام: يشغّل نفق Cloudflare المجاني، ولو عندك العنوان الثابت (cf-setup.js) يحدّثه وحده بالرابط الجديد
   التشغيل: node tools/public-link.js [المنفذ=8797] [فولدر البيانات=data/trial]
   - لو النفق وقف يتعاود وحده (ويتحدث العنوان الثابت)
   - يفحص العنوان العام كل 30 ثانية: لو النفق «شغّال» بس ما يوصّلش (مثلاً بعد تبديل الشبكة) يعاوده وحده
   - الإعدادات: %LOCALAPPDATA%\beirut-cf\cf.json (معرّف التخزين والعنوان الثابت) — ما تترفعش لـ GitHub */
'use strict';
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), PORT = process.argv[2] || '8797', DATA = path.resolve(ROOT, process.argv[3] || 'data/trial');
const CF = path.join(process.env.LOCALAPPDATA || '', 'beirut-cf'), CFG = path.join(CF, 'cf.json'), WR = path.join(CF, 'node_modules', '.bin', 'wrangler.cmd');
const EXE = path.join(ROOT, 'cloudflared.exe');
const cfg = fs.existsSync(CFG) ? JSON.parse(fs.readFileSync(CFG, 'utf8')) : null;
if (!fs.existsSync(EXE)) { console.error('ما لقيتش cloudflared.exe في فولدر المنظومة'); process.exit(1); }
const say = m => console.log(new Date().toLocaleTimeString('en-GB') + '  ' + m);
function publish(url) {
  fs.writeFileSync(path.join(DATA, 'public-link.txt'), url + '\n');
  if (cfg && cfg.url) fs.writeFileSync(path.join(DATA, 'fixed-url.txt'), cfg.url + '\n'); // العنوان الثابت — للدليل والـ QR
  if (!cfg) { say('الرابط العام (يتبدل لو عاودت التشغيل): ' + url); return; }
  for (let i = 1; i <= 5; i++) {
    try { execFileSync(WR, ['kv', 'key', 'put', 'target', url, '--namespace-id', cfg.kv, '--remote'], { cwd: CF, stdio: 'ignore', shell: true, timeout: 60000 });
      console.log('\n  ✅ العنوان الثابت جاهز (ما يتبدلش):\n\n     ' + cfg.url + '\n\n  (وراه توّا: ' + url + ')\n'); return; }
    catch (e) { say('ما قدرناش نحدّثوا العنوان الثابت (محاولة ' + i + ') — نعاودوا'); execFileSync('cmd', ['/c', 'timeout', '/t', '5', '>nul'], { stdio: 'ignore' }); }
  }
  say('⚠ العنوان الثابت ما اتحدثش — استعمل الرابط المؤقت: ' + url);
}
/* الفحص الذاتي: ما نعاودوا النفق إلا لو المنظومة شغّالة محلياً، والإنترنت موجود، والعنوان العام ما يوصلهاش 3 مرات ورا بعض */
const EVERY = +process.env.HEALTH_MS || 30000, GRACE = +process.env.GRACE_MS || 90000; // المهلة: العنوان الثابت ياخذ شوية باش يتحدث
let tunnel = null, link = '', since = Date.now(), fails = 0, restarts = 0, busy = false;
const get = u => fetch(u, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(15000) }).then(r => r.status, () => 0);
async function health() {
  // كل ما تكرر العطل بدون نجاح نطوّلوا المهلة (حتى 15 دقيقة) باش ما نستهلكوش حد التحديث المجاني
  if (busy || !tunnel || Date.now() - since < Math.min(GRACE * 2 ** restarts, GRACE * 10)) return;
  busy = true;
  try {
    const local = await get('http://localhost:' + PORT + '/login.html');
    if (!local || local >= 500) { fails = 0; return; } // العطل في المنظومة نفسها مش في النفق
    let ok;
    if (!link) ok = false; // النفق ما عطاش رابط أصلاً
    else {
      const st = await get(((cfg && cfg.url) || link) + '/login.html');
      if (!st && !(await get(NET))) { fails = 0; return; } // الإنترنت مقطوع — نستنوا
      ok = st > 0 && st < 500;
    }
    if (ok) { fails = 0; restarts = 0; return; }
    if (!link && !(await get(NET))) { fails = 0; return; }
    if (++fails < 3) return;
    say('العنوان العام ما يوصلش للمنظومة — نعاودوا النفق');
    fails = 0; restarts++; tunnel.kill();
  } finally { busy = false; }
}
const NET = process.env.NET_URL || 'https://www.cloudflare.com/cdn-cgi/trace';
function run() {
  say('نشغّلوا النفق…');
  const p = spawn(EXE, ['tunnel', '--no-autoupdate', '--url', 'http://localhost:' + PORT], { cwd: ROOT, windowsHide: true });
  let done = false;
  tunnel = p; link = ''; since = Date.now(); fails = 0;
  const scan = b => { const m = String(b).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/); if (m && !done) { done = true; setTimeout(() => { publish(m[0]); link = m[0]; since = Date.now(); }, 4000); } };
  p.stdout.on('data', scan); p.stderr.on('data', scan);
  p.on('exit', c => { tunnel = null; say('النفق وقف (' + c + ') — نعاودوه بعد 5 ثواني'); setTimeout(run, 5000); });
}
run();
setInterval(health, EVERY);
