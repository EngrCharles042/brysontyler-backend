const webpush = require("web-push");
const PushSubscription = require("../models_/pushSubscription");

let configured = false;

function ensureConfigured() {
  if (configured) return true;

  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@brysontyler.com";

  if (!publicKey || !privateKey) {
    console.warn(
      "[push] VAPID keys not set — skipping push send. Run: npx web-push generate-vapid-keys and set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY."
    );
    return false;
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);
  configured = true;
  return true;
}

async function sendPushToUser(userId, payload) {
  if (!ensureConfigured()) return;
  if (!userId) return;

  const subs = await PushSubscription.find({ user: userId });
  if (!subs.length) return;

  const body = JSON.stringify(payload);

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          body
        );
      } catch (err) {
        // 404/410 means the subscription is gone — clean up
        if (err.statusCode === 404 || err.statusCode === 410) {
          await PushSubscription.deleteOne({ _id: sub._id }).catch(() => {});
        } else {
          console.error("[push] send failed:", err.statusCode, err.body);
        }
      }
    })
  );
}

module.exports = {
  sendPushToUser,
  getVapidPublicKey: () => process.env.VAPID_PUBLIC_KEY || null,
};
