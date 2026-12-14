const mongoose = require("mongoose");

const settingsSchema = new mongoose.Schema(
  {
    singleton: {
      type: String,
      default: "platform",
      unique: true,
    },

    platformName: {
      type: String,
      default: "Bryson Tyler",
      trim: true,
    },

    supportEmail: {
      type: String,
      default: "support@brysontyler.com",
      trim: true,
    },

    maintenance: {
      type: Boolean,
      default: false,
    },

    creatorRegistration: {
      type: Boolean,
      default: true,
    },

    allowFreeRegistration: {
      type: Boolean,
      default: true,
    },

    autoApproveCreators: {
      type: Boolean,
      default: false,
    },

    autoApproveContent: {
      type: Boolean,
      default: false,
    },

    emailNotifications: {
      type: Boolean,
      default: true,
    },

    maxUploadSize: {
      type: Number,
      default: 5000,
      min: 1,
      max: 50000,
    },

    defaultMembership: {
      type: String,
      enum: ["FREE", "VIP", "ELITE"],
      default: "FREE",
    },

    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Settings", settingsSchema);
