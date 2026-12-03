/* تجهيز العنوان الثابت المجاني على Cloudflare (مرة وحدة، بعد wrangler login)
   node tools/cf-setup.js [اسم=beirut-hospital] [فولدر البيانات=data/trial]
   يعمل: تخزين KV للرابط الحالي، والـ Worker (tools/cf-worker.js)، ومفتاح سري مشترك مع السيرفر، ويحفظ الإعدادات */
'use strict';
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..'), NAME = process.argv[2] || 'beirut-hospital', DATA = path.resolve(ROOT, process.argv[3] || 'data/trial');
const CF = path.join(process.env.LOCALAPPDATA || '', 'beirut-cf'), WR = path.join(CF, 'node_modules', '.bin', 'wrangler.cmd'), CFG = path.join(CF, 'cf.json');
const wr = (args, input) => execFileSync(WR, args, { cwd: CF, encoding: 'utf8', shell: true, input, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'], timeout: 180000 });
const old = fs.existsSync(CFG) ? JSON.parse(fs.readFileSync(CFG, 'utf8')) : {};
// 1) التخزين
let kv = old.kv;
if (!kv) { const out = wr(['kv', 'namespace', 'create', 'BH_CFG']); kv = (out.match(/id\s*=\s*"([0-9a-f]{32})"/) || out.match(/"id":\s*"([0-9a-f]{32})"/) || out.match(/\b([0-9a-f]{32})\b/) || [])[1]; if (!kv) { console.error(out); throw new Error('ما قدرناش نعملوا التخزين'); } }
console.log('✓ التخزين:', kv);
// 2) الـ Worker
fs.copyFileSync(path.join(__dirname, 'cf-worker.js'), path.join(CF, 'worker.js'));
fs.writeFileSync(path.join(CF, 'wrangler.toml'), `name = "${NAME}"\nmain = "worker.js"\ncompatibility_date = "2025-06-01"\nworkers_dev = true\n\n[[kv_namespaces]]\nbinding = "CFG"\nid = "${kv}"\n`);
let out = '';
try { out = wr(['deploy']); } catch (e) { out = String(e.stdout || '') + String(e.stderr || ''); console.error(out.slice(-1500)); throw new Error('النشر فشل'); }
const url = (out.match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/) || [])[1 - 1] || old.url;
if (!url) { console.error(out.slice(-1500)); throw new Error('ما لقيناش العنوان — ممكن لازم تختار اسم workers.dev من لوحة Cloudflare'); }
console.log('✓ العنوان الثابت:', url);
// 3) المفتاح السري (السيرفر يقراه من فولدر البيانات)
const kf = path.join(DATA, 'edge.key'); let key = fs.existsSync(kf) ? fs.readFileSync(kf, 'utf8').trim() : ''; if (!key) { key = crypto.randomBytes(24).toString('hex'); fs.writeFileSync(kf, key); }
wr(['secret', 'put', 'EDGE_KEY'], key + '\n'); console.log('✓ المفتاح السري اتحط');
fs.writeFileSync(CFG, JSON.stringify({ kv, url, name: NAME, data: DATA }, null, 2)); console.log('✓ الإعدادات:', CFG);
