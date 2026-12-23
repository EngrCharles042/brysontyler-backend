const Content = require("../models_/content");
const User = require("../models_/user");
const Follow = require("../models_/follow");
const Notification = require("../models_/notification");
const { sendPushToUser } = require("../utils_/push");

const MAX_LEN = 2000;

exports.createStatusPost = async (req, res) => {
  try {
    if (req.user.role !== "creator") {
      return res.status(403).json({
        success: false,
        message: "Only creators can post updates.",
      });
    }

    const text = String(req.body?.text || "").trim();
    const image = req.body?.image ? String(req.body.image) : "";
    const visibility =
      ["free", "subscribers"].includes(req.body?.visibility)
        ? req.body.visibility
        : "free";

    if (!text) {
      return res.status(400).json({
        success: false,
        message: "Post text is required.",
      });
    }
    if (text.length > MAX_LEN) {
      return res.status(400).json({
        success: false,
        message: `Post is too long (max ${MAX_LEN} characters).`,
      });
    }

    const title = text.slice(0, 80);
    const post = await Content.create({
      title,
      description: text,
      mediaType: "status",
      thumbnail: image || "",
      fileUrl: "",
      creatorId: req.user._id,
      visibility,
      status: "published",
      allowComments: true,
      category: "Update",
    });

    const followers = await Follow.find({ creator: req.user._id })
      .select("follower")
      .lean();
    const authorName =
      req.user.creatorApplication?.stageName || req.user.name || "A creator";
    const bodyPreview = text.slice(0, 80);
    for (const row of followers) {
      Notification.create({
        recipient: row.follower,
        sender: req.user._id,
        type: "followed_creator_content",
        title: `${authorName} posted an update`,
        message: bodyPreview,
        link: "",
      }).catch(() => {});
      sendPushToUser(row.follower, {
        title: `${authorName} posted an update`,
        body: bodyPreview,
        link: "",
      }).catch(() => {});
    }

    return res.json({ success: true, post });
  } catch (err) {
    console.error("createStatusPost error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not create post.",
    });
  }
};

exports.getCommunityFeed = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(50, parseInt(req.query.limit) || 20);
    const skip = (page - 1) * limit;

    const follows = await Follow.find({ follower: req.user._id })
      .select("creator")
      .lean();
    const creatorIds = follows.map((f) => f.creator);
    if (creatorIds.length === 0) {
      return res.json({ success: true, posts: [], total: 0, hasMore: false });
    }

    const [posts, total] = await Promise.all([
      Content.find({
        creatorId: { $in: creatorIds },
        mediaType: "status",
        status: "published",
      })
        .populate(
          "creatorId",
          "name profileImage creatorApplication.stageName"
        )
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Content.countDocuments({
        creatorId: { $in: creatorIds },
        mediaType: "status",
        status: "published",
      }),
    ]);

    return res.json({
      success: true,
      posts,
      page,
      total,
      hasMore: skip + posts.length < total,
    });
  } catch (err) {
    console.error("getCommunityFeed error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not load feed.",
    });
  }
};

exports.getCreatorUpdates = async (req, res) => {
  try {
    const { username } = req.params;
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(50, parseInt(req.query.limit) || 20);
    const skip = (page - 1) * limit;

    const user = await User.findOne({
      $or: [
        { "creatorApplication.stageName": username },
        { name: new RegExp(`^${username}$`, "i") },
      ],
    }).select("_id name profileImage creatorApplication.stageName");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Creator not found.",
      });
    }

    const [posts, total] = await Promise.all([
      Content.find({
        creatorId: user._id,
        mediaType: "status",
        status: "published",
      })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Content.countDocuments({
        creatorId: user._id,
        mediaType: "status",
        status: "published",
      }),
    ]);

    const decorated = posts.map((p) => ({
      ...p,
      creatorId: {
        _id: user._id,
        name: user.name,
        profileImage: user.profileImage,
        creatorApplication: {
          stageName: user.creatorApplication?.stageName,
        },
      },
    }));

    return res.json({
      success: true,
      posts: decorated,
      page,
      total,
      hasMore: skip + posts.length < total,
    });
  } catch (err) {
    console.error("getCreatorUpdates error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not load updates.",
    });
  }
};
