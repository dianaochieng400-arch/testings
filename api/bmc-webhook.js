// Buy Me a Coffee webhook. URL: https://YOUR-SITE/api/bmc-webhook
// The plan is chosen by the amount paid: Plus (monthly), Pro (every 3 months), Go AI (yearly). Prices come from the admin page.
const L = require('./_lib');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(200).send('Buy Me a Coffee webhook is live. It accepts POST requests only.');
  try {
    const raw = await L.raw(req), S = process.env.BMC_SECRET || 'c1f66b5b1d637dc11d48b496c9f7626e94055d0998505e97f1c6a3426cb2d1a85069b5df19e5ee47';
    if (!S || !L.same(String(req.headers['x-signature-sha256'] || ''), L.hmac(S, raw))) return res.status(401).send('bad signature');
    const b = JSON.parse(raw.toString() || '{}'), d = b.data || {}, email = d.supporter_email || d.payer_email;
    if (email) {
      const amt = +(d.amount || 0), P = await L.pricing();
      const fit = P.plans.filter(p => amt >= p.price * 0.95).sort((x, y) => y.price - x.price)[0];
      if (fit && b.type === 'membership.cancelled') await L.revoke(email, fit.tier);
      else if (fit && ['membership.started', 'membership.updated'].includes(b.type)) {
        const key = b.event_id || d.id;
        if (key && !(await L.once('bmc_' + key))) return res.status(200).send('duplicate');
        await L.grant(email, { via: 'bmc', plan: fit.tier + ':' + fit.months }, Math.round(fit.months * 30.4375), fit.tier);
      }
    }
    res.status(200).send('ok');
  } catch (e) { console.error(e); res.status(500).send('error'); }
};
module.exports.config = { api: { bodyParser: false } };
