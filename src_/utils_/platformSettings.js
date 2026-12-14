const Settings = require("../models_/settings");

const CACHE_TTL_MS = 60 * 1000;

let cached = null;
let cachedAt = 0;

const DEFAULTS = {
  platformName: "Bryson Tyler",
  supportEmail: "support@brysontyler.com",
  maintenance: false,
  creatorRegistration: true,
  allowFreeRegistration: true,
  autoApproveCreators: false,
  autoApproveContent: false,
  emailNotifications: true,
  maxUploadSize: 5000,
  defaultMembership: "FREE",
};

async function readFromDb() {
  const doc = await Settings.findOneAndUpdate(
    { singleton: "platform" },
    { $setOnInsert: { singleton: "platform" } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).lean();

  return doc;
}

exports.getSettings = async () => {
  const now = Date.now();

  if (cached && now - cachedAt < CACHE_TTL_MS) {
    return cached;
  }

  try {
    const doc = await readFromDb();
    cached = { ...DEFAULTS, ...doc };
    cachedAt = now;
    return cached;
  } catch (err) {
    console.error("getSettings failed, using defaults:", err.message);
    return { ...DEFAULTS };
  }
};

exports.invalidateSettingsCache = () => {
  cached = null;
  cachedAt = 0;
};

exports.DEFAULT_SETTINGS = DEFAULTS;
