const Follow = require("../models_/follow");
const User = require("../models_/user");
const Notification = require("../models_/notification");
const { sendPushToUser } = require("../utils_/push");

const isValidCreator = async (id) => {
  const creator = await User.findById(id).select(
    "role creatorApproval name creatorApplication"
  );
  if (!creator) return null;
  if (creator.role !== "creator") return null;
  return creator;
};

exports.followCreator = async (req, res) => {
  try {
    const followerId = req.user._id;
    const { creatorId } = req.params;

    if (String(followerId) === String(creatorId)) {
      return res.status(400).json({
        success: false,
        message: "You cannot follow yourself.",
      });
    }

    const creator = await isValidCreator(creatorId);
    if (!creator) {
      return res.status(404).json({
        success: false,
        message: "Creator not found.",
      });
    }

    try {
      await Follow.create({ follower: followerId, creator: creatorId });
    } catch (err) {
      if (err.code === 11000) {
        return res.json({ success: true, following: true, already: true });
      }
      throw err;
    }

    Notification.create({
      recipient: creatorId,
      sender: followerId,
      type: "new_follower",
      title: "New follower",
      message: `${req.user.name || "Someone"} started following you.`,
      link: "/dashboard/subscribers",
    }).catch(() => {});

    sendPushToUser(creatorId, {
      title: "New follower",
      body: `${req.user.name || "Someone"} started following you.`,
      link: "/dashboard/subscribers",
    }).catch(() => {});

    const count = await Follow.countDocuments({ creator: creatorId });

    res.json({ success: true, following: true, count });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.unfollowCreator = async (req, res) => {
  try {
    const followerId = req.user._id;
    const { creatorId } = req.params;

    await Follow.deleteOne({ follower: followerId, creator: creatorId });

    const count = await Follow.countDocuments({ creator: creatorId });

    res.json({ success: true, following: false, count });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.getFollowStatus = async (req, res) => {
  try {
    const { creatorId } = req.params;

    const [exists, count] = await Promise.all([
      req.user
        ? Follow.exists({ follower: req.user._id, creator: creatorId })
        : null,
      Follow.countDocuments({ creator: creatorId }),
    ]);

    res.json({
      success: true,
      following: !!exists,
      count,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.getMyFollows = async (req, res) => {
  try {
    const follows = await Follow.find({ follower: req.user._id })
      .populate(
        "creator",
        "name profileImage coverImage creatorApplication"
      )
      .sort({ createdAt: -1 });

    const creators = follows
      .map((f) => f.creator)
      .filter(Boolean)
      .map((c) => ({
        _id: c._id,
        name: c.name,
        stageName: c.creatorApplication?.stageName,
        profileImage: c.profileImage,
        coverImage: c.coverImage,
      }));

    res.json({ success: true, count: creators.length, creators });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.getFollowerCount = async (req, res) => {
  try {
    const count = await Follow.countDocuments({
      creator: req.params.creatorId,
    });
    res.json({ success: true, count });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};
