// Automatic crypto payment check. The browser calls this with the user's Firebase sign-in token.
//   action "order":  creates an order with an exact, unique amount at the live price
//   action "verify": looks for that exact payment on the blockchain and, if found, unlocks the account
// Coins: btc, eth, bnb, usdt (Tron), usdce (USDC on Ethereum), usdcb (USDC on BNB Smart Chain)
const L = require('./_lib');
const admin = require('firebase-admin');
const USDT_C = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const TOKENS = {
  usdce: { chain: 'eth', contract: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', dec: 6 },
  usdcb: { chain: 'bnb', contract: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', dec: 18 },
};
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const RPC = { eth: process.env.ETH_RPC || 'https://ethereum-rpc.publicnode.com', bnb: process.env.BSC_RPC || 'https://bsc-rpc.publicnode.com' };
const CONF = { eth: 3, bnb: 5 };
let ADDR = {};
const j = async (u, o) => { const r = await fetch(u, o); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); };
const rpc = (c, m, p) => j(RPC[c], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: m, params: p }) }).then(x => x.result);
let pc = { t: 0, v: null };
async function rates() {
  if (pc.v && Date.now() - pc.t < 60000) return pc.v;
  let v;
  try {
    const d = await j('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,binancecoin&vs_currencies=usd');
    v = { btc: d.bitcoin.usd, eth: d.ethereum.usd, bnb: d.binancecoin.usd };
  } catch (e) {
    const f = async s => +(await j('https://api.binance.com/api/v3/ticker/price?symbol=' + s)).price;
    v = { btc: await f('BTCUSDT'), eth: await f('ETHUSDT'), bnb: await f('BNBUSDT') };
  }
  pc = { t: Date.now(), v };
  return v;
}
const stable = c => c === 'usdt' || !!TOKENS[c];
async function makeOrder(uid, email, coin, plan) {
  const id = plan.tier + ':' + plan.months, ref = L.db.collection('orders').doc(uid), cur = (await ref.get()).data();
  if (cur && cur.status === 'open' && cur.coin === coin && cur.plan === id && cur.price === plan.price && cur.expires > Date.now()) return cur;
  let units, text, rate = 1;
  if (stable(coin)) {
    const micro = Math.round(plan.price * 1e6) + (1 + Math.floor(Math.random() * 999)) * 100;
    units = TOKENS[coin] && TOKENS[coin].dec === 18 ? (BigInt(micro) * 10n ** 12n).toString() : micro;
    text = (micro / 1e6).toFixed(4) + ' ' + (coin === 'usdt' ? 'USDT' : 'USDC');
  } else {
    rate = (await rates())[coin];
    const dust = 1 + Math.floor(Math.random() * (coin === 'btc' ? 99 : 999));
    const a8 = Math.round(plan.price / rate * 1e8) + dust;
    units = coin === 'btc' ? a8 : (BigInt(a8) * 10n ** 10n).toString();
    text = (a8 / 1e8).toFixed(8) + ' ' + coin.toUpperCase();
  }
  const o = { coin, plan: id, tier: plan.tier, price: plan.price, days: Math.round(plan.months * 30.4375), email: String(email).toLowerCase(),
    units: String(units), text, rate, address: ADDR[coin], status: 'open', created: Date.now(), expires: Date.now() + (stable(coin) ? 864e5 : 18e5) };
  await ref.set(o);
  return o;
}
async function finish(uid, o, txid) {
  const pr = L.db.collection('payments').doc(o.coin + '_' + txid);
  await L.db.runTransaction(async t => { if ((await t.get(pr)).exists) throw new Error('used'); t.set(pr, { uid, email: o.email, at: Date.now() }); });
  await L.grant(o.email, { via: o.coin, tx: txid, plan: o.plan }, o.days || 365, o.tier);
  await L.db.collection('orders').doc(uid).update({ status: 'paid', tx: txid });
}
async function checkBtc(o, tx) {
  const list = tx ? [await j('https://blockstream.info/api/tx/' + tx)] : await j('https://blockstream.info/api/address/' + ADDR.btc + '/txs');
  for (const t of list) {
    if (!t.status || !t.status.confirmed || t.status.block_time * 1000 < o.created - 3e5) continue;
    if (t.vout.some(v => v.scriptpubkey_address === ADDR.btc && String(v.value) === o.units)) return t.txid;
  }
  return null;
}
async function checkEvm(o, tx) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(tx || '')) return null;
  const c = o.coin, t = await rpc(c, 'eth_getTransactionByHash', [tx]);
  if (!t || !t.blockNumber || String(t.to).toLowerCase() !== ADDR[c].toLowerCase()) return null;
  if (BigInt(t.value) !== BigInt(o.units)) return null;
  const rc = await rpc(c, 'eth_getTransactionReceipt', [tx]);
  if (!rc || rc.status !== '0x1') return null;
  const head = parseInt(await rpc(c, 'eth_blockNumber', []), 16);
  if (head - parseInt(t.blockNumber, 16) + 1 < CONF[c]) return null;
  const b = await rpc(c, 'eth_getBlockByNumber', [t.blockNumber, false]);
  if (parseInt(b.timestamp, 16) * 1000 < o.created - 3e5) return null;
  return tx.toLowerCase();
}
// USDC is a token: the payment is a Transfer event in the transaction receipt
async function checkToken(o, tx) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(tx || '')) return null;
  const T = TOKENS[o.coin], c = T.chain, rc = await rpc(c, 'eth_getTransactionReceipt', [tx]);
  if (!rc || rc.status !== '0x1') return null;
  const to = '0x' + '0'.repeat(24) + ADDR[o.coin].toLowerCase().slice(2);
  const hit = (rc.logs || []).find(l => String(l.address).toLowerCase() === T.contract && l.topics && l.topics[0] === TRANSFER
    && String(l.topics[2]).toLowerCase() === to && BigInt(l.data) === BigInt(o.units));
  if (!hit) return null;
  const head = parseInt(await rpc(c, 'eth_blockNumber', []), 16);
  if (head - parseInt(rc.blockNumber, 16) + 1 < CONF[c]) return null;
  const b = await rpc(c, 'eth_getBlockByNumber', [rc.blockNumber, false]);
  if (parseInt(b.timestamp, 16) * 1000 < o.created - 3e5) return null;
  return tx.toLowerCase();
}
async function checkUsdt(o) {
  const h = process.env.TRONGRID_KEY ? { 'TRON-PRO-API-KEY': process.env.TRONGRID_KEY } : {};
  const d = await j('https://api.trongrid.io/v1/accounts/' + ADDR.usdt + '/transactions/trc20?only_to=true&limit=50&contract_address=' + USDT_C, { headers: h });
  for (const t of d.data || []) if (t.to === ADDR.usdt && String(t.value) === o.units && t.block_timestamp >= o.created - 3e5) return t.transaction_id;
  return null;
}
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(200).send('Payment API is live. It accepts POST requests only.');
  try {
    const u = await admin.auth().verifyIdToken((req.headers.authorization || '').replace('Bearer ', ''));
    const { action, coin, txid, plan: pid } = req.body || {};
    if (!['btc', 'eth', 'bnb', 'usdt', 'usdce', 'usdcb'].includes(coin)) return res.status(400).json({ error: 'Unknown coin.' });
    const w = await L.wallets();
    ADDR = { ...w, usdce: w.eth, usdcb: w.bnb };
    if (action === 'order') {
      const P = await L.pricing(), [tier, m] = String(pid || '').split(':'), plan = P.plans.find(x => x.tier === tier && x.months === +m);
      if (!plan) return res.status(400).json({ error: 'Unknown plan.' });
      const o = await makeOrder(u.uid, u.email, coin, plan);
      return res.json({ address: o.address, text: o.text, rate: o.rate, usd: o.price, expires: o.expires, needTx: coin !== 'usdt' && coin !== 'btc' });
    }
    if (action === 'verify') {
      const o = (await L.db.collection('orders').doc(u.uid).get()).data();
      if (!o || o.coin !== coin) return res.json({ status: 'noorder' });
      if (o.status === 'paid') return res.json({ status: 'paid' });
      const t = coin === 'usdt' ? await checkUsdt(o) : coin === 'btc' ? await checkBtc(o, txid) : TOKENS[coin] ? await checkToken(o, txid) : await checkEvm(o, txid);
      if (!t) return res.json({ status: 'pending' });
      await finish(u.uid, o, t);
      return res.json({ status: 'paid' });
    }
    res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message === 'used' ? 'This payment was already used.' : 'Server error. Try again.' });
  }
};
