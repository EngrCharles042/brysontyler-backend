const mongoose = require("mongoose");

const PollVoteSchema = new mongoose.Schema(
  {
    content: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Content",
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    optionIndex: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { timestamps: true }
);

PollVoteSchema.index({ content: 1, user: 1 }, { unique: true });

module.exports = mongoose.model("PollVote", PollVoteSchema);
