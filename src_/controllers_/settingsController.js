const mongoose = require("mongoose");
const Settings = require("../models_/settings");
const {
  getSettings,
  invalidateSettingsCache,
  DEFAULT_SETTINGS,
} = require("../utils_/platformSettings");

const ALLOWED_FIELDS = [
  "platformName",
  "supportEmail",
  "maintenance",
  "creatorRegistration",
  "allowFreeRegistration",
  "autoApproveCreators",
  "autoApproveContent",
  "emailNotifications",
  "maxUploadSize",
  "defaultMembership",
];

function sanitize(input) {
  const out = {};

  for (const key of ALLOWED_FIELDS) {
    if (!(key in input)) continue;

    const value = input[key];

    if (key === "maxUploadSize") {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 1) continue;
      out[key] = Math.min(Math.max(Math.round(n), 1), 50000);
      continue;
    }

    if (key === "defaultMembership") {
      const upper = String(value || "").toUpperCase();
      if (["FREE", "VIP", "ELITE"].includes(upper)) out[key] = upper;
      continue;
    }

    if (typeof DEFAULT_SETTINGS[key] === "boolean") {
      out[key] = Boolean(value);
      continue;
    }

    if (typeof DEFAULT_SETTINGS[key] === "string") {
      out[key] = String(value || "").trim();
      continue;
    }
  }

  return out;
}

exports.getPlatformSettings = async (_req, res) => {
  try {
    const settings = await getSettings();

    return res.json({
      success: true,
      settings,
    });
  } catch (err) {
    console.error("getPlatformSettings error:", err);
    return res.status(500).json({
      success: false,
      error: "Failed to load settings.",
    });
  }
};

exports.updatePlatformSettings = async (req, res) => {
  try {
    const patch = sanitize(req.body || {});

    if (Object.keys(patch).length === 0) {
      return res.status(400).json({
        success: false,
        error: "No valid fields to update.",
      });
    }

    patch.updatedBy = req.user?._id;

    const updated = await Settings.findOneAndUpdate(
      { singleton: "platform" },
      { $set: patch },
      {
        new: true,
        upsert: true,
        setDefaultsOnInsert: true,
      }
    ).lean();

    invalidateSettingsCache();

    return res.json({
      success: true,
      settings: { ...DEFAULT_SETTINGS, ...updated },
    });
  } catch (err) {
    console.error("updatePlatformSettings error:", err);
    return res.status(500).json({
      success: false,
      error: "Failed to save settings.",
    });
  }
};

exports.getSystemStatus = async (_req, res) => {
  const database =
    mongoose.connection.readyState === 1 ? "healthy" : "degraded";

  const storage =
    process.env.BUNNY_STORAGE_API_KEY && process.env.BUNNY_STORAGE_ZONE
      ? "connected"
      : "not_configured";

  const email =
    process.env.BREVO_SMTP_LOGIN && process.env.BREVO_SMTP_KEY
      ? "connected"
      : "not_configured";

  const security = process.env.JWT_SECRET ? "protected" : "unprotected";

  return res.json({
    success: true,
    status: {
      database,
      storage,
      email,
      security,
    },
  });
};
