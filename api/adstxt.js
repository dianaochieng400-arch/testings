// Serves /ads.txt from the text the admin saves on admin.html (Firestore config/ads, field adsTxt).
module.exports = async (req, res) => {
  try {
    const r = await fetch('https://firestore.googleapis.com/v1/projects/ai-appadvice-321b6/databases/(default)/documents/config/ads');
    const j = await r.json();
    const t = (j.fields && j.fields.adsTxt && j.fields.adsTxt.stringValue) || '';
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=300');
    res.status(200).send(t || '# ads.txt not set yet\n');
  } catch (e) {
    res.status(200).send('# ads.txt unavailable\n');
  }
};
