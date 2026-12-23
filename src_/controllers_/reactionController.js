const Reaction = require("../models_/reaction");

const isValidObjectId = (id) =>
  typeof id === "string" && /^[a-f\d]{24}$/i.test(id);

exports.getReactions = async (req, res) => {
  try {
    const { contentId } = req.params;
    if (!isValidObjectId(contentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid content id.",
      });
    }

    const rows = await Reaction.aggregate([
      { $match: { content: new (require("mongoose").Types.ObjectId)(contentId) } },
      { $group: { _id: "$type", count: { $sum: 1 } } },
    ]);

    const counts = {};
    for (const t of Reaction.TYPES) counts[t] = 0;
    for (const r of rows) counts[r._id] = r.count;

    let mine = null;
    if (req.user?._id) {
      const existing = await Reaction.findOne({
        content: contentId,
        user: req.user._id,
      }).select("type");
      mine = existing?.type || null;
    }

    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return res.json({ success: true, counts, total, mine });
  } catch (err) {
    console.error("getReactions error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not load reactions.",
    });
  }
};

exports.setReaction = async (req, res) => {
  try {
    const { contentId } = req.params;
    const { type } = req.body;

    if (!isValidObjectId(contentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid content id.",
      });
    }
    if (!type || !Reaction.TYPES.includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Invalid reaction type.",
      });
    }

    const existing = await Reaction.findOne({
      content: contentId,
      user: req.user._id,
    });

    let removed = false;
    if (existing) {
      if (existing.type === type) {
        await existing.deleteOne();
        removed = true;
      } else {
        existing.type = type;
        await existing.save();
      }
    } else {
      await Reaction.create({
        content: contentId,
        user: req.user._id,
        type,
      });
    }

    return res.json({ success: true, mine: removed ? null : type });
  } catch (err) {
    if (err.code === 11000) {
      return res.json({ success: true });
    }
    console.error("setReaction error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not save reaction.",
    });
  }
};
