// واتساب الرسمي (Cloud API من Meta). يعمل فقط إذا ضُبطت المتغيرات كلها.
'use strict';
const crypto = require('node:crypto');
const E = process.env;
const cfg = { token: E.WA_TOKEN, phoneId: E.WA_PHONE_ID, number: (E.WA_NUMBER || '').replace(/\D/g, ''), secret: E.WA_APP_SECRET, verify: E.WA_VERIFY_TOKEN };
const on = Object.values(cfg).every(Boolean);
const API = (E.WA_API_BASE || 'https://graph.facebook.com/v23.0').replace(/\/$/, '');
const link = (no, code) => `https://wa.me/${cfg.number}?text=${encodeURIComponent(`نبهني لما يجهز طلبي رقم ${no} 🚀 (رمز ${code})`)}`;
function signed(raw, header) {
  const a = Buffer.from('sha256=' + crypto.createHmac('sha256', cfg.secret).update(raw).digest('hex')), b = Buffer.from(String(header || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
async function send(to, body) {
  const r = await fetch(`${API}/${cfg.phoneId}/messages`, { method: 'POST', signal: AbortSignal.timeout(10e3), headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`wa ${r.status} code ${j.error?.code ?? '?'}`);
  return j.messages?.[0]?.id;
}
// يستخرج من إشعار Meta رسائل الزبائن وحالات التسليم لرقمنا فقط
function parse(b) {
  const msgs = [], delivered = [];
  for (const e of b?.entry || []) for (const c of e?.changes || []) {
    const v = c?.value; if (c?.field !== 'messages' || v?.metadata?.phone_number_id !== cfg.phoneId) continue;
    for (const m of v.messages || []) if (m.type === 'text' && /^\d{8,15}$/.test(m.from)) msgs.push({ id: m.id, from: m.from, text: String(m.text?.body || '') });
    for (const s of v.statuses || []) if (s.status === 'delivered' || s.status === 'read') delivered.push(s.id);
  }
  return { msgs, delivered };
}
module.exports = { on, cfg, link, signed, send, parse };
