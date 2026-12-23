const User = require("../models_/user");
const Referral = require("../models_/referral");
const { ensureReferralCode, REFERRAL_RATE } = require("../utils_/referral");

exports.getMyReferral = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ success: false, message: "User not found." });

    const code = await ensureReferralCode(user);
    const frontendBase =
      process.env.FRONTEND_URL || "https://brysontyler.com";
    const link = `${frontendBase.replace(/\/$/, "")}/signup?ref=${code}`;

    const [recent, totalReferred] = await Promise.all([
      Referral.find({ referrer: user._id })
        .populate("referred", "name email createdAt")
        .sort({ createdAt: -1 })
        .limit(10)
        .lean(),
      User.countDocuments({ referredBy: user._id }),
    ]);

    return res.json({
      success: true,
      code,
      link,
      rate: REFERRAL_RATE,
      stats: {
        ...user.referralStats?.toObject?.(),
        count: totalReferred,
      },
      recent,
    });
  } catch (err) {
    console.error("getMyReferral error:", err);
    return res.status(500).json({ success: false, message: "Could not load referral." });
  }
};

exports.listMyReferrals = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, parseInt(req.query.limit) || 25);
    const skip = (page - 1) * limit;

    const [rows, total] = await Promise.all([
      Referral.find({ referrer: req.user._id })
        .populate("referred", "name email createdAt")
        .populate("payment", "orderId amount currency createdAt")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Referral.countDocuments({ referrer: req.user._id }),
    ]);

    return res.json({
      success: true,
      referrals: rows,
      page,
      total,
      hasMore: skip + rows.length < total,
    });
  } catch (err) {
    console.error("listMyReferrals error:", err);
    return res.status(500).json({ success: false, message: "Could not load referrals." });
  }
};

exports.getReferrerPreview = async (req, res) => {
  try {
    const { code } = req.params;
    const clean = String(code || "").trim().toUpperCase();
    if (!clean) {
      return res.status(400).json({ success: false, message: "Invalid code." });
    }
    const user = await User.findOne({ referralCode: clean }).select("name creatorApplication.stageName profileImage");
    if (!user) {
      return res.json({ success: true, valid: false });
    }
    return res.json({
      success: true,
      valid: true,
      referrer: {
        name: user.creatorApplication?.stageName || user.name,
        profileImage: user.profileImage || null,
      },
    });
  } catch (err) {
    console.error("getReferrerPreview error:", err);
    return res.status(500).json({ success: false, message: "Could not resolve code." });
  }
};
