// Web Push (RFC 8291 / 8188 / 8292) باستخدام node:crypto فقط
'use strict';
const crypto = require('node:crypto');
const b64 = (b) => Buffer.from(b).toString('base64url');
const un = (s) => Buffer.from(s, 'base64url');

function generateKeys() {
  const e = crypto.createECDH('prime256v1'); e.generateKeys();
  const priv = Buffer.alloc(32); const k = e.getPrivateKey(); k.copy(priv, 32 - k.length);
  return { publicKey: b64(e.getPublicKey()), privateKey: b64(priv) };
}
// لا نرسل إلا لخدمات الإشعارات المعروفة، حتى لا يُستغل الخادم لطلب عناوين أخرى
const HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^([\w-]+\.)*push\.apple\.com$/, /^([\w-]+\.)+notify\.windows\.com$/];
function validSub(s) {
  try {
    const u = new URL(s.endpoint);
    return s.endpoint.length < 1500 && u.protocol === 'https:' && !u.port && !u.username && HOSTS.some((h) => h.test(u.hostname))
      && un(s.keys.p256dh).length === 65 && un(s.keys.auth).length === 16;
  } catch { return false; }
}
const hkdf = (ikm, salt, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, n));
function encrypt(text, sub) {
  const ua = un(sub.keys.p256dh);
  const e = crypto.createECDH('prime256v1'); const as = e.generateKeys();
  const ikm = hkdf(e.computeSecret(ua), un(sub.keys.auth), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32);
  const salt = crypto.randomBytes(16);
  const key = hkdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16);
  const nonce = hkdf(ikm, salt, 'Content-Encoding: nonce\0', 12);
  const c = crypto.createCipheriv('aes-128-gcm', key, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, body]);
}
function vapidHeader(endpoint, vapid, subject) {
  const pub = un(vapid.publicKey);
  const key = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: vapid.privateKey, x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } });
  const t = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }));
  return `vapid t=${t}.${b64(crypto.sign('sha256', Buffer.from(t), { key, dsaEncoding: 'ieee-p1363' }))}, k=${vapid.publicKey}`;
}
async function send(sub, data, vapid, subject) {
  const r = await fetch(sub.endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10e3),
    headers: { ttl: '1800', urgency: 'high', 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', authorization: vapidHeader(sub.endpoint, vapid, subject) },
    body: encrypt(JSON.stringify(data), sub),
  });
  await r.arrayBuffer().catch(() => {});
  return r.status;
}
module.exports = { generateKeys, validSub, encrypt, vapidHeader, send };
