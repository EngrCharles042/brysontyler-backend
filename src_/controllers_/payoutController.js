const Payout = require("../models_/payouts");
const Payment = require("../models_/payment");

const MIN_WITHDRAWAL = Number(process.env.MIN_WITHDRAWAL_USD || 20);

const EARNING_TYPES = ["subscription", "tip"];
const OUTSTANDING_STATUSES = [
  "pending",
  "approved",
  "processing",
  "paid",
];

const computeEarnings = async (creatorId) => {
  const [earningsAgg, payoutsAgg] = await Promise.all([
    Payment.aggregate([
      {
        $match: {
          creatorId,
          paymentType: { $in: EARNING_TYPES },
          paymentStatus: "finished",
        },
      },
      {
        $group: {
          _id: null,
          total: { $sum: "$amount" },
        },
      },
    ]),
    Payout.aggregate([
      {
        $match: {
          creatorId,
          status: { $in: OUTSTANDING_STATUSES },
        },
      },
      {
        $group: {
          _id: "$status",
          total: { $sum: "$amount" },
        },
      },
    ]),
  ]);

  const lifetimeEarnings = earningsAgg?.[0]?.total || 0;

  const byStatus = payoutsAgg.reduce((acc, row) => {
    acc[row._id] = row.total;
    return acc;
  }, {});

  const pendingPayout =
    (byStatus.pending || 0) +
    (byStatus.approved || 0) +
    (byStatus.processing || 0);
  const paidOut = byStatus.paid || 0;

  const availableBalance = Math.max(
    0,
    lifetimeEarnings - pendingPayout - paidOut
  );

  return {
    lifetimeEarnings,
    pendingPayout,
    paidOut,
    availableBalance,
    minWithdrawal: MIN_WITHDRAWAL,
  };
};

exports.getEarningsSummary = async (req, res) => {
  try {
    const summary = await computeEarnings(req.user._id);
    res.json({ success: true, summary });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

exports.getMyPayouts = async (req, res) => {
  try {
    const payouts = await Payout.find({ creatorId: req.user._id })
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

exports.requestPayout = async (req, res) => {
  try {
    const { amount, method, accountDetails } = req.body;
    const amt = Number(amount);

    if (!amt || amt <= 0) {
      return res.status(400).json({
        success: false,
        error: "A valid amount is required.",
      });
    }

    if (amt < MIN_WITHDRAWAL) {
      return res.status(400).json({
        success: false,
        error: `Minimum withdrawal is $${MIN_WITHDRAWAL}.`,
      });
    }

    const allowedMethods = [
      "bank_transfer",
      "paypal",
      "crypto",
      "other",
    ];
    if (!allowedMethods.includes(method)) {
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

    const summary = await computeEarnings(req.user._id);
    if (amt > summary.availableBalance) {
      return res.status(400).json({
        success: false,
        error: `Amount exceeds available balance ($${summary.availableBalance.toFixed(2)}).`,
      });
    }

    const payout = await Payout.create({
      creatorId: req.user._id,
      amount: amt,
      method,
      accountDetails: safeDetails,
    });

    res.status(201).json({
      success: true,
      message: "Payout requested.",
      payout,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

exports.cancelMyPayout = async (req, res) => {
  try {
    const payout = await Payout.findOne({
      _id: req.params.id,
      creatorId: req.user._id,
    });

    if (!payout) {
      return res.status(404).json({
        success: false,
        error: "Payout request not found.",
      });
    }

    if (payout.status !== "pending") {
      return res.status(400).json({
        success: false,
        error: "Only pending requests can be cancelled.",
      });
    }

    payout.status = "cancelled";
    payout.processedAt = new Date();
    await payout.save();

    res.json({
      success: true,
      message: "Payout request cancelled.",
      payout,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};
