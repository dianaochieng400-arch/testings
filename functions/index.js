// Optional: daily notification (Firebase Cloud Function). Admin edits the message in Firestore doc config/daily: {title, body, on}
const functions = require('firebase-functions'), admin = require('firebase-admin'), webpush = require('web-push');
admin.initializeApp();
exports.dailyPush = functions.pubsub.schedule('every 24 hours').onRun(async () => {
  const c = (await admin.firestore().doc('config/daily').get()).data() || {};
  if (c.on === false) return;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VAPID_PUBLIC, process.env.VAPID_PRIVATE);
  const subs = await admin.firestore().collection('pushSubs').get();
  await Promise.all(subs.docs.map(d => webpush.sendNotification(d.data().sub, JSON.stringify({ title: c.title || 'AI AppAdvice', body: c.body || 'New videos today' }))
    .catch(e => [404, 410].includes(e.statusCode) ? d.ref.delete() : null)));
});
