/* الرابط العام: يشغّل نفق Cloudflare المجاني، ولو عندك العنوان الثابت (cf-setup.js) يحدّثه وحده بالرابط الجديد
   التشغيل: node tools/public-link.js [المنفذ=8797] [فولدر البيانات=data/trial]
   - لو النفق وقف يتعاود وحده (ويتحدث العنوان الثابت)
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
function run() {
  say('نشغّلوا النفق…');
  const p = spawn(EXE, ['tunnel', '--no-autoupdate', '--url', 'http://localhost:' + PORT], { cwd: ROOT, windowsHide: true });
  let done = false;
  const scan = b => { const m = String(b).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/); if (m && !done) { done = true; setTimeout(() => publish(m[0]), 4000); } };
  p.stdout.on('data', scan); p.stderr.on('data', scan);
  p.on('exit', c => { say('النفق وقف (' + c + ') — نعاودوه بعد 5 ثواني'); setTimeout(run, 5000); });
}
run();
