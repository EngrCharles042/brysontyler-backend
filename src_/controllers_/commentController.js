const Comment = require("../models_/comment");
const Content = require("../models_/content");
const Notification = require("../models_/notification");
const { sendPushToUser } = require("../utils_/push");

const isValidObjectId = (id) =>
  typeof id === "string" && /^[a-f\d]{24}$/i.test(id);

exports.listComments = async (req, res) => {
  try {
    const { contentId } = req.params;
    if (!isValidObjectId(contentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid content id.",
      });
    }

    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, parseInt(req.query.limit) || 30);
    const skip = (page - 1) * limit;

    const [top, total] = await Promise.all([
      Comment.find({
        content: contentId,
        parent: null,
        deleted: false,
      })
        .populate("user", "name username profileImage role")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Comment.countDocuments({
        content: contentId,
        parent: null,
        deleted: false,
      }),
    ]);

    const parentIds = top.map((c) => c._id);
    const replies = parentIds.length
      ? await Comment.find({
          parent: { $in: parentIds },
          deleted: false,
        })
          .populate("user", "name username profileImage role")
          .sort({ createdAt: 1 })
          .lean()
      : [];

    const byParent = new Map();
    for (const r of replies) {
      const key = String(r.parent);
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push(r);
    }

    const userId = req.user?._id ? String(req.user._id) : null;
    const decorate = (c) => ({
      ...c,
      likeCount: (c.likes || []).length,
      likedByMe: userId
        ? (c.likes || []).some((u) => String(u) === userId)
        : false,
      likes: undefined,
    });

    const comments = top.map((c) => ({
      ...decorate(c),
      replies: (byParent.get(String(c._id)) || []).map(decorate),
    }));

    return res.json({
      success: true,
      comments,
      total,
      page,
      hasMore: skip + top.length < total,
    });
  } catch (err) {
    console.error("listComments error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not load comments.",
    });
  }
};

exports.createComment = async (req, res) => {
  try {
    const { contentId } = req.params;
    const { text, parentId } = req.body;

    if (!isValidObjectId(contentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid content id.",
      });
    }

    const clean = String(text || "").trim();
    if (!clean) {
      return res.status(400).json({
        success: false,
        message: "Comment cannot be empty.",
      });
    }
    if (clean.length > 1000) {
      return res.status(400).json({
        success: false,
        message: "Comment is too long (max 1000 characters).",
      });
    }

    const post = await Content.findById(contentId).select(
      "creatorId allowComments title"
    );
    if (!post) {
      return res.status(404).json({
        success: false,
        message: "Post not found.",
      });
    }
    if (post.allowComments === false) {
      return res.status(403).json({
        success: false,
        message: "Comments are disabled for this post.",
      });
    }

    let parent = null;
    if (parentId) {
      if (!isValidObjectId(parentId)) {
        return res.status(400).json({
          success: false,
          message: "Invalid parent comment.",
        });
      }
      parent = await Comment.findById(parentId).select("user parent content");
      if (!parent || String(parent.content) !== String(contentId)) {
        return res.status(404).json({
          success: false,
          message: "Parent comment not found.",
        });
      }
      if (parent.parent) {
        return res.status(400).json({
          success: false,
          message: "Replies can only be one level deep.",
        });
      }
    }

    const comment = await Comment.create({
      content: contentId,
      user: req.user._id,
      text: clean,
      parent: parent ? parent._id : null,
    });

    const populated = await Comment.findById(comment._id)
      .populate("user", "name username profileImage role")
      .lean();

    const notifyTarget = parent ? parent.user : post.creatorId;
    if (String(notifyTarget) !== String(req.user._id)) {
      const title = parent ? "New reply" : "New comment";
      const body = `${req.user.name || "Someone"}: ${clean.slice(0, 80)}`;
      Notification.create({
        recipient: notifyTarget,
        sender: req.user._id,
        type: parent ? "comment_reply" : "new_comment",
        title,
        message: body,
        link: "",
      }).catch(() => {});

      sendPushToUser(notifyTarget, {
        title,
        body,
        link: "",
      }).catch(() => {});
    }

    return res.json({
      success: true,
      comment: {
        ...populated,
        likeCount: 0,
        likedByMe: false,
        likes: undefined,
        replies: [],
      },
    });
  } catch (err) {
    console.error("createComment error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not post comment.",
    });
  }
};

exports.deleteComment = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid comment id.",
      });
    }

    const comment = await Comment.findById(id);
    if (!comment || comment.deleted) {
      return res.status(404).json({
        success: false,
        message: "Comment not found.",
      });
    }

    const post = await Content.findById(comment.content).select("creatorId");
    const isOwner = String(comment.user) === String(req.user._id);
    const isCreator =
      post && String(post.creatorId) === String(req.user._id);
    const isAdmin = req.user.role === "admin";

    if (!isOwner && !isCreator && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: "Not allowed.",
      });
    }

    comment.deleted = true;
    comment.text = "[deleted]";
    await comment.save();

    return res.json({ success: true });
  } catch (err) {
    console.error("deleteComment error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not delete comment.",
    });
  }
};

exports.toggleLikeComment = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid comment id.",
      });
    }

    const comment = await Comment.findById(id);
    if (!comment || comment.deleted) {
      return res.status(404).json({
        success: false,
        message: "Comment not found.",
      });
    }

    const userId = String(req.user._id);
    const idx = comment.likes.findIndex((u) => String(u) === userId);

    if (idx >= 0) {
      comment.likes.splice(idx, 1);
    } else {
      comment.likes.push(req.user._id);
    }

    await comment.save();

    return res.json({
      success: true,
      liked: idx < 0,
      likeCount: comment.likes.length,
    });
  } catch (err) {
    console.error("toggleLikeComment error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not like comment.",
    });
  }
};
