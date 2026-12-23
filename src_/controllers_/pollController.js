const Content = require("../models_/content");
const PollVote = require("../models_/pollVote");

const isValidObjectId = (id) =>
  typeof id === "string" && /^[a-f\d]{24}$/i.test(id);

exports.upsertPoll = async (req, res) => {
  try {
    const { contentId } = req.params;
    const { question, options, endsAt } = req.body;

    if (!isValidObjectId(contentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid content id.",
      });
    }

    const post = await Content.findById(contentId);
    if (!post) {
      return res.status(404).json({
        success: false,
        message: "Post not found.",
      });
    }

    if (String(post.creatorId) !== String(req.user._id)) {
      return res.status(403).json({
        success: false,
        message: "Only the author can set a poll.",
      });
    }

    const cleanQuestion = String(question || "").trim();
    if (!cleanQuestion) {
      return res.status(400).json({
        success: false,
        message: "Question is required.",
      });
    }
    if (cleanQuestion.length > 200) {
      return res.status(400).json({
        success: false,
        message: "Question is too long (max 200).",
      });
    }

    const rawOptions = Array.isArray(options) ? options : [];
    const cleanOptions = rawOptions
      .map((o) => String(o?.text ?? o ?? "").trim())
      .filter(Boolean)
      .slice(0, 6);

    if (cleanOptions.length < 2) {
      return res.status(400).json({
        success: false,
        message: "Provide at least 2 options.",
      });
    }
    if (cleanOptions.some((t) => t.length > 100)) {
      return res.status(400).json({
        success: false,
        message: "Each option must be under 100 characters.",
      });
    }

    const hadPollBefore = (post.poll?.options?.length || 0) >= 2;

    post.poll = {
      question: cleanQuestion,
      options: cleanOptions.map((text) => ({ text, votes: 0 })),
      endsAt: endsAt ? new Date(endsAt) : null,
    };

    await post.save();

    if (hadPollBefore) {
      await PollVote.deleteMany({ content: contentId });
    }

    return res.json({ success: true, poll: post.poll });
  } catch (err) {
    console.error("upsertPoll error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not save poll.",
    });
  }
};

exports.deletePoll = async (req, res) => {
  try {
    const { contentId } = req.params;
    if (!isValidObjectId(contentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid content id.",
      });
    }

    const post = await Content.findById(contentId);
    if (!post) {
      return res.status(404).json({
        success: false,
        message: "Post not found.",
      });
    }
    if (String(post.creatorId) !== String(req.user._id)) {
      return res.status(403).json({
        success: false,
        message: "Only the author can delete the poll.",
      });
    }

    post.poll = { question: "", options: [], endsAt: null };
    await post.save();
    await PollVote.deleteMany({ content: contentId });

    return res.json({ success: true });
  } catch (err) {
    console.error("deletePoll error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not delete poll.",
    });
  }
};

exports.getPoll = async (req, res) => {
  try {
    const { contentId } = req.params;
    if (!isValidObjectId(contentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid content id.",
      });
    }

    const post = await Content.findById(contentId).select("poll creatorId");
    if (!post || !post.poll || (post.poll.options || []).length < 2) {
      return res.json({ success: true, poll: null, myVote: null });
    }

    let myVote = null;
    if (req.user?._id) {
      const vote = await PollVote.findOne({
        content: contentId,
        user: req.user._id,
      }).select("optionIndex");
      if (vote) myVote = vote.optionIndex;
    }

    const totalVotes = post.poll.options.reduce(
      (sum, o) => sum + (o.votes || 0),
      0
    );

    return res.json({
      success: true,
      poll: {
        question: post.poll.question,
        options: post.poll.options.map((o) => ({
          text: o.text,
          votes: o.votes || 0,
        })),
        endsAt: post.poll.endsAt,
        totalVotes,
      },
      myVote,
    });
  } catch (err) {
    console.error("getPoll error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not load poll.",
    });
  }
};

exports.vote = async (req, res) => {
  try {
    const { contentId } = req.params;
    const { optionIndex } = req.body;

    if (!isValidObjectId(contentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid content id.",
      });
    }

    const idx = Number(optionIndex);
    if (!Number.isInteger(idx) || idx < 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid option.",
      });
    }

    const post = await Content.findById(contentId);
    if (!post || (post.poll?.options?.length || 0) < 2) {
      return res.status(404).json({
        success: false,
        message: "Poll not found.",
      });
    }
    if (idx >= post.poll.options.length) {
      return res.status(400).json({
        success: false,
        message: "Option out of range.",
      });
    }
    if (post.poll.endsAt && new Date() > new Date(post.poll.endsAt)) {
      return res.status(403).json({
        success: false,
        message: "Poll has ended.",
      });
    }

    const existing = await PollVote.findOne({
      content: contentId,
      user: req.user._id,
    });

    if (existing) {
      if (existing.optionIndex === idx) {
        return res.json({ success: true, myVote: idx });
      }
      post.poll.options[existing.optionIndex].votes = Math.max(
        0,
        (post.poll.options[existing.optionIndex].votes || 0) - 1
      );
      existing.optionIndex = idx;
      post.poll.options[idx].votes = (post.poll.options[idx].votes || 0) + 1;
      await existing.save();
      await post.save();
      return res.json({ success: true, myVote: idx });
    }

    try {
      await PollVote.create({
        content: contentId,
        user: req.user._id,
        optionIndex: idx,
      });
    } catch (err) {
      if (err.code === 11000) {
        return res.json({ success: true, myVote: idx });
      }
      throw err;
    }

    post.poll.options[idx].votes = (post.poll.options[idx].votes || 0) + 1;
    await post.save();

    return res.json({ success: true, myVote: idx });
  } catch (err) {
    console.error("vote error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not record vote.",
    });
  }
};
