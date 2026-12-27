// نادي دونيرا: الجواز والأختام، المكافآت، رصيد الاشتراك، الإعدادات، ومفاتيح الربط
'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const DEFAULTS = {
  passport: { on: false, until: '2027-02-06', perDay: 2, reward: 'صاروخ دجاج', rewardDays: 30, stamps: [
    { key: 'shami', name: 'الشام', item: 'شامي', icon: '🕌', skus: '575678,575679' }, { key: 'mexico', name: 'المكسيك', item: 'مكسيكية', icon: '🌵', skus: '' },
    { key: 'greece', name: 'اليونان', item: 'يونانية', icon: '🏛️', skus: '575684,575685' }, { key: 'istanbul', name: 'إسطنبول', item: 'اسطنبولي', icon: '🌉', skus: '' },
    { key: 'egypt', name: 'مصر', item: 'أم الدنيا', icon: '🐪', skus: '575682,575683' }] },
  plans: [{ key: 'rocket', on: false, name: 'اشتراك الصاروخ', item: 'صاروخ دجاج', count: 30, price: 300, days: 45, perDay: 1 }],
  ring: { ready: 'تفضل عند الكاونتر في دونيرا', reviewUrl: 'https://search.google.com/local/writereview?placeid=ChIJZ1RVmsHRwxURqVdRmdM_Nrw' },
};
class Bad extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const norm = (s) => String(s ?? '').replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
const DAY = 864e5, ADMIN = 'الإدارة';
// يوم العمل بتوقيت الرياض ويبدأ 5 فجراً، حتى لا ينقسم آخر الليل على يومين
const bizDay = (t = Date.now()) => new Date(t + 3 * 36e5 - 5 * 36e5).toISOString().slice(0, 10);
const riyadhEnd = (d) => Date.parse(d + 'T23:59:59+03:00') + 5 * 36e5;
const CODE = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

module.exports = function club(DIR, cleanPhone) {
  const FILE = path.join(DIR, 'club.json');
  let db = { members: [], ledger: [], keys: [], settings: DEFAULTS };
  if (fs.existsSync(FILE)) db = JSON.parse(fs.readFileSync(FILE, 'utf8')); // ملف تالف يوقف التشغيل بدل أن يمسح الأرصدة
  for (const m of db.members) if (!m.tokens) { m.tokens = m.token ? [m.token] : []; delete m.token; }
  const issue = (m) => { const t = crypto.randomBytes(24).toString('base64url'); m.tokens = [...m.tokens, sha(t)].slice(-5); return t; };
  const pinHash = (pin, salt) => crypto.scryptSync(pin, salt, 32).toString('hex');
  const latin = (v) => String(v ?? '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c));
  function setPin(m, pin) {
    pin = latin(pin); if (!/^\d{4}$/.test(pin)) throw new Bad(400, 'الرمز السري 4 أرقام');
    if (/^(\d)\1{3}$/.test(pin) || pin === '1234' || pin === '4321') throw new Bad(400, 'اختر رمزًا أصعب من هذا');
    const salt = crypto.randomBytes(16).toString('hex'); m.pin = { salt, hash: pinHash(pin, salt) };
  }
  const tries = new Map(); // رقم الجوال -> أوقات المحاولات الخاطئة
  function commit() { // كتابة فورية لأنها أرصدة
    const s = JSON.stringify(db), fd = fs.openSync(FILE + '.tmp', 'w', 0o600);
    fs.writeSync(fd, s); fs.fsyncSync(fd); fs.closeSync(fd); fs.renameSync(FILE + '.tmp', FILE);
    const b = path.join(DIR, `club-${bizDay()}.bak.json`);
    if (!fs.existsSync(b)) { fs.writeFileSync(b, s, { mode: 0o600 }); fs.readdirSync(DIR).filter((f) => f.endsWith('.bak.json')).sort().slice(0, -14).forEach((f) => fs.unlinkSync(path.join(DIR, f))); }
  }
  const S = () => db.settings;
  const liveSubs = (m) => m.subs.filter((s) => !s.cancelled && s.used < s.total && s.exp > Date.now());
  const liveRewards = (m) => m.rewards.filter((r) => !r.usedAt && r.exp > Date.now());
  const view = (m, staff) => ({
    code: m.code, name: m.name, round: m.round, passportOn: S().passport.on, until: S().passport.until, reward: S().passport.reward,
    stamps: S().passport.stamps.map((s) => ({ key: s.key, name: s.name, item: s.item, icon: s.icon, at: m.stamps[s.key] || null })),
    rewards: liveRewards(m).map((r) => ({ id: r.id, name: r.name, exp: r.exp })),
    subs: liveSubs(m).map((s) => ({ id: s.id, name: s.name, item: s.item, left: s.total - s.used, total: s.total, exp: s.exp, today: Math.max(0, s.perDay - uses(m, s.id)) })),
    history: db.ledger.filter((l) => l.m === m.id && !l.undone).slice(-15).reverse().map((l) => ({ t: l.t, text: l.text, ...(staff ? { id: l.id, by: l.by } : {}) })),
    ...(staff ? { phone: m.phone, plans: S().plans.filter((p) => p.on).map(({ key, name, count, price, days }) => ({ key, name, count, price, days })), undo: undoable(m)?.id || null, verified: !!m.verified, hasPin: !!m.pin } : { hasPin: !!m.pin, plans: S().plans.filter((p) => p.on).map(({ name, item, count, price, days, perDay }) => ({ name, item, count, price, days, perDay })) }),
  });
  const uses = (m, sid) => db.ledger.filter((l) => l.m === m.id && l.type === 'use' && l.sid === sid && !l.undone && bizDay(l.t) === bizDay()).length;
  function undoable(m) { const l = db.ledger.findLast((x) => x.m === m.id && !x.undone); return l?.before && l.by !== ADMIN && Date.now() - l.t < 10 * 60e3 ? l : null; }
  function op(m, type, by, text, extra, fn) {
    if (extra.ext) { const old = db.ledger.find((l) => l.ext === extra.ext && l.by === by); if (old) { if (old.m !== m.id || old.type !== type) throw new Bad(409, 'external_id مستخدم لعملية أخرى'); return { repeated: true }; } }
    const before = JSON.stringify({ stamps: m.stamps, rewards: m.rewards, subs: m.subs, round: m.round });
    fn();
    db.ledger.push({ id: crypto.randomUUID(), t: Date.now(), m: m.id, type, by, text, before, ...extra });
    for (const l of db.ledger.slice(0, -300)) if (l.before) delete l.before;
    commit(); return { repeated: false };
  }
  const api = {
    Bad, S, view,
    publicInfo: () => ({ passport: { on: S().passport.on, until: S().passport.until, reward: S().passport.reward, stamps: S().passport.stamps.map(({ name, item, icon }) => ({ name, item, icon })) }, plans: S().plans.filter((p) => p.on).map(({ name, item, count, price, days, perDay }) => ({ name, item, count, price, days, perDay })) }),
    join({ name, phone, pin, consent, marketing }) {
      if (!S().passport.on && !S().plans.some((p) => p.on)) throw new Bad(403, 'النادي لم يُفتح بعد، ترقبنا');
      name = String(name ?? '').trim().slice(0, 40); phone = cleanPhone(phone);
      if (name.length < 2) throw new Bad(400, 'اكتب اسمك');
      if (!phone) throw new Bad(400, 'اكتب رقم جوال صحيح، مثل 05xxxxxxxx');
      if (consent !== true) throw new Bad(400, 'نحتاج موافقتك على حفظ الاسم والرقم');
      if (db.members.some((m) => m.phone === phone)) throw new Bad(409, 'هذا الرقم له جواز. سجّل دخولك برمزك السري');
      let code; do code = Array.from({ length: 6 }, () => CODE[crypto.randomInt(CODE.length)]).join(''); while (db.members.some((m) => m.code === code));
      const m = { id: crypto.randomUUID(), code, name, phone, tokens: [], marketing: marketing === true, createdAt: Date.now(), round: 1, stamps: {}, rewards: [], subs: [] };
      setPin(m, pin); const token = issue(m); db.members.push(m); commit(); return { token, member: view(m) };
    },
    // تسجيل سريع من الكاشير: الزبون يختار رمزه السري لاحقاً من جواله
    register({ name, phone, consent }) {
      name = String(name ?? '').trim().slice(0, 40); phone = cleanPhone(phone);
      if (name.length < 2) throw new Bad(400, 'اكتب اسم الزبون');
      if (!phone) throw new Bad(400, 'اكتب رقم جوال صحيح، مثل 05xxxxxxxx');
      if (consent !== true) throw new Bad(400, 'خذ موافقة الزبون على حفظ اسمه ورقمه');
      if (db.members.some((m) => m.phone === phone)) throw new Bad(409, 'الرقم مسجل من قبل');
      let code; do code = Array.from({ length: 6 }, () => CODE[crypto.randomInt(CODE.length)]).join(''); while (db.members.some((m) => m.code === code));
      const m = { id: crypto.randomUUID(), code, name, phone, tokens: [], verified: true, marketing: false, createdAt: Date.now(), round: 1, stamps: {}, rewards: [], subs: [] };
      db.members.push(m); commit(); return m;
    },
    people() {
      const last = new Map(); for (const l of db.ledger) if (!l.undone) last.set(l.m, l.t);
      return db.members.map((m) => ({ code: m.code, name: m.name, phone: m.phone, createdAt: m.createdAt, last: Math.max(last.get(m.id) || 0, m.orders?.at(-1)?.t || 0) || null, stamps: S().passport.stamps.filter((s) => m.stamps[s.key]).length, stampsOf: S().passport.stamps.length, rewards: liveRewards(m).length, orders: m.orders?.length || 0,
        subs: liveSubs(m).map((s) => ({ name: s.name, left: s.total - s.used, total: s.total, exp: s.exp })), ended: m.subs.length - liveSubs(m).length })).sort((a, b) => (b.last || b.createdAt) - (a.last || a.createdAt));
    },
    person(m) {
      return { ...view(m, true), createdAt: m.createdAt, marketing: m.marketing, hasPin: !!m.pin,
        allSubs: m.subs.map((s) => ({ id: s.id, name: s.name, item: s.item, price: s.price, total: s.total, used: s.used, left: s.total - s.used, at: s.at, exp: s.exp, state: s.cancelled ? 'cancelled' : s.used >= s.total ? 'used' : s.exp <= Date.now() ? 'expired' : 'live', invoice: db.ledger.find((l) => l.type === 'sell' && l.sid === s.id)?.invoice || null })).reverse(),
        orders: (m.orders || []).slice().reverse(), history: db.ledger.filter((l) => l.m === m.id).reverse().map((l) => ({ t: l.t, text: l.text, by: l.by, undone: !!l.undone })) };
    },
    noteOrder(m, no, items, ext) {
      m.orders ||= []; if (ext && m.orders.some((o) => o.ext === ext)) return;
      m.orders.push({ t: Date.now(), no, ext, items: items.map((i) => ({ name: String(i.name ?? i.sku ?? '').slice(0, 60), qty: Number(i.qty) > 0 ? Number(i.qty) : 1 })).filter((i) => i.name) }); m.orders = m.orders.slice(-200); commit();
    },
    extend(m, id, days) {
      const s = m.subs.find((x) => x.id === id && !x.cancelled); days = Number(days); if (!s) throw new Bad(404, 'الاشتراك غير موجود');
      if (!Number.isInteger(days) || days < 1 || days > 365) throw new Bad(400, 'عدد الأيام من 1 إلى 365');
      return op(m, 'extend', ADMIN, `تمديد ${s.name}: ${days} يوم`, {}, () => { s.exp = Math.max(s.exp, Date.now()) + days * DAY; });
    },
    cancel(m, id, refund) {
      const s = liveSubs(m).find((x) => x.id === id) || m.subs.find((x) => x.id === id && !x.cancelled && x.used < x.total); refund = Number(refund);
      if (!s) throw new Bad(404, 'الاشتراك غير موجود أو منتهٍ'); if (!Number.isFinite(refund) || refund < 0 || refund > s.price) throw new Bad(400, `المبلغ المرتجع من 0 إلى ${s.price}`);
      return op(m, 'cancel', ADMIN, `إلغاء ${s.name}، باقي ${s.total - s.used}، مرتجع ${refund} ريال`, { price: -refund }, () => { s.cancelled = Date.now(); });
    },
    peopleCsv() {
      const q = (v) => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }, d = (t) => (t ? new Date(t + 3 * 36e5).toISOString().slice(0, 10) : '');
      return '\ufeff' + [['الاسم', 'الجوال', 'كود الجواز', 'الاشتراك', 'الباقي', 'من أصل', 'ينتهي', 'الأختام', 'مكافآت', 'آخر زيارة', 'تاريخ التسجيل', 'يقبل العروض'], ...api.people().flatMap((p) => (p.subs.length ? p.subs : [{}]).map((s) => [p.name, p.phone, p.code, s.name, s.left, s.total, d(s.exp), `${p.stamps} من ${p.stampsOf}`, p.rewards, d(p.last), d(p.createdAt), db.members.find((m) => m.code === p.code).marketing ? 'نعم' : 'لا']))].map((r) => r.map(q).join(',')).join('\r\n');
    },
    login({ phone, pin }) {
      phone = cleanPhone(phone); if (!phone) throw new Bad(400, 'اكتب رقم جوال صحيح، مثل 05xxxxxxxx');
      const now = Date.now(), t = (tries.get(phone) || []).filter((x) => now - x < DAY), m = db.members.find((x) => x.phone === phone);
      if (t.length >= 10) throw new Bad(429, 'أقفلنا الدخول بهذا الرقم 24 ساعة. راجع الكاشير ليفتحه لك');
      if (t.filter((x) => now - x < 15 * 60e3).length >= 5) throw new Bad(429, 'محاولات كثيرة. انتظر 15 دقيقة أو راجع الكاشير');
      const h = Buffer.from(pinHash(latin(pin), m?.pin?.salt || 'x'), 'hex'), ok = m?.pin && crypto.timingSafeEqual(h, Buffer.from(m.pin.hash, 'hex'));
      if (!ok) { if (tries.size > 5000) for (const k of tries.keys()) if (!db.members.some((x) => x.phone === k)) tries.delete(k); /* لا نمسح أقفال الزبائن */ tries.set(phone, [...t, now]); throw new Bad(401, 'الرقم أو الرمز السري غير صحيح. نسيته؟ راجع الكاشير'); }
      tries.delete(phone); const token = issue(m); commit(); return { token, member: view(m) };
    },
    changePin(m, pin) { setPin(m, pin); commit(); },
    logout(m, t) { m.tokens = m.tokens.filter((x) => x !== sha(t)); commit(); },
    byToken(t) { const h = typeof t === 'string' && t ? sha(t) : null; return (h && db.members.find((m) => m.tokens.includes(h))) || null; },
    find(q) {
      const c = String(q ?? '').trim().toUpperCase().replace(/^DNR:/, '').replace(/^.*\/CASHIER#/, ''); const p = cleanPhone(q);
      const m = db.members.find((x) => x.code === c) || (p && db.members.find((x) => x.phone === p));
      if (!m) throw new Bad(404, 'ما لقينا جوازًا بهذا الكود أو الرقم'); return m;
    },
    // من سجّل برقم غيره لا يملك إثباتاً: لا بيع قبل أن يُمسح الكود من جوال الزبون أو يُستعاد أمام الكاشير
    verify(m) { if (!m.verified) { m.verified = true; commit(); } },
    recover(m) { m.verified = true; m.tokens = []; delete m.pin; tries.delete(m.phone); const token = issue(m); commit(); return token; },
    remove(m) {
      if (liveSubs(m).length || liveRewards(m).length) throw new Bad(409, 'عندك رصيد أو مكافأة. استخدمها أولًا أو راجع الكاشير');
      db.members = db.members.filter((x) => x !== m); for (const l of db.ledger) if (l.m === m.id) delete l.before; commit();
    },
    stamp(m, key, by, ext) {
      const P = S().passport, s = P.stamps.find((x) => x.key === key);
      if (!s) throw new Bad(400, 'ختم غير معروف');
      if (ext && db.ledger.some((l) => l.ext === ext && l.by === by)) return op(m, 'stamp', by, '', { ext }, () => {});
      if (!P.on) throw new Bad(403, 'الجواز مقفل من الإعدادات');
      if (Date.now() > riyadhEnd(P.until)) throw new Bad(403, 'انتهت مدة الجواز');
      if (m.stamps[key]) throw new Bad(409, `ختم ${s.name} موجود`);
      if (db.ledger.filter((l) => l.m === m.id && l.type === 'stamp' && !l.undone && bizDay(l.t) === bizDay()).length >= P.perDay) throw new Bad(409, `الحد ${P.perDay} أختام في اليوم`);
      return op(m, 'stamp', by, `ختم ${s.name} ${s.icon}`, { ext }, () => {
        m.stamps[key] = Date.now();
        if (P.stamps.every((x) => m.stamps[x.key])) { m.rewards.push({ id: crypto.randomUUID(), name: P.reward, at: Date.now(), exp: Date.now() + P.rewardDays * DAY }); m.stamps = {}; m.round++; }
      });
    },
    // يطابق أصناف الفاتورة مع الأختام: برقم الصنف أولاً، ثم باسمه
    stampItems(m, items, by, ext) {
      const out = [];
      for (const s of S().passport.stamps) {
        const skus = s.skus.split(',').map((x) => x.trim()).filter(Boolean);
        if (!items.some((i) => (i.sku && skus.includes(String(i.sku))) || (i.name && norm(i.name).includes(norm(s.item))))) continue;
        try { api.stamp(m, s.key, by, ext ? `${ext}#${s.key}` : undefined); out.push({ stamp: s.key, ok: true }); } catch (e) { if (!(e instanceof Bad)) throw e; out.push({ stamp: s.key, ok: false, reason: e.message }); }
      }
      return out;
    },
    useReward(m, id, by, ext) {
      if (ext && db.ledger.some((l) => l.ext === ext && l.by === by)) return op(m, 'reward', by, '', { ext }, () => {});
      const r = id ? liveRewards(m).find((x) => x.id === id) : liveRewards(m)[0]; if (!r) throw new Bad(409, 'لا توجد مكافأة صالحة');
      return op(m, 'reward', by, `استلم مكافأة: ${r.name}`, { ext }, () => { r.usedAt = Date.now(); });
    },
    sell(m, key, invoice, by, ext) {
      if (ext && db.ledger.some((l) => l.ext === ext && l.by === by)) return op(m, 'sell', by, '', { ext }, () => {});
      const p = S().plans.find((x) => x.key === key && x.on); if (!p) throw new Bad(403, 'هذا الاشتراك غير مفعّل');
      if (!m.verified) throw new Bad(409, 'امسح الكود من جوال الزبون أولًا، أو افتح له الجواز بكود الاستعادة');
      invoice = String(invoice ?? '').trim().slice(0, 40); if (!invoice) throw new Bad(400, 'اكتب رقم فاتورة الاشتراك');
      if (db.ledger.some((l) => l.type === 'sell' && l.invoice === invoice && !l.undone)) throw new Bad(409, 'رقم الفاتورة مستخدم لاشتراك آخر');
      const sid = crypto.randomUUID();
      return op(m, 'sell', by, `${p.name}: ${p.count} × ${p.item}`, { ext, invoice, price: p.price, sid }, () => m.subs.push({ id: sid, name: p.name, item: p.item, total: p.count, used: 0, perDay: p.perDay, price: p.price, at: Date.now(), exp: Date.now() + p.days * DAY }));
    },
    useSub(m, id, by, ext) {
      if (ext && db.ledger.some((l) => l.ext === ext && l.by === by)) return op(m, 'use', by, '', { ext }, () => {});
      const L = liveSubs(m).sort((a, b) => a.exp - b.exp), s = id ? L.find((x) => x.id === id) : L[0]; if (!s) throw new Bad(409, 'لا يوجد رصيد صالح');
      if (uses(m, s.id) >= s.perDay) throw new Bad(409, 'استلم نصيبه اليوم');
      return op(m, 'use', by, `استلم ${s.item}، باقي ${s.total - s.used - 1}`, { ext, sid: s.id }, () => { s.used++; });
    },
    undo(m) {
      const l = undoable(m); if (!l) throw new Bad(409, 'التراجع متاح لآخر عملية خلال 10 دقائق');
      Object.assign(m, JSON.parse(l.before)); l.undone = Date.now(); delete l.before; commit();
    },
    settings(n) {
      const str = (v, max, what) => { v = String(v ?? '').trim(); if (!v || v.length > max) throw new Bad(400, `راجع: ${what}`); return v; };
      const int = (v, a, b, what) => { v = Number(v); if (!Number.isInteger(v) || v < a || v > b) throw new Bad(400, `${what}: من ${a} إلى ${b}`); return v; };
      const p = n?.passport ?? {}, old = S();
      if (!/^\d{4}-\d\d-\d\d$/.test(p.until) || Number.isNaN(Date.parse(p.until))) throw new Bad(400, 'راجع: تاريخ انتهاء الجواز');
      if (!Array.isArray(p.stamps) || p.stamps.length < 2 || p.stamps.length > 10) throw new Bad(400, 'الأختام من 2 إلى 10');
      if (!Array.isArray(n.plans) || n.plans.length > 6) throw new Bad(400, 'الاشتراكات حتى 6');
      const key = (v) => (/^[a-z0-9]{2,20}$/.test(v) ? v : 'k' + crypto.randomBytes(5).toString('hex'));
      const url = str(n.ring?.reviewUrl, 400, 'رابط التقييم'); if (!/^https:\/\//.test(url)) throw new Bad(400, 'رابط التقييم يبدأ بـ https');
      const next = {
        passport: { on: p.on === true, until: p.until, perDay: int(p.perDay, 1, 10, 'الأختام في اليوم'), reward: str(p.reward, 60, 'المكافأة'), rewardDays: int(p.rewardDays, 1, 365, 'صلاحية المكافأة'),
          stamps: p.stamps.map((s) => ({ key: key(s.key), name: str(s.name, 24, 'اسم الختم'), item: str(s.item, 40, 'صنف الختم'), icon: str(s.icon, 8, 'رمز الختم'), skus: String(s.skus ?? '').replace(/[^\w,-]/g, '').slice(0, 200) })) },
        plans: n.plans.map((x) => ({ key: key(x.key), on: x.on === true, name: str(x.name, 40, 'اسم الاشتراك'), item: str(x.item, 40, 'صنف الاشتراك'), count: int(x.count, 1, 500, 'عدد الحبات'), price: int(x.price, 1, 20000, 'السعر'), days: int(x.days, 1, 730, 'مدة الاشتراك'), perDay: int(x.perDay, 1, 50, 'الحد اليومي') })),
        ring: { ready: str(n.ring?.ready, 120, 'رسالة الجاهز'), reviewUrl: url },
      };
      for (const L of [next.passport.stamps, next.plans]) if (new Set(L.map((x) => x.key)).size !== L.length) throw new Bad(400, 'عنصر مكرر');
      db.settings = next; commit(); return old && next;
    },
    sales() {
      const who = new Map(db.members.map((m) => [m.id, m]));
      return db.ledger.filter((l) => l.type === 'sell').slice(-100).reverse().map((l) => { const m = who.get(l.m); return { t: l.t, name: m?.name || 'محذوف', code: m?.code || null, invoice: l.invoice, price: l.price, by: l.by, state: l.undone ? 'undone' : m?.subs.find((s) => s.id === l.sid)?.cancelled ? 'cancelled' : 'ok' }; });
    },
    stats() {
      const L = db.ledger.filter((l) => !l.undone), subs = db.members.flatMap((m) => liveSubs(m));
      const per = new Map(); for (const l of L) if (l.type === 'stamp') per.set(l.m, (per.get(l.m) || 0) + 1);
      return { members: db.members.length, stamped: per.size, second: [...per.values()].filter((n) => n > 1).length, rewardsUsed: L.filter((l) => l.type === 'reward').length, sold: L.filter((l) => l.type === 'sell').length, soldSar: L.reduce((a, l) => a + (l.type === 'sell' || l.type === 'cancel' ? l.price : 0), 0),
        owed: subs.reduce((a, s) => a + s.total - s.used, 0), owedSar: Math.round(subs.reduce((a, s) => a + (s.price * (s.total - s.used)) / s.total, 0)) };
    },
    csv() {
      const names = new Map(db.members.map((m) => [m.id, m.code]));
      const q = (v) => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
      return '\ufeff' + [['التاريخ', 'الجواز', 'العملية', 'الفاتورة', 'المبلغ', 'بواسطة', 'ملغاة'], ...db.ledger.map((l) => [new Date(l.t + 3 * 36e5).toISOString().slice(0, 16).replace('T', ' '), names.get(l.m) || 'محذوف', l.text, l.invoice, l.price, l.by, l.undone ? 'نعم' : ''])].map((r) => r.map(q).join(',')).join('\r\n');
    },
    keys: () => db.keys.map(({ id, name, last4, createdAt, usedAt }) => ({ id, name, last4, createdAt, usedAt })),
    addKey(name) { name = String(name ?? '').trim().slice(0, 40); if (!name) throw new Bad(400, 'اكتب اسم الجهاز أو النظام'); if (db.keys.length >= 10) throw new Bad(400, 'الحد 10 مفاتيح'); const k = 'dnr_' + crypto.randomBytes(24).toString('base64url'); db.keys.push({ id: crypto.randomUUID(), name, hash: sha(k), last4: k.slice(-4), createdAt: Date.now() }); commit(); return k; },
    dropKey(id) { db.keys = db.keys.filter((k) => k.id !== id); commit(); },
    auth(h) { const k = /^Bearer (dnr_[\w-]{20,})$/.exec(h || '')?.[1]; const r = k && db.keys.find((x) => x.hash === sha(k)); if (r) r.usedAt = Date.now(); return r || null; },
  };
  return api;
};
