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
const PIN = E.STAFF_PIN || '';
const ADMIN = E.ADMIN_PIN || '';
const ADMIN_OK = /^\S{8,64}$/.test(ADMIN) && ADMIN !== PIN;
if (!ADMIN_OK) console.warn('ADMIN_PIN غير مضبوط (8 خانات فأكثر، ومختلف عن رمز الموظفين): لوحة الإعدادات مغلقة');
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

/* ---------- النادي ---------- */
const club = require('./club')(DATA, cleanPhone);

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
const custView = (o, d) => ({ no: o.no, status: o.status, rings: o.rings, coming: !!d.coming, push: !!d.sub, wa: !!d.phone, club: club.S().passport.on || club.S().plans.some((p) => p.on), reviewUrl: club.S().ring.reviewUrl, waLink: wa.on && o.status === 'waiting' && !d.phone ? wa.link(o.no, codeOf(d)) : null });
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
    try { d.waMsg = { id: await wa.send(d.phone, `طلبك رقم ${o.no} جاهز 🚀\n${club.S().ring.ready}`), ring: o.rings }; d.waFail = false; }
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
async function finish(o) {
  o.status = 'done'; o.doneAt = Date.now(); for (const d of o.devices) { delete d.phone; delete d.waAuto; delete d.waMsg; } changed(o);
  await pushAll(o, { title: 'بالعافية! 🧡', body: 'كيف كانت تجربتك في دونيرا؟ اضغط وشاركنا رأيك', quiet: true });
}
async function ring(o) {
  o.status = 'ready'; o.readyAt ||= Date.now(); o.rings++;
  for (const d of o.devices) d.coming = false;
  changed(o);
  await Promise.all([waAll(o), pushAll(o, { title: `طلبك رقم ${o.no} جاهز 🚀`, body: club.S().ring.ready, ring: o.rings })]);
  changed(o);
}

/* ---------- الحماية ---------- */
const hits = new Map();
function limited(key, max, ms) {
  if (hits.size > 50000 && !hits.has(key)) return true;
  const now = Date.now(); const h = (hits.get(key) || []).filter((t) => now - t < ms);
  if (h.length >= max) { hits.set(key, h); return true; }
  h.push(now); hits.set(key, h); return false;
}
setInterval(() => { const n = Date.now(); for (const [k, h] of hits) if (n - h[h.length - 1] > 3600e3) hits.delete(k); }, 60e3).unref();
const ipOf = (q) => (PROD && String(q.headers['x-forwarded-for'] || '').split(',')[0].trim()) || q.socket.remoteAddress;
const sign = (v) => crypto.createHmac('sha256', SECRET).update(v).digest('base64url');
const same = (a, b) => { const x = crypto.createHash('sha256').update(a).digest(), y = crypto.createHash('sha256').update(b).digest(); return crypto.timingSafeEqual(x, y); };
// تخمين الرموز: العنوان قابل للتزوير، فالحد الحقيقي عام على كل الأجهزة. والجهاز الذي سبق دخوله له حده الخاص حتى لا يقفله مهاجم
const fails = new Map(), DAY = 864e5;
const devSig = (kind, id) => sign(`dev|${kind}|${id}|${kind === 'admin' ? ADMIN : PIN}`);
function guard(kind, q) {
  const m = new RegExp(`(?:^|;\\s*)ring_dev_${kind}=([\\w-]{36})\\.([\\w-]+)`).exec(q.headers.cookie || ''), known = m && same(m[2], devSig(kind, m[1])) ? m[1] : null;
  const key = kind + '|' + (known || 'new'), now = Date.now(), t = (fails.get(key) || []).filter((x) => now - x < DAY); fails.set(key, t);
  const recent = t.filter((x) => now - x < 5 * 60e3).length;
  return { blocked: known ? recent >= 6 || t.length >= 40 : recent >= 20 || t.length >= 100 || limited(kind + ipOf(q), 6, 5 * 60e3), fail: () => t.push(now),
    cookie: () => { const id = known || crypto.randomUUID(); return `ring_dev_${kind}=${id}.${devSig(kind, id)}; Path=${BASE}; Max-Age=34560000; HttpOnly; SameSite=Strict${PROD ? '; Secure' : ''}`; } };
}
function isStaff(q) {
  if (!PIN_OK) return false;
  const m = /(?:^|;\s*)ring_staff=(\d+)\.([\w-]+)/.exec(q.headers.cookie || '');
  return !!m && +m[1] > Date.now() && same(m[2], sign(m[1]));
}

const adminSig = (exp) => crypto.createHmac('sha256', SECRET).update(`admin|${exp}|${ADMIN}`).digest('base64url');
function isAdmin(q) {
  if (!ADMIN_OK) return false;
  const m = /(?:^|;\s*)ring_admin=(\d+)\.([\w-]+)/.exec(q.headers.cookie || '');
  return !!m && +m[1] > Date.now() && same(m[2], adminSig(m[1]));
}
// مسارات النادي والإعدادات وواجهة الربط. ترجع true إذا عالجت الطلب
async function clubRoutes(q, res, p, u) {
  const GET = q.method === 'GET', need = (ok, code, msg) => { if (!ok) throw new club.Bad(code, msg); };
  const send = (body, code = 200) => { json(res, code, body); return true; };
  const body = async () => { need(q.method === 'POST', 405, 'استخدم POST'); need(String(q.headers['content-type']).startsWith('application/json'), 415, 'صيغة غير مدعومة'); return readBody(q); };
  if (p.startsWith('/api/club/')) {
    // كوكي من الخادم، لأن سفاري يمسح تخزين الصفحات التي لا تُزار لأيام
    const keep = (t) => res.setHeader('set-cookie', `dnr_club=${t}; Path=${BASE}; Max-Age=${t ? 34560000 : 0}; HttpOnly; SameSite=Strict${PROD ? '; Secure' : ''}`);
    if (GET && p === '/api/club/info') return send(club.publicInfo());
    if (p === '/api/club/join') { need(!limited('cj' + ipOf(q), 15, 10 * 60e3) && !limited('cj-all', 400, 3600e3), 429, 'محاولات كثيرة، انتظر قليلًا'); const r = club.join(await body()); keep(r.token); return send(r); }
    if (p === '/api/club/login') { need(!limited('cl' + ipOf(q), 30, 15 * 60e3) && !limited('cl-all', 600, 15 * 60e3), 429, 'محاولات كثيرة، انتظر قليلًا'); const r = club.login(await body()); keep(r.token); return send(r); }
    need(!limited('cm' + ipOf(q), 240, 60e3), 429, 'محاولات كثيرة، انتظر دقيقة');
    const mine = [q.headers['x-member'], /(?:^|;\s*)dnr_club=([\w-]+)/.exec(q.headers.cookie || '')?.[1]].filter(Boolean), tok = mine.find((t) => club.byToken(t));
    const m = tok && club.byToken(tok); need(m, 401, 'الجواز غير موجود على هذا الجوال');
    if (GET && p === '/api/club/me') { keep(tok); return send(club.view(m)); }
    if (p === '/api/club/pin') { club.changePin(m, (await body()).pin); return send(club.view(m)); }
    if (p === '/api/club/logout') { await body(); for (const t of mine) club.logout(m, t); keep(''); return send({ ok: true }); }
    if (p === '/api/club/delete') { await body(); club.remove(m); keep(''); return send({ ok: true }); }
  }
  if (p.startsWith('/api/cashier/')) {
    need(isStaff(q), 401, 'سجّل الدخول'); const b = await body(), by = 'الكاشير';
    if (p === '/api/cashier/register') return send(club.view(club.register(b), true));
    const m = club.find(b.q);
    if (p === '/api/cashier/find' && !cleanPhone(b.q)) club.verify(m); // مُسح الكود من جوال الزبون
    if (p === '/api/cashier/find') return send(club.view(m, true));
    if (p === '/api/cashier/recover') return send({ url: `https://www.donaira.com${BASE}/club#t=${club.recover(m)}` });
    const act = { '/api/cashier/stamp': () => club.stamp(m, b.key, by), '/api/cashier/reward': () => club.useReward(m, b.id, by), '/api/cashier/sell': () => club.sell(m, b.key, b.invoice, by), '/api/cashier/use': () => club.useSub(m, b.id, by), '/api/cashier/undo': () => club.undo(m) }[p];
    if (act) { act(); return send(club.view(m, true)); }
  }
  if (p === '/api/admin/login') {
    const b = await body(); need(ADMIN_OK, 503, 'رمز الإدارة ADMIN_PIN لم يُضبط بعد على Railway');
    const g = guard('admin', q); need(!g.blocked, 429, 'محاولات كثيرة، انتظر 5 دقائق');
    if (!same(String(b.pin ?? ''), ADMIN)) { g.fail(); need(false, 401, 'الرمز غير صحيح'); }
    const exp = String(Date.now() + 12 * 36e5); json(res, 200, { ok: true }, { 'set-cookie': [`ring_admin=${exp}.${adminSig(exp)}; Path=${BASE}; Max-Age=43200; HttpOnly; SameSite=Strict${PROD ? '; Secure' : ''}`, g.cookie()] }); return true;
  }
  if (p.startsWith('/api/admin/')) {
    need(isAdmin(q), 401, 'سجّل الدخول');
    const all = () => ({ settings: club.S(), stats: club.stats(), keys: club.keys(), whatsapp: wa.on });
    if (GET && p === '/api/admin/all') return send(all());
    if (GET && p === '/api/admin/people') return send({ people: club.people(), stats: club.stats(), sales: club.sales() });
    if (GET && p === '/api/admin/people.csv') { res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="donaira-customers.csv"', 'cache-control': 'no-store' }); res.end(club.peopleCsv()); return true; }
    if (GET && p === '/api/admin/ledger.csv') { res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="donaira-club.csv"', 'cache-control': 'no-store' }); res.end(club.csv()); return true; }
    const b = await body();
    if (p.startsWith('/api/admin/person')) {
      const m = club.find(b.code);
      if (p === '/api/admin/person/extend') club.extend(m, b.id, b.days);
      else if (p === '/api/admin/person/cancel') club.cancel(m, b.id, b.refund);
      else if (p === '/api/admin/person/delete') { club.remove(m); return send({ ok: true }); }
      else need(p === '/api/admin/person', 404, 'مسار غير موجود');
      return send(club.person(m));
    }
    if (p === '/api/admin/settings') { club.settings(b); return send(all()); }
    if (p === '/api/admin/key') return send({ key: club.addKey(b.name), ...all() });
    if (p === '/api/admin/key/delete') { club.dropKey(b.id); return send(all()); }
  }
  if (p.startsWith('/api/v1/')) {
    need(!limited('vf' + ipOf(q), 600, 60e3), 429, 'rate limit');
    const k = club.auth(q.headers.authorization); need(k, 401, 'مفتاح الربط غير صحيح'); const by = 'API: ' + k.name; let r;
    const ext = (b) => (b.external_id == null ? undefined : String(b.external_id).slice(0, 80));
    if (GET && p === '/api/v1/ping') return send({ ok: true, name: k.name });
    if (p === '/api/v1/orders') {
      const b = await body(), no = String(b.number ?? '').replace(/^0+(?=\d)/, ''); need(/^\d{1,6}$/.test(no), 400, 'number: من 1 إلى 6 أرقام');
      const items = Array.isArray(b.items) ? b.items.slice(0, 100).filter((i) => i && typeof i === 'object') : [];
      const m = b.member ? club.find(b.member) : null; const o = openOrder(no); changed(o); if (m) club.noteOrder(m, no, items, ext(b));
      return send({ number: no, status: o.status, qr_url: `https://www.donaira.com${BASE}/?n=${no}`, stamps: m ? club.stampItems(m, items, by, ext(b)) : [], member: m ? club.view(m) : null });
    }
    if ((r = /^\/api\/v1\/orders\/(\d{1,6})(?:\/(ready|done))?$/.exec(p))) {
      const o = active(r[1].replace(/^0+(?=\d)/, '')); need(o, 404, 'لا يوجد طلب مفتوح بهذا الرقم');
      if (r[2]) { await body(); await (r[2] === 'ready' ? ring(o) : finish(o)); }
      const s = staffView(o); return send({ number: o.no, status: o.status, linked_phones: s.devices, delivered: s.delivered, customer_coming: s.coming });
    }
    if ((r = /^\/api\/v1\/members\/([^/]{4,20})(?:\/(stamps|use|reward|subscriptions))?$/.exec(p))) {
      let id; try { id = decodeURIComponent(r[1]); } catch { need(false, 400, 'كود غير صحيح'); }
      const m = club.find(id); let out = {};
      if (r[2]) { const b = await body(), x = ext(b); need(x, 400, 'external_id مطلوب لمنع تكرار العملية');
        out = { stamps: () => club.stamp(m, b.key, by, x), use: () => club.useSub(m, b.subscription_id, by, x), reward: () => club.useReward(m, b.reward_id, by, x), subscriptions: () => club.sell(m, b.plan, b.invoice, by, x) }[r[2]](); }
      return send({ ...out, member: club.view(m) });
    }
    need(false, 404, 'مسار غير موجود');
  }
  return false;
}

const FILES = { '/': 'customer.html', '/staff': 'staff.html', '/club': 'club.html', '/cashier': 'cashier.html', '/admin': 'admin.html', '/api/docs': 'docs.html', '/app.css': 'app.css', '/sw.js': 'sw.js', '/qr.js': 'qr.js', '/ui.js': 'ui.js', '/icon.svg': 'icon.svg', '/icon-180.png': 'icon-180.png', '/icon-512.png': 'icon-512.png', '/logo-white.png': 'logo-white.png', '/logo-red.png': 'logo-red.png' };
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', json: 'application/json; charset=utf-8' };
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
  res.setHeader('content-security-policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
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
    if (await clubRoutes(q, res, p, u)) return;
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
      if (orders.size >= 3000 && !active(no)) return json(res, 503, { error: 'الخدمة مزدحمة، راجع الكاونتر' });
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
      const g = guard('staff', q); if (g.blocked) return json(res, 429, { error: 'محاولات كثيرة، انتظر 5 دقائق' });
      if (!same(String(b.pin ?? ''), PIN)) { g.fail(); return json(res, 401, { error: 'الرمز غير صحيح' }); }
      const exp = String(Date.now() + 30 * 86400e3);
      return json(res, 200, { ok: true }, { 'set-cookie': [`ring_staff=${exp}.${sign(exp)}; Path=${BASE}; Max-Age=2592000; HttpOnly; SameSite=Strict${PROD ? '; Secure' : ''}`, g.cookie()] });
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
      else if (p === '/api/staff/done') await finish(o);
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
    if (e instanceof club.Bad) return void (res.headersSent || json(res, e.code, { error: e.message }));
    if (e.message !== 'json' && e.message !== 'big') console.error(e);
    if (!res.headersSent) json(res, e.message === 'json' ? 400 : 500, { error: 'تعذر تنفيذ الطلب' });
  }
});
sweep();
server.listen(PORT, () => console.log(`ring on :${PORT}${BASE}/ · whatsapp ${wa.on ? 'auto' : 'manual'}`));
