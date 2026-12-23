const mongoose = require("mongoose");

const ReferralSchema = new mongoose.Schema(
  {
    referrer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    referred: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    payment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Payment",
      default: null,
      index: true,
    },
    source: {
      type: String,
      enum: ["membership", "subscription", "coins", "signup_bonus"],
      default: "membership",
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    rate: {
      type: Number,
      default: 0.1,
    },
    status: {
      type: String,
      enum: ["pending", "available", "withdrawn", "rejected"],
      default: "available",
      index: true,
    },
    note: {
      type: String,
      default: "",
    },
  },
  { timestamps: true }
);

ReferralSchema.index({ referrer: 1, createdAt: -1 });
ReferralSchema.index({ payment: 1 }, { unique: false, sparse: true });

module.exports = mongoose.model("Referral", ReferralSchema);
