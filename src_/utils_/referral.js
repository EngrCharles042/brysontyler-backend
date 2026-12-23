const crypto = require("crypto");
const User = require("../models_/user");

const REFERRAL_RATE = Number(process.env.REFERRAL_RATE) || 0.1;
const CODE_LEN = 7;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

const randomCode = () => {
  let out = "";
  const bytes = crypto.randomBytes(CODE_LEN);
  for (let i = 0; i < CODE_LEN; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
};

exports.REFERRAL_RATE = REFERRAL_RATE;

exports.ensureReferralCode = async (user) => {
  if (user.referralCode) return user.referralCode;
  for (let i = 0; i < 6; i++) {
    const code = randomCode();
    const exists = await User.exists({ referralCode: code });
    if (!exists) {
      user.referralCode = code;
      await user.save();
      return code;
    }
  }
  const fallback = `${randomCode()}${Date.now().toString(36).slice(-3).toUpperCase()}`;
  user.referralCode = fallback;
  await user.save();
  return fallback;
};

exports.resolveReferrerFromCode = async (code) => {
  if (!code || typeof code !== "string") return null;
  const clean = code.trim().toUpperCase();
  if (!clean) return null;
  return User.findOne({ referralCode: clean }).select("_id referralCode");
};
