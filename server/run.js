/* مشغّل المنظومة: يشغّل server/app.js ويرجّعه وحده لو وقف (عطل، أو بعد استرجاع نسخة احتياطية)
   التشغيل:  node server/run.js   — ملفات التشغيل (.bat / .vbs) تستعمله */
'use strict';
const { spawn } = require('child_process'), path = require('path'), fs = require('fs');
const APP = path.join(__dirname, 'app.js'), LOG = path.join(__dirname, '..', 'data', 'server-restarts.log');
let fast = 0, last = 0;
function start() {
  const p = spawn(process.execPath, [APP], { stdio: 'inherit', env: Object.assign({}, process.env, { HOSP_SUPERVISED: '1' }) });
  p.on('exit', code => {
    if (code === 0) return process.exit(0); // وقف عادي (أو المنظومة شغالة من قبل)
    const now = Date.now(); fast = now - last < 60000 ? fast + 1 : 0; last = now;
    const why = code === 75 ? 'إعادة تشغيل بعد استرجاع نسخة' : 'وقف بعطل (كود ' + code + ')';
    try { fs.mkdirSync(path.dirname(LOG), { recursive: true }); fs.appendFileSync(LOG, new Date().toISOString() + '  ' + why + '\n'); } catch (e) {}
    console.log('\n  ↻ ' + why + ' — يرجع يشتغل…\n');
    setTimeout(start, code === 75 ? 500 : Math.min(30000, 2000 * (fast + 1))); // لو يطيح ورا بعض، يستنّى أكثر
  });
}
start();
