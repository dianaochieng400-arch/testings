const admin = require('firebase-admin');
const crypto = require('crypto');
// Service account: from the Vercel variable FIREBASE_SERVICE_ACCOUNT, or from a file named api/service-account.json.
function loadAccount() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  return require('./service-account.json');
}
if (!admin.apps.length) {
  admin.initializeApp({ credential: admin.credential.cert(loadAccount()) });
}
const db = admin.firestore();
const DAYS = +(process.env.SUB_DAYS || 365);
exports.db = db;
exports.raw = req => new Promise((ok, no) => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); req.on('error', no); });
exports.hmac = (s, b) => crypto.createHmac('sha256', s).update(b).digest('hex');
exports.same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
// Tiers are fixed by the system: Plus (monthly), Pro (every 3 months), Go AI (yearly). The admin only sets the prices.
let _pc = { t: 0, v: null };
exports.pricing = async () => {
  if (_pc.v && Date.now() - _pc.t < 60000) return _pc.v;
  const d = (await db.collection('config').doc('pricing').get()).data() || {};
  const plans = [
    { tier: 'plus', months: 1, price: +d.plus || 4.99 },
    { tier: 'pro', months: 3, price: +d.pro || 500 },
    { tier: 'ai', months: 12, price: +d.ai || 49.99 },
  ];
  _pc = { t: Date.now(), v: { plans, testMode: d.testMode === true } };
  return _pc.v;
};
exports.testMode = async () => (await exports.pricing()).testMode;
// Wallet addresses are set by the admin (config/wallets). Invalid entries fall back to the defaults below.
const DEFW = { btc: 'bc1q8em9azr36645zy70k33s4csvk8hxn27znu9u4x', eth: '0x663B81b81cBddBFDa30433b2050e24c604b03629', usdt: 'TDFSL8PM64GPjnked4m98bQ3q6wCbsVfgT' };
const RE = { btc: /^(bc1[a-z0-9]{20,80}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/, eth: /^0x[0-9a-fA-F]{40}$/, usdt: /^T[1-9A-HJ-NP-Za-km-z]{33}$/ };
let _wc = { t: 0, v: null };
exports.wallets = async () => {
  if (_wc.v && Date.now() - _wc.t < 60000) return _wc.v;
  const d = (await db.collection('config').doc('wallets').get()).data() || {};
  const pick = (k, v) => RE[k].test(String(v || '').trim()) ? String(v).trim() : DEFW[k];
  const eth = pick('eth', d.eth);
  _wc = { t: Date.now(), v: { btc: pick('btc', d.btc), eth, bnb: RE.eth.test(String(d.bnb || '').trim()) ? String(d.bnb).trim() : eth, usdt: pick('usdt', d.usdt) } };
  return _wc.v;
};
exports.once = async key => {
  const r = db.collection('payments').doc(key);
  return db.runTransaction(async t => { if ((await t.get(r)).exists) return false; t.set(r, { at: Date.now() }); return true; });
};
// Extends the current plan instead of replacing it, so early renewals do not lose time.
// plus: paidUntil. pro: paidUntil and proUntil. ai: aiUntil only.
exports.grant = async (email, extra, days, tier) => {
  const ref = db.collection('subscribers').doc(String(email).toLowerCase()), cur = (await ref.get()).data() || {};
  const ms = (days || DAYS) * 864e5, now = Date.now(), data = { ...extra };
  if (tier === 'ai') data.aiUntil = Math.max(now, cur.aiUntil || 0) + ms;
  else { data.paid = true; data.paidUntil = Math.max(now, cur.paidUntil || 0) + ms; if (tier === 'pro') data.proUntil = Math.max(now, cur.proUntil || 0) + ms; }
  return ref.set(data, { merge: true });
};
exports.revoke = (email, tier) => db.collection('subscribers').doc(String(email).toLowerCase())
  .set(tier === 'ai' ? { aiUntil: 0 } : tier === 'pro' ? { paid: false, paidUntil: 0, proUntil: 0 } : { paid: false, paidUntil: 0 }, { merge: true });
