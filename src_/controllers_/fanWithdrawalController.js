const Payout = require("../models_/payouts");
const User = require("../models_/user");

const MIN_FAN_WITHDRAWAL = Number(process.env.MIN_FAN_WITHDRAWAL_USD || 10);

const ALLOWED_METHODS = ["bank_transfer", "paypal", "crypto", "other"];

const sanitizeAccountDetails = (method, details = {}) => {
  const safe = {};
  const pick = (keys) =>
    keys.forEach((k) => {
      if (details[k] != null && String(details[k]).trim() !== "") {
        safe[k] = String(details[k]).trim();
      }
    });

  switch (method) {
    case "bank_transfer":
      pick([
        "bankName",
        "accountName",
        "accountNumber",
        "routingNumber",
        "swiftCode",
        "country",
      ]);
      break;
    case "paypal":
      pick(["email"]);
      break;
    case "crypto":
      pick(["currency", "network", "address"]);
      break;
    default:
      pick(["notes"]);
  }
  return safe;
};

exports.requestFanWithdrawal = async (req, res) => {
  try {
    const { amount, method, accountDetails } = req.body;
    const amt = Number(amount);

    if (!amt || amt <= 0) {
      return res.status(400).json({
        success: false,
        error: "A valid amount is required.",
      });
    }

    if (amt < MIN_FAN_WITHDRAWAL) {
      return res.status(400).json({
        success: false,
        error: `Minimum withdrawal is $${MIN_FAN_WITHDRAWAL}.`,
      });
    }

    if (!ALLOWED_METHODS.includes(method)) {
      return res.status(400).json({
        success: false,
        error: "Choose a valid payout method.",
      });
    }

    const safeDetails = sanitizeAccountDetails(method, accountDetails);
    const requiredFields = {
      bank_transfer: ["bankName", "accountName", "accountNumber"],
      paypal: ["email"],
      crypto: ["currency", "address"],
      other: [],
    }[method];

    for (const field of requiredFields) {
      if (!safeDetails[field]) {
        return res.status(400).json({
          success: false,
          error: `Missing payout detail: ${field}.`,
        });
      }
    }

    const fan = await User.findById(req.user._id);
    if (!fan) {
      return res.status(404).json({
        success: false,
        error: "User not found.",
      });
    }

    const balance = Number(fan.walletBalance || 0);
    if (amt > balance) {
      return res.status(400).json({
        success: false,
        error: `Amount exceeds wallet balance ($${balance.toFixed(2)}).`,
      });
    }

    // Reserve the funds immediately so a fan can't double-spend.
    // If the admin declines later we refund the balance.
    fan.walletBalance = balance - amt;
    await fan.save();

    const payout = await Payout.create({
      creatorId: req.user._id,
      kind: "fan_wallet",
      amount: amt,
      method,
      accountDetails: safeDetails,
    });

    res.status(201).json({
      success: true,
      message: "Withdrawal requested.",
      payout,
      walletBalance: fan.walletBalance,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

exports.getMyFanWithdrawals = async (req, res) => {
  try {
    const payouts = await Payout.find({
      creatorId: req.user._id,
      kind: "fan_wallet",
    })
      .sort({ createdAt: -1 })
      .limit(100);

    res.json({ success: true, count: payouts.length, payouts });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

exports.getFanWithdrawalSummary = async (req, res) => {
  try {
    const fan = await User.findById(req.user._id)
      .select("walletBalance")
      .lean();

    res.json({
      success: true,
      summary: {
        walletBalance: Number(fan?.walletBalance || 0),
        minWithdrawal: MIN_FAN_WITHDRAWAL,
      },
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

exports.cancelMyFanWithdrawal = async (req, res) => {
  try {
    const payout = await Payout.findOne({
      _id: req.params.id,
      creatorId: req.user._id,
      kind: "fan_wallet",
    });

    if (!payout) {
      return res.status(404).json({
        success: false,
        error: "Withdrawal request not found.",
      });
    }

    if (payout.status !== "pending") {
      return res.status(400).json({
        success: false,
        error: "Only pending requests can be cancelled.",
      });
    }

    const fan = await User.findById(req.user._id);
    if (fan) {
      fan.walletBalance = Number(fan.walletBalance || 0) + payout.amount;
      await fan.save();
    }

    payout.status = "cancelled";
    payout.processedAt = new Date();
    await payout.save();

    res.json({
      success: true,
      message: "Withdrawal cancelled and funds returned to wallet.",
      payout,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};
