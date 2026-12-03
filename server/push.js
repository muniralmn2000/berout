/* إشعارات الموبايل الحقيقية (Web Push) — توصل حتى والتطبيق مسكّر، زي واتساب
   - مفاتيح المستشفى (VAPID) تتعمل مرة وحدة وتتحفظ في meta
   - التشفير حسب المعيار RFC 8291 (aes128gcm) والتوقيع RFC 8292 — بدون مكتبات خارجية
   - الآيفون: لازم التطبيق يكون منزّل على الشاشة الرئيسية (iOS 16.4 وفوق)، والإذن يتعطى بضغطة من المستخدم */
'use strict';
const crypto = require('crypto');
try { require('dns').setDefaultResultOrder('ipv4first'); require('net').setDefaultAutoSelectFamily && require('net').setDefaultAutoSelectFamily(true); } catch (e) {} // شبكات بدون IPv6: خوادم الإشعارات تتوصل على IPv4
module.exports = function ({ db, meta, audit }) {
  db.exec(`CREATE TABLE IF NOT EXISTS push_subs(id INTEGER PRIMARY KEY, user_id INTEGER, endpoint TEXT UNIQUE, p256dh TEXT, auth TEXT, ua TEXT, at INTEGER, last_ok INTEGER, fails INTEGER DEFAULT 0);
  CREATE INDEX IF NOT EXISTS ps_user ON push_subs(user_id);`);
  const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  /* مفاتيح المستشفى */
  function keys() {
    let k = null; try { k = JSON.parse(meta('vapid') || 'null'); } catch (e) {}
    if (!k) { const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }); const j = publicKey.export({ format: 'jwk' }); k = { pub: b64u(Buffer.concat([Buffer.from([4]), unb64u(j.x), unb64u(j.y)])), priv: privateKey.export({ format: 'jwk' }) }; meta('vapid', JSON.stringify(k)); }
    return k;
  }
  const publicKey = () => keys().pub;
  /* التوقيع (VAPID JWT) */
  function vapid(endpoint) {
    const k = keys(), aud = new URL(endpoint).origin, now = Math.floor(Date.now() / 1000);
    const h = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })), p = b64u(JSON.stringify({ aud, exp: now + 12 * 3600, sub: 'mailto:info@beiruthospital21.com' }));
    const sig = crypto.sign('sha256', Buffer.from(h + '.' + p), { key: crypto.createPrivateKey({ key: k.priv, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
    return 'vapid t=' + h + '.' + p + '.' + b64u(sig) + ', k=' + k.pub;
  }
  /* التشفير aes128gcm (RFC 8291) */
  const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
  function encrypt(sub, payload) {
    const ua = unb64u(sub.p256dh), auth = unb64u(sub.auth), ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
    const as = ecdh.getPublicKey(), shared = ecdh.computeSecret(ua), salt = crypto.randomBytes(16);
    const ikm = hmac(hmac(auth, shared), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as, Buffer.from([1])]));
    const prk = hmac(salt, ikm);
    const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
    const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
    const c = crypto.createCipheriv('aes-128-gcm', cek, nonce), body = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
    const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
    return Buffer.concat([salt, rs, Buffer.from([as.length]), as, body]);
  }
  let lastErr = '';
  async function sendOne(s, data) {
    try {
      const r = await fetch(s.endpoint, { method: 'POST', headers: { Authorization: vapid(s.endpoint), TTL: '86400', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream' }, body: encrypt(s, JSON.stringify(data)) });
      if (r.status === 404 || r.status === 410) { db.prepare('DELETE FROM push_subs WHERE id=?').run(s.id); return false; } // الاشتراك انتهى (حذف التطبيق مثلاً)
      if (r.ok) { db.prepare('UPDATE push_subs SET last_ok=?, fails=0 WHERE id=?').run(Date.now(), s.id); return true; }
      const why = (await r.text().catch(() => '')).slice(0, 200); db.prepare('UPDATE push_subs SET fails=fails+1 WHERE id=?').run(s.id); console.error('push', r.status, why); lastErr = r.status + ' ' + why; return false;
    } catch (e) { console.error('push', e.message); lastErr = 'network: ' + (e.cause && e.cause.code || e.message); db.prepare('UPDATE push_subs SET fails=fails+1 WHERE id=?').run(s.id); return false; }
  }
  /* إرسال لمجموعة حسابات (أرقام users.id) */
  function toUsers(ids, data) {
    ids = [...new Set((ids || []).map(Number).filter(Boolean))]; if (!ids.length) return 0;
    const S = db.prepare(`SELECT * FROM push_subs WHERE user_id IN (${ids.map(() => '?').join(',')})`).all(...ids);
    S.forEach(s => sendOne(s, Object.assign({ icon: '/img/icon-192.png', at: Date.now() }, data))); return S.length;
  }
  const usersWhere = (sql, ...a) => db.prepare('SELECT id FROM users WHERE active=1 AND ' + sql).all(...a).map(r => r.id);
  function subscribe(me, b, ua) {
    const s = b && b.sub || b, k = s && s.keys; if (!s || !/^https:\/\//.test(s.endpoint || '') || !k || !k.p256dh || !k.auth) return { error: 'اشتراك مش صحيح' };
    db.prepare('INSERT INTO push_subs(user_id,endpoint,p256dh,auth,ua,at) VALUES(?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth, ua=excluded.ua, at=excluded.at, fails=0').run(me.id, s.endpoint, k.p256dh, k.auth, String(ua || '').slice(0, 160), Date.now());
    audit(me, 'push-on', 'push', String(ua || '').slice(0, 60)); return { ok: true };
  }
  const unsubscribe = (me, endpoint) => { db.prepare('DELETE FROM push_subs WHERE user_id=? AND endpoint=?').run(me.id, String(endpoint || '')); return { ok: true }; };
  const mine = me => db.prepare('SELECT COUNT(*) n FROM push_subs WHERE user_id=?').get(me.id).n;
  return { publicKey, subscribe, unsubscribe, mine, toUsers, usersWhere, encrypt, sendOne, lastErr: () => lastErr, _keys: keys };
};
