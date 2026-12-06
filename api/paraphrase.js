// Go AI: paraphrases the user's saved captions and descriptions. Needs an active Go AI plan and an AI key.
// Key: Vercel variable AI_API_KEY, or a file api/ai-key.json containing {"key":"..."}. Model: AI_MODEL (check the name in your AI provider's docs).
const L = require('./_lib');
const admin = require('firebase-admin');
function aiKey() {
  if (process.env.AI_API_KEY) return process.env.AI_API_KEY;
  try { return require('./ai-key.json').key || ''; } catch (e) { return ''; }
}
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(200).send('Paraphrase API is live. It accepts POST requests only.');
  try {
    const u = await admin.auth().verifyIdToken((req.headers.authorization || '').replace('Bearer ', ''));
    const sub = (await L.db.collection('subscribers').doc(String(u.email).toLowerCase()).get()).data() || {};
    if (!((sub.aiUntil || 0) > Date.now() || await L.testMode())) return res.status(402).json({ error: 'Go AI plan required.' });
    const K = aiKey();
    if (!K) return res.status(503).json({ error: 'not_configured' });
    const texts = ((req.body && req.body.texts) || []).slice(0, 20).map(t => String(t).slice(0, 600));
    if (!texts.length) return res.json({ texts: [] });
    const prompt = 'Paraphrase each text below. Keep the same meaning and the same key words where possible, but change the wording and sentence structure. Keep hashtags, @mentions and links exactly as they are. Return ONLY a JSON array of strings, one per input, in the same order.\n\n' + JSON.stringify(texts);
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': K, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-haiku-5-5', max_tokens: 2000, messages: [{ role: 'user', content: prompt }] }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(JSON.stringify(j).slice(0, 200));
    const out = (j.content || []).map(c => c.text || '').join(''), m = out.match(/\[[\s\S]*\]/), arr = JSON.parse(m ? m[0] : '[]');
    res.json({ texts: texts.map((t, i) => typeof arr[i] === 'string' ? arr[i] : t) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error. Try again.' });
  }
};
