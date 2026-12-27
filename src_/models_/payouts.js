const mongoose = require("mongoose");

const PayoutSchema = new mongoose.Schema(
  {
    // Historically this field held a creator id. It now holds the id
    // of whoever is requesting the payout — a creator withdrawing
    // their earnings, or a fan withdrawing their wallet balance.
    creatorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    kind: {
      type: String,
      enum: ["creator_earnings", "fan_wallet"],
      default: "creator_earnings",
      index: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    currency: {
      type: String,
      default: "USD",
      uppercase: true,
    },

    method: {
      type: String,
      enum: [
        "bank_transfer",
        "paypal",
        "crypto",
        "other",
      ],
      required: true,
    },

    accountDetails: {
      type: Object,
      default: {},
    },

    status: {
      type: String,
      enum: [
        "pending",
        "approved",
        "processing",
        "paid",
        "declined",
        "cancelled",
      ],
      default: "pending",
    },

    requestedAt: {
      type: Date,
      default: Date.now,
    },

    processedAt: {
      type: Date,
      default: null,
    },

    processedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    rejectionReason: {
      type: String,
      default: "",
    },

    adminNote: {
      type: String,
      default: "",
    },

    transactionId: {
      type: String,
      default: "",
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model(
  "Payout",
  PayoutSchema
);