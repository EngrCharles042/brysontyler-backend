const User = require("../models_/user");
const Content = require("../models_/content");
const LiveSession = require("../models_/liveSession");
const Subscription = require("../models_/subscription");

exports.getPublicStats = async (req, res) => {
  try {
    const now = new Date();
    const startOfDay = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    );

    const [
      totalCreators,
      totalMembers,
      publishedVideos,
      uploadsToday,
      viewsAgg,
      vipMembers,
      eliteMembers,
    ] = await Promise.all([
      User.countDocuments({
        role: "creator",
        "creatorApproval.status": "approved",
      }),
      User.countDocuments({ role: "fan" }),
      Content.countDocuments({ status: "published" }),
      Content.countDocuments({
        status: "published",
        createdAt: { $gte: startOfDay },
      }),
      Content.aggregate([
        { $match: { status: "published" } },
        {
          $group: {
            _id: null,
            totalViews: { $sum: { $ifNull: ["$views", 0] } },
          },
        },
      ]),
      User.countDocuments({ "membership.plan": "VIP" }),
      User.countDocuments({ "membership.plan": "ELITE" }),
    ]);

    res.json({
      success: true,
      stats: {
        totalCreators,
        totalMembers,
        publishedVideos,
        uploadsToday,
        totalViews: viewsAgg?.[0]?.totalViews || 0,
        premiumMembers: vipMembers + eliteMembers,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

exports.getPublicCreators = async (req, res) => {
  try {
    const limit = Math.min(
      parseInt(req.query.limit, 10) || 12,
      50
    );

    const creators = await User.find({
      role: "creator",
      "creatorApproval.status": "approved",
    })
      .select(
        "name profileImage coverImage bio creatorApplication membership createdAt"
      )
      .limit(limit)
      .sort({ createdAt: -1 });

    const creatorsWithStats = await Promise.all(
      creators.map(async (creator) => {
        const [subscriberCount, contentCount] = await Promise.all([
          Subscription.countDocuments({
            creatorId: creator._id,
            status: "active",
          }),
          Content.countDocuments({
            creatorId: creator._id,
            status: "published",
          }),
        ]);

        return {
          _id: creator._id,
          name: creator.name,
          stageName: creator.creatorApplication?.stageName,
          profileImage: creator.profileImage,
          coverImage: creator.coverImage,
          bio: creator.bio,
          tier: creator.membership?.plan,
          subscriberCount,
          contentCount,
        };
      })
    );

    res.json({
      success: true,
      count: creatorsWithStats.length,
      creators: creatorsWithStats,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

exports.getPublicSearch = async (req, res) => {
  try {
    const { q, category, mediaType } = req.query;
    const limit = Math.min(
      parseInt(req.query.limit, 10) || 24,
      60
    );

    const filter = { status: "published" };

    if (q) {
      const rx = new RegExp(q.trim(), "i");
      filter.$or = [
        { title: rx },
        { description: rx },
        { tags: rx },
      ];
    }

    if (category && category.toLowerCase() !== "all") {
      filter.category = category;
    }

    if (mediaType && ["video", "image"].includes(mediaType)) {
      filter.mediaType = mediaType;
    }

    const content = await Content.find(filter)
      .populate(
        "creatorId",
        "name profileImage creatorApplication.stageName"
      )
      .sort({ createdAt: -1 })
      .limit(limit);

    res.json({
      success: true,
      count: content.length,
      content,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

exports.getPublicCategories = async (req, res) => {
  try {
    const categories = await Content.distinct("category", {
      status: "published",
    });

    res.json({
      success: true,
      categories: categories.filter(Boolean).sort(),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

exports.getPublicLive = async (req, res) => {
  try {
    const sessions = await LiveSession.find({
      isLive: true,
    })
      .populate(
        "creatorId",
        "name profileImage creatorApplication.stageName"
      )
      .sort({ createdAt: -1 })
      .limit(12);

    res.json({
      success: true,
      count: sessions.length,
      sessions,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};
