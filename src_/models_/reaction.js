const mongoose = require("mongoose");

const REACTION_TYPES = ["like", "love", "fire", "laugh", "wow", "sad"];

const ReactionSchema = new mongoose.Schema(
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
    type: {
      type: String,
      enum: REACTION_TYPES,
      required: true,
    },
  },
  { timestamps: true }
);

ReactionSchema.index({ content: 1, user: 1 }, { unique: true });

const Reaction = mongoose.model("Reaction", ReactionSchema);
Reaction.TYPES = REACTION_TYPES;

module.exports = Reaction;
