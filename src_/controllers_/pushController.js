const PushSubscription = require("../models_/pushSubscription");
const { sendPushToUser, getVapidPublicKey } = require("../utils_/push");

exports.getPublicKey = (req, res) => {
  const key = getVapidPublicKey();
  if (!key) {
    return res.status(503).json({
      success: false,
      message: "Push notifications are not configured yet.",
    });
  }
  res.json({ success: true, publicKey: key });
};

exports.subscribe = async (req, res) => {
  try {
    const { endpoint, keys } = req.body || {};
    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      return res.status(400).json({
        success: false,
        message: "Invalid subscription payload.",
      });
    }

    await PushSubscription.findOneAndUpdate(
      { endpoint },
      {
        user: req.user._id,
        endpoint,
        keys,
        userAgent: req.headers["user-agent"] || "",
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.unsubscribe = async (req, res) => {
  try {
    const { endpoint } = req.body || {};
    if (!endpoint) {
      return res.status(400).json({
        success: false,
        message: "Endpoint required.",
      });
    }
    await PushSubscription.deleteOne({
      endpoint,
      user: req.user._id,
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.testPush = async (req, res) => {
  try {
    await sendPushToUser(req.user._id, {
      title: "Test notification",
      body: "Your push notifications are working.",
      link: "/dashboard",
    });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};
