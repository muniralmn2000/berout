/* يحفظ مفتاح خدمة الترحيل (Cloudflare TURN) ويتأكد منه. يشغّله صاحب المفتاح بنفسه من set-relay-key.bat.
   الكلام في النافذة بالإنجليزي لأن نافذة ويندوز تقلب العربي. */
'use strict';
const fs = require('fs'), path = require('path'), readline = require('readline');
const FILE = path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data', 'trial'), 'مفتاح-الترحيل.txt');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const lines = rl[Symbol.asyncIterator]();
const ask = async q => { process.stdout.write(q); const r = await lines.next(); return String(r.value || '').trim(); };

(async () => {
  console.log('Paste each value (right-click pastes), then press Enter.\n');
  const id = await ask('1) Turn Token ID (Key ID): '), token = await ask('2) API Token (secret): ');
  rl.close();
  if (![id, token].every(v => /^[\w.-]{8,}$/.test(v))) return console.log('\nNOT SAVED: a value is empty or has spaces. Run this again.');
  fs.writeFileSync(FILE, ['# مفتاح خدمة الترحيل من Cloudflare — ما تبعتش القيمتين لأي حد.', 'KEY_ID=' + id, 'API_TOKEN=' + token, ''].join('\r\n'));
  console.log('\nSaved. Checking with Cloudflare...');
  try {
    const r = await fetch((process.env.TURN_API || 'https://rtc.live.cloudflare.com') + '/v1/turn/keys/' + encodeURIComponent(id) + '/credentials/generate-ice-servers',
      { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 600 }), signal: AbortSignal.timeout(10000) });
    console.log(r.ok ? 'OK - the key works.' : 'FAILED (' + r.status + ') - the key is not accepted. Check both values and run again.');
  } catch (e) { console.log('Saved, but could not reach Cloudflare. Check the internet.'); }
})();
