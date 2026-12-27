// رنّة دونيرا — تنبيه «طلبك جاهز». Node 20+، بلا أي مكتبات خارجية.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const push = require('./push');
const wa = require('./wa');

const E = process.env;
const PORT = +(E.PORT || 3000);
const BASE = (E.BASE_PATH || '/ring').replace(/\/+$/, '');
const DATA = E.DATA_DIR || path.join(__dirname, 'data');
const PROD = E.NODE_ENV === 'production';
const REVIEW_URL = E.REVIEW_URL || 'https://search.google.com/local/writereview?placeid=ChIJZ1RVmsHRwxURqVdRmdM_Nrw';
const PIN = E.STAFF_PIN || '';
const PIN_OK = /^\d{6,12}$/.test(PIN);
if (!PIN_OK) console.warn('STAFF_PIN غير مضبوط (من 6 إلى 12 رقماً): دخول الموظفين مغلق');
// مفاتيح الإشعارات تُولَّد مرة واحدة وتُحفظ على الـ Volume
fs.mkdirSync(DATA, { recursive: true });
const KEYS = path.join(DATA, 'vapid.json');
if (!fs.existsSync(KEYS)) fs.writeFileSync(KEYS, JSON.stringify(push.generateKeys()), { mode: 0o600 });
const VAPID = JSON.parse(fs.readFileSync(KEYS, 'utf8'));
const SUBJECT = E.VAPID_SUBJECT || 'mailto:donaira.ksa@gmail.com';
// تغيير الرمز أو المفتاح يُخرج كل الأجهزة
const SECRET = crypto.createHash('sha256').update(VAPID.privateKey + '|' + PIN).digest();

/* ---------- التخزين ---------- */
const FILE = path.join(DATA, 'orders.json');
let orders = new Map(); // id -> order
try { for (const o of JSON.parse(fs.readFileSync(FILE, 'utf8'))) orders.set(o.id, o); } catch { /* أول تشغيل */ }
let saveT = null;
function writeNow() {
  clearTimeout(saveT); saveT = null;
  fs.writeFileSync(FILE + '.tmp', JSON.stringify([...orders.values()]));
  fs.renameSync(FILE + '.tmp', FILE);
}
const save = () => { if (!saveT) saveT = setTimeout(writeNow, 300); };
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { writeNow(); process.exit(0); });

const KEEP = 12 * 3600e3;
function sweep() {
  const cut = Date.now() - KEEP; let n = 0;
  for (const [id, o] of orders) if (o.createdAt < cut) { orders.delete(id); n++; }
  if (n) { save(); staffPing(); }
}
setInterval(sweep, 10 * 60e3).unref();

/* ---------- البث المباشر ---------- */
const staffStreams = new Set();
const custStreams = new Map(); // deviceId -> Set(res)
const sse = (res, data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
const staffView = (o) => ({
  id: o.id, no: o.no, status: o.status, createdAt: o.createdAt, readyAt: o.readyAt, rings: o.rings,
  devices: o.devices.length, push: o.devices.some((d) => d.sub),
  open: o.devices.some((d) => custStreams.get(d.id)?.size), delivered: o.devices.some((d) => d.ackRing === o.rings && o.rings > 0),
  coming: o.devices.some((d) => d.coming),
  phones: o.status === 'done' ? [] : [...new Set(o.devices.filter((d) => !d.waAuto || d.waFail).map((d) => d.phone).filter(Boolean))], auto: o.devices.some((d) => d.waAuto && !d.waFail), wa: o.waRing === o.rings && o.rings > 0,
});
const board = () => [...orders.values()].filter((o) => o.status !== 'done' || Date.now() - o.doneAt < 15 * 60e3)
  .sort((a, b) => a.createdAt - b.createdAt).map(staffView);
function staffPing() { const b = board(); for (const r of staffStreams) sse(r, b); }
const custView = (o, d) => ({ no: o.no, status: o.status, rings: o.rings, coming: !!d.coming, push: !!d.sub, wa: !!d.phone, reviewUrl: REVIEW_URL, waLink: wa.on && o.status === 'waiting' && !d.phone ? wa.link(o.no, codeOf(d)) : null });
const codeOf = (d) => d.id.slice(0, 6);
function custPing(o) { for (const d of o.devices) for (const r of custStreams.get(d.id) || []) sse(r, custView(o, d)); }
function changed(o) { save(); custPing(o); staffPing(); }
setInterval(() => {
  for (const r of staffStreams) r.write(': hb\n\n');
  for (const s of custStreams.values()) for (const r of s) r.write(': hb\n\n');
}, 20e3).unref();

/* ---------- المنطق ---------- */
// رقم الجوال اختياري، ويُحذف فور استلام الطلب
function cleanPhone(v) {
  let s = String(v ?? '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[\s()-]/g, '').replace(/^00/, '+');
  if (/^05\d{8}$/.test(s)) s = '+966' + s.slice(1); else if (/^5\d{8}$/.test(s)) s = '+966' + s; else if (/^966\d{9}$/.test(s)) s = '+' + s;
  if (s.startsWith('+966')) return /^\+9665\d{8}$/.test(s) ? s.slice(1) : null;
  return /^\+[1-9]\d{8,14}$/.test(s) ? s.slice(1) : null;
}
const active = (no) => [...orders.values()].find((o) => o.no === no && o.status !== 'done');
function openOrder(no) {
  let o = active(no);
  if (!o) { o = { id: crypto.randomUUID(), no, status: 'waiting', createdAt: Date.now(), rings: 0, devices: [] }; orders.set(o.id, o); }
  return o;
}
function findDevice(id) {
  if (typeof id !== 'string') return null;
  for (const o of orders.values()) { const d = o.devices.find((x) => x.id === id); if (d) return { o, d }; }
  return null;
}
async function waAll(o) {
  if (!wa.on) return;
  await Promise.all(o.devices.filter((d) => d.waAuto && d.phone).map(async (d) => {
    try { d.waMsg = { id: await wa.send(d.phone, `طلبك رقم ${o.no} جاهز 🚀\nتفضل عند الكاونتر في دونيرا، بالعافية!`), ring: o.rings }; d.waFail = false; }
    catch (e) { d.waFail = true; console.warn('whatsapp failed:', e.message); }
  }));
}
const seen = new Set();
async function waEvents(b) {
  const { msgs, delivered } = wa.parse(b);
  for (const id of delivered) for (const o of orders.values()) for (const d of o.devices) if (d.waMsg?.id === id && d.ackRing < d.waMsg.ring) { d.ackRing = d.waMsg.ring; changed(o); }
  for (const m of msgs) {
    if (seen.has(m.id)) continue; // Meta قد تعيد إرسال نفس الإشعار
    seen.add(m.id); if (seen.size > 2000) seen.delete(seen.values().next().value);
    const code = /رمز\s*([0-9a-f]{6})/.exec(m.text)?.[1];
    let hit = null;
    if (code) for (const o of orders.values()) { const d = o.status !== 'done' && o.devices.find((x) => codeOf(x) === code); if (d) hit = { o, d }; }
    if (!hit) continue; // رسالة عادية: نتركها للموظف
    const { o, d } = hit;
    d.phone = m.from; d.waAuto = true; d.waFail = false; changed(o);
    if (o.status === 'ready') { await waAll(o); changed(o); }
    else await wa.send(m.from, `تم! ننبهك هنا أول ما يجهز طلبك رقم ${o.no} 🔥`).catch((e) => { d.waFail = true; changed(o); console.warn('whatsapp failed:', e.message); });
  }
}
async function pushAll(o, msg) {
  await Promise.all(o.devices.filter((d) => d.sub).map(async (d) => {
    try {
      const code = await push.send(d.sub, { ...msg, device: d.id, url: `${BASE}/#${d.id}` }, VAPID, SUBJECT);
      if (code === 404 || code === 410) d.sub = null;
      else if (code >= 300) console.warn('push status', code);
    } catch (e) { console.warn('push failed', e.message); }
  }));
}
async function ring(o) {
  o.status = 'ready'; o.readyAt ||= Date.now(); o.rings++;
  for (const d of o.devices) d.coming = false;
  changed(o);
  await Promise.all([waAll(o), pushAll(o, { title: `طلبك رقم ${o.no} جاهز 🚀`, body: 'تفضل عند الكاونتر في دونيرا', ring: o.rings })]);
  changed(o);
}

/* ---------- الحماية ---------- */
const hits = new Map();
function limited(key, max, ms) {
  const now = Date.now(); const h = (hits.get(key) || []).filter((t) => now - t < ms);
  if (h.length >= max) { hits.set(key, h); return true; }
  h.push(now); hits.set(key, h); return false;
}
setInterval(() => { const n = Date.now(); for (const [k, h] of hits) if (n - h[h.length - 1] > 15 * 60e3) hits.delete(k); }, 60e3).unref();
const ipOf = (q) => (PROD && String(q.headers['x-forwarded-for'] || '').split(',')[0].trim()) || q.socket.remoteAddress;
const sign = (v) => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');
const same = (a, b) => { const x = crypto.createHash('sha256').update(a).digest(), y = crypto.createHash('sha256').update(b).digest(); return crypto.timingSafeEqual(x, y); };
function isStaff(q) {
  if (!PIN_OK) return false;
  const m = /(?:^|;\s*)ring_staff=(\d+)\.([\w-]+)/.exec(q.headers.cookie || '');
  return !!m && +m[1] > Date.now() && same(m[2], sign(m[1]));
}

const FILES = { '/': 'customer.html', '/staff': 'staff.html', '/sw.js': 'sw.js', '/qr.js': 'qr.js', '/icon.svg': 'icon.svg', '/icon-180.png': 'icon-180.png', '/icon-512.png': 'icon-512.png', '/logo-white.png': 'logo-white.png', '/logo-red.png': 'logo-red.png' };
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', json: 'application/json; charset=utf-8' };
const json = (res, code, body, h = {}) => { res.writeHead(code, { 'content-type': TYPES.json, 'cache-control': 'no-store', ...h }); res.end(JSON.stringify(body)); };
function readRaw(q, max) {
  return new Promise((ok, no) => {
    const a = []; let n = 0;
    q.on('data', (c) => { n += c.length; if (n > max) { no(new Error('big')); q.destroy(); } else a.push(c); });
    q.on('end', () => ok(Buffer.concat(a))); q.on('error', no);
  });
}
function readBody(q) {
  return new Promise((ok, no) => {
    let s = ''; q.setEncoding('utf8');
    q.on('data', (c) => { s += c; if (s.length > 8192) { no(new Error('big')); q.destroy(); } });
    q.on('end', () => { try { const v = JSON.parse(s || '{}'); ok(v && typeof v === 'object' ? v : {}); } catch { no(new Error('json')); } });
    q.on('error', no);
  });
}
function stream(q, res, set, first, onClose) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no', connection: 'keep-alive' });
  set.add(res); sse(res, first);
  q.on('close', () => { set.delete(res); onClose?.(); });
}

const server = http.createServer(async (q, res) => {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-frame-options', 'DENY');
  try {
    const u = new URL(q.url, 'http://x');
    if (u.pathname === '/healthz') return json(res, 200, { ok: true });
    if (u.pathname === BASE) { res.writeHead(308, { location: BASE + '/' }); return res.end(); }
    if (!u.pathname.startsWith(BASE + '/')) return json(res, 404, { error: 'غير موجود' });
    const p = u.pathname.slice(BASE.length);

    if (q.method === 'GET' && Object.hasOwn(FILES, p)) {
      const f = FILES[p];
      res.writeHead(200, { 'content-type': TYPES[f.split('.').pop()], 'cache-control': 'no-cache' });
      return res.end(fs.readFileSync(path.join(__dirname, 'public', f)));
    }
    if (q.method === 'GET' && p === '/manifest.json') {
      // الآيفون يفتح الأيقونة بذاكرة منفصلة عن سفاري، فنحمل معرّف الطلب في رابط البداية
      const f = findDevice(u.searchParams.get('d'));
      return json(res, 200, { id: BASE + '/', name: 'دونيرا', short_name: 'دونيرا', lang: 'ar', dir: 'rtl', start_url: BASE + '/' + (f ? '?d=' + f.d.id : ''), scope: BASE + '/', display: 'standalone', background_color: '#c8102e', theme_color: '#c8102e',
        icons: [{ src: BASE + '/icon-180.png', sizes: '180x180', type: 'image/png' }, { src: BASE + '/icon-512.png', sizes: '512x512', type: 'image/png' }] });
    }
    if (q.method === 'GET' && p === '/api/config') return json(res, 200, { vapid: VAPID.publicKey });
    if (q.method === 'GET' && p === '/api/live') {
      const f = findDevice(u.searchParams.get('d'));
      if (!f) return json(res, 404, { error: 'انتهى الطلب' });
      if (!custStreams.has(f.d.id)) custStreams.set(f.d.id, new Set());
      const set = custStreams.get(f.d.id);
      stream(q, res, set, custView(f.o, f.d), () => { if (!set.size) custStreams.delete(f.d.id); staffPing(); });
      return staffPing();
    }
    if (q.method === 'GET' && p === '/api/staff/live') {
      if (!isStaff(q)) return json(res, 401, { error: 'سجّل الدخول' });
      return stream(q, res, staffStreams, board());
    }
    if (p === '/api/wa/webhook') {
      if (!wa.on) return json(res, 404, { error: 'غير موجود' });
      if (q.method === 'GET') {
        if (u.searchParams.get('hub.mode') !== 'subscribe' || !same(u.searchParams.get('hub.verify_token') || '', wa.cfg.verify)) return json(res, 403, { error: 'مرفوض' });
        res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(u.searchParams.get('hub.challenge') || '');
      }
      const raw = await readRaw(q, 512 * 1024);
      if (!wa.signed(raw, q.headers['x-hub-signature-256'])) return json(res, 401, { error: 'توقيع غير صحيح' });
      let ev; try { ev = JSON.parse(raw); } catch { throw new Error('json'); }
      json(res, 200, { ok: true });
      return void waEvents(ev).catch((e) => console.error(e));
    }
    if (q.method !== 'POST') return json(res, 404, { error: 'غير موجود' });
    // يمنع المواقع الأخرى من إرسال أوامر بجلسة الموظف
    if (!String(q.headers['content-type']).startsWith('application/json')) return json(res, 415, { error: 'صيغة غير مدعومة' });
    const b = await readBody(q);

    if (p === '/api/join') {
      if (limited('j' + ipOf(q), 120, 60e3)) return json(res, 429, { error: 'محاولات كثيرة، انتظر دقيقة' });
      const no = String(b.no ?? '').replace(/^0+(?=\d)/, '');
      if (!/^\d{1,6}$/.test(no)) return json(res, 400, { error: 'اكتب رقم الطلب من الفاتورة' });
      const o = openOrder(no);
      if (o.devices.length >= 5) return json(res, 409, { error: 'هذا الطلب مفعّل على 5 جوالات' });
      const d = { id: crypto.randomUUID(), sub: null, ackRing: 0, coming: false };
      o.devices.push(d); changed(o);
      return json(res, 200, { device: d.id });
    }
    if (p === '/api/subscribe' || p === '/api/ack' || p === '/api/coming' || p === '/api/phone') {
      const f = findDevice(b.device);
      if (!f) return json(res, 404, { error: 'انتهى الطلب' });
      if (p === '/api/subscribe') {
        if (!push.validSub(b.sub)) return json(res, 400, { error: 'اشتراك غير صالح' });
        f.d.sub = { endpoint: b.sub.endpoint, keys: { p256dh: b.sub.keys.p256dh, auth: b.sub.keys.auth } };
      } else if (p === '/api/phone') {
        if (f.o.status === 'done') return json(res, 409, { error: 'الطلب مُستلم' });
        const n = cleanPhone(b.phone);
        if (!n) return json(res, 400, { error: 'اكتب رقم جوال صحيح، مثل 05xxxxxxxx' });
        f.d.phone = n; f.d.waAuto = false;
      } else if (p === '/api/ack') {
        if (Number.isInteger(b.ring) && b.ring <= f.o.rings) f.d.ackRing = Math.max(f.d.ackRing, b.ring);
      } else if (f.o.status === 'ready') f.d.coming = true;
      changed(f.o);
      return json(res, 200, { ok: true });
    }
    if (p === '/api/staff/login') {
      if (!PIN_OK) return json(res, 503, { error: 'رمز الموظفين لم يُضبط بعد على Railway' });
      if (limited('l' + ipOf(q), 6, 5 * 60e3) || limited('l-all', 40, 5 * 60e3)) return json(res, 429, { error: 'محاولات كثيرة، انتظر 5 دقائق' });
      if (!same(String(b.pin ?? ''), PIN)) return json(res, 401, { error: 'الرمز غير صحيح' });
      const exp = String(Date.now() + 30 * 86400e3);
      return json(res, 200, { ok: true }, { 'set-cookie': `ring_staff=${exp}.${sign(exp)}; Path=${BASE}; Max-Age=2592000; HttpOnly; SameSite=Strict${PROD ? '; Secure' : ''}` });
    }
    if (p.startsWith('/api/staff/')) {
      if (!isStaff(q)) return json(res, 401, { error: 'سجّل الدخول' });
      if (p === '/api/staff/add') {
        const no = String(b.no ?? '').replace(/^0+(?=\d)/, '');
        if (!/^\d{1,6}$/.test(no)) return json(res, 400, { error: 'رقم غير صحيح' });
        changed(openOrder(no)); return json(res, 200, { ok: true });
      }
      const o = orders.get(b.id);
      if (!o) return json(res, 404, { error: 'الطلب غير موجود' });
      if (p === '/api/staff/ready') { if (o.status === 'done') return json(res, 409, { error: 'الطلب مُستلم' }); await ring(o); }
      else if (p === '/api/staff/done') { o.status = 'done'; o.doneAt = Date.now(); for (const d of o.devices) { delete d.phone; delete d.waAuto; delete d.waMsg; } changed(o); await pushAll(o, { title: 'بالعافية! 🧡', body: 'كيف كانت تجربتك في دونيرا؟ اضغط وشاركنا رأيك', quiet: true }); }
      else if (p === '/api/staff/wa') { if (o.status === 'ready') { o.waRing = o.rings; changed(o); } }
      else if (p === '/api/staff/undo') {
        if (active(o.no)) return json(res, 409, { error: 'يوجد طلب مفتوح بنفس الرقم' });
        o.status = o.rings ? 'ready' : 'waiting'; delete o.doneAt; changed(o);
      } else if (p === '/api/staff/remove') { orders.delete(o.id); save(); staffPing(); }
      else return json(res, 404, { error: 'غير موجود' });
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: 'غير موجود' });
  } catch (e) {
    if (e.message !== 'json' && e.message !== 'big') console.error(e);
    if (!res.headersSent) json(res, e.message === 'json' ? 400 : 500, { error: 'تعذر تنفيذ الطلب' });
  }
});
sweep();
server.listen(PORT, () => console.log(`ring on :${PORT}${BASE}/ · whatsapp ${wa.on ? 'auto' : 'manual'}`));
