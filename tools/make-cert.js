/* شهادة الرابط الآمن https على شبكة المستشفى (الموبايل ما يعطيش الموقع والكاميرا إلا على https)
   - مرة وحدة: "شهادة مستشفى بيروت" (CA) تتثبت على كل جهاز مرة وحدة من صفحة /cert.html — وبعدها ما يطلعش أي تحذير
   - شهادة السيرفر موقّعة منها وتشمل كل عناوين IP الحالية. لو تغيّر IP السيرفر: شغّل الملف هذا مرة ثانية وأعد تشغيل السيرفر
     (الأجهزة ما تحتاجش تعيد التثبيت لأن شهادة المستشفى نفسها ما تتغيرش)
   التشغيل: node tools/make-cert.js [أسماء أو IPs إضافية]        (يحتاج openssl — موجود مع Git for Windows) */
'use strict';
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const dir = process.env.CERT_DIR || path.join(__dirname, '..', 'data', 'certs'); fs.mkdirSync(dir, { recursive: true });
const P = f => path.join(dir, f);
const cands = ['openssl', 'C:/Program Files/Git/usr/bin/openssl.exe', 'C:/Program Files/Git/mingw64/bin/openssl.exe'];
const ossl = cands.find(c => { try { execFileSync(c, ['version'], { stdio: 'ignore' }); return true; } catch (e) { return false; } });
if (!ossl) { console.error('ما لقيناش openssl — ثبّت Git for Windows وجرّب مرة ثانية'); process.exit(1); }
const run = args => execFileSync(ossl, args, { stdio: ['ignore', 'ignore', 'inherit'] });

// 1) شهادة المستشفى (CA) — مرة وحدة، صالحة 10 سنين
if (!fs.existsSync(P('ca.key')) || !fs.existsSync(P('ca.crt'))) {
  run(['req', '-x509', '-newkey', 'rsa:3072', '-nodes', '-sha256', '-days', '3650', '-keyout', P('ca.key'), '-out', P('ca.crt'),
    '-subj', '/CN=Beirut Hospital Local CA/O=Beirut Hospital', '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:0', '-addext', 'keyUsage=critical,keyCertSign,cRLSign']);
  console.log('✓ اتعملت شهادة المستشفى (CA) — تتثبت على الأجهزة من صفحة /cert.html');
}
// 2) شهادة السيرفر لكل العناوين الحالية
const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4').map(i => i.address);
const extra = process.argv.slice(2);
const san = ['DNS:localhost', ...ips.map(ip => 'IP:' + ip), ...extra.map(x => /^\d+\.\d+\.\d+\.\d+$/.test(x) ? 'IP:' + x : 'DNS:' + x)].join(',');
fs.writeFileSync(P('server.ext'), `basicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=${san}\n`);
run(['req', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-keyout', P('server.key'), '-out', P('server.csr'), '-subj', '/CN=Beirut Hospital Server/O=Beirut Hospital']);
run(['x509', '-req', '-in', P('server.csr'), '-CA', P('ca.crt'), '-CAkey', P('ca.key'), '-CAcreateserial', '-out', P('server.crt'), '-days', '825', '-sha256', '-extfile', P('server.ext')]);
fs.rmSync(P('server.csr'), { force: true });
const lan = ips.filter(i => !i.startsWith('127.'));
console.log('✓ شهادة السيرفر جاهزة للعناوين: ' + lan.join('، '));
console.log('  أعد تشغيل السيرفر. وعلى كل جهاز (مرة وحدة): افتح http://' + (lan.find(i => i.startsWith('192.168.')) || lan[0] || 'IP') + ':8767/cert.html وثبّت شهادة المستشفى.');
