const Payout = require("../models_/payouts");
const Payment = require("../models_/payment");
const User = require("../models_/user");

const MIN_WITHDRAWAL = Number(process.env.MIN_WITHDRAWAL_USD || 20);
const FEE_RATE = Number(process.env.PLATFORM_FEE_RATE || 0.2);

const EARNING_TYPES = ["subscription", "tip"];
const OUTSTANDING_STATUSES = [
  "pending",
  "approved",
  "processing",
  "paid",
];

const netFor = (p) => {
  if (p.netAmount && p.netAmount > 0) return p.netAmount;
  const fee = Math.round(p.amount * FEE_RATE * 100) / 100;
  return Math.max(0, p.amount - fee);
};

const feeFor = (p) => {
  if (p.platformFee && p.platformFee > 0) return p.platformFee;
  return Math.round(p.amount * FEE_RATE * 100) / 100;
};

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
          total: {
            $sum: {
              $cond: [
                { $gt: ["$netAmount", 0] },
                "$netAmount",
                {
                  $subtract: [
                    "$amount",
                    { $multiply: ["$amount", FEE_RATE] },
                  ],
                },
              ],
            },
          },
        },
      },
    ]),
    Payout.aggregate([
      {
        $match: {
          creatorId,
          kind: "creator_earnings",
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

  // "Pending" is only what still needs admin action. Once approved the
  // money is committed to the creator, so it moves into the paid-out
  // bucket (shown as "Withdrawn" on the creator wallet).
  const pendingPayout = byStatus.pending || 0;
  const paidOut =
    (byStatus.approved || 0) +
    (byStatus.processing || 0) +
    (byStatus.paid || 0);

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
    const payouts = await Payout.find({
      creatorId: req.user._id,
      kind: "creator_earnings",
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
      kind: "creator_earnings",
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

exports.getMyStatements = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, parseInt(req.query.limit, 10) || 25)
    );
    const skip = (page - 1) * limit;

    const query = {
      creatorId: req.user._id,
      paymentType: { $in: EARNING_TYPES },
      paymentStatus: "finished",
    };

    const [rows, total] = await Promise.all([
      Payment.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Payment.countDocuments(query),
    ]);

    const fanIds = [...new Set(rows.map((p) => String(p.userId)).filter(Boolean))];
    const fans = fanIds.length
      ? await User.find({ _id: { $in: fanIds } })
          .select("name creatorApplication.stageName")
          .lean()
      : [];
    const fanById = new Map(fans.map((f) => [String(f._id), f]));

    const anonLabel = (id) => {
      const str = String(id || "");
      return str ? `u${str.slice(-8)}` : "anonymous";
    };

    const statements = rows.map((p) => {
      const rawId = p.userId ? String(p.userId) : null;
      const fan = rawId ? fanById.get(rawId) : null;
      const stageName = fan?.creatorApplication?.stageName;
      const fanLabel = stageName || fan?.name || anonLabel(rawId);
      const fanUsername = stageName || null;
      return {
        _id: p._id,
        createdAt: p.createdAt,
        paymentType: p.paymentType,
        amount: p.amount,
        fee: feeFor(p),
        net: netFor(p),
        currency: p.currency || "USD",
        fan: {
          id: rawId,
          label: fanLabel,
          username: fanUsername,
        },
      };
    });

    res.json({
      success: true,
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
      statements,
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
      kind: "creator_earnings",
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
