const User = require("../models_/user");
const Content = require("../models_/content");
const Subscription = require("../models_/subscription");
const Payment = require("../models_/payment");
const Membership = require("../models_/membership");
const Payout = require("../models_/payouts");

const createNotification = require("../utils_/createNotification");

const {
  getCache,
  setCache,
  deleteCacheByPattern,
} = require("../utils_/cache");

const {
  creatorApprovedEmail,
  creatorRejectedEmail,
} = require("../services/emailService");

const { sendEmail } = require("../utils_/mailer");


// ============================================================
// CACHE KEYS
// ============================================================

const CACHE_KEYS = {
  STATS: "admin:stats",
  USERS: "admin:users",
  CONTENT: "admin:content",
  PENDING_CONTENT: "admin:content:pending",
  REVIEWED_CONTENT: "admin:content:reviewed",
  PENDING_CREATORS: "admin:creators:pending",
  FANS: "admin:fans",
  CREATORS: "admin:creators",
  MEMBERSHIPS: "admin:memberships",
};


// ============================================================
// CACHE TTL
// ============================================================

const CACHE_TTL = {
  STATS: 30,
  LISTS: 60,
  PENDING: 30,
};


// Platform revenue = 20% cut on creator-earning payments
// (subscription + tip), 100% on non-creator payments (coin
// purchases, memberships, etc.). Uses stored platformFee when
// present, else PLATFORM_FEE_RATE fallback.
const FEE_RATE = Number(process.env.PLATFORM_FEE_RATE || 0.2);
const CREATOR_EARNING_TYPES = ["subscription", "tip"];

const platformFeeExpr = {
  $cond: [
    { $in: ["$paymentType", CREATOR_EARNING_TYPES] },
    {
      $cond: [
        { $gt: ["$platformFee", 0] },
        "$platformFee",
        { $multiply: ["$amount", FEE_RATE] },
      ],
    },
    "$amount",
  ],
};


// ============================================================
// INVALIDATE ADMIN CACHE
// ============================================================

const invalidateAdminCache = async () => {
  try {
    await deleteCacheByPattern("admin:*");

    console.log("✅ Admin cache invalidated");
  } catch (error) {
    console.error(
      "❌ Failed to invalidate admin cache:",
      error.message
    );
  }
};


// ============================================================
// GET ADMIN STATS
// ============================================================

const applyAdminReadState = (notifications, readIds) => {
  const readSet = new Set(readIds || []);
  return notifications.map((n) => ({
    ...n,
    unread: !readSet.has(n.id),
  }));
};

exports.getStats = async (req, res) => {
  try {

    // Per-admin read state is overlaid on top of (optionally cached)
    // notifications, so marking one read affects only this admin and
    // doesn't invalidate the shared cache.
    const admin = await User.findById(req.user._id)
      .select("adminReadNotifications")
      .lean();
    const readIds = admin?.adminReadNotifications || [];

    // --------------------------------------------------------
    // CHECK REDIS CACHE
    // --------------------------------------------------------

    const cachedStats = await getCache(CACHE_KEYS.STATS);

    if (cachedStats) {

      console.log("⚡ Admin stats served from Redis");

      return res.json({
        ...cachedStats,
        notifications: applyAdminReadState(
          cachedStats.notifications || [],
          readIds
        ),
      });

    }


    // --------------------------------------------------------
    // BASIC STATS
    // --------------------------------------------------------

    const totalFans = await User.countDocuments({
      role: "fan",
    });

    const totalCreators = await User.countDocuments({
      role: "creator",
    });

    const pendingApplications = await User.countDocuments({
      role: "creator",
      "creatorApproval.status": "pending",
    });

    const vipMembers = await User.countDocuments({
      "membership.plan": "VIP",
    });

    const eliteMembers = await User.countDocuments({
      "membership.plan": "ELITE",
    });

    const freeMembers = await User.countDocuments({
      "membership.plan": "FREE",
    });

    const totalBrandVideos = await Content.countDocuments({
      ownerType: "brand",
    });

    const pendingContent = await Content.countDocuments({
      status: "pending_review",
    });

    const publishedVideos = await Content.countDocuments({
      status: "published",
    });

    const featuredVideos = await Content.countDocuments({
      featured: true,
    });

    const draftVideos = await Content.countDocuments({
      status: "draft",
    });

    const scheduledVideos = await Content.countDocuments({
      status: "scheduled",
    });


    // --------------------------------------------------------
    // REVENUE + PAYOUTS
    // --------------------------------------------------------

    const now = new Date();
    const startOfToday = new Date(Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate()
    ));

    const [revenueAgg, pendingPayoutsAgg] = await Promise.all([
      Payment.aggregate([
        {
          $match: {
            paymentStatus: "finished",
          },
        },
        {
          $group: {
            _id: null,
            total: { $sum: platformFeeExpr },
            today: {
              $sum: {
                $cond: [
                  { $gte: ["$createdAt", startOfToday] },
                  platformFeeExpr,
                  0,
                ],
              },
            },
          },
        },
      ]),
      Payout.aggregate([
        {
          $match: { status: "pending" },
        },
        {
          $group: {
            _id: null,
            total: { $sum: "$amount" },
          },
        },
      ]),
    ]);

    const totalRevenue = revenueAgg[0]?.total || 0;
    const todaysRevenue = revenueAgg[0]?.today || 0;
    const pendingPayouts = pendingPayoutsAgg[0]?.total || 0;


    // --------------------------------------------------------
    // PENDING CREATORS
    // --------------------------------------------------------

    const pendingCreators = await User.find({
      role: "creator",
      "creatorApproval.status": "pending",
    })
      .select(
        "name profileImage creatorApplication creatorApproval createdAt"
      )
      .sort({
        createdAt: -1,
      })
      .limit(5)
      .lean();


    // --------------------------------------------------------
    // LATEST USERS
    // --------------------------------------------------------

    const latestUsers = await User.find()
      .select("name role createdAt")
      .sort({
        createdAt: -1,
      })
      .limit(6)
      .lean();


    // --------------------------------------------------------
    // NOTIFICATIONS
    // --------------------------------------------------------

    const notifications = [];


    // --------------------------------------------------------
    // NEW USER SIGNUPS
    // --------------------------------------------------------

    const newUsers = await User.find()
      .select("name role createdAt")
      .sort({
        createdAt: -1,
      })
      .limit(20)
      .lean();


    newUsers.forEach((user) => {

      notifications.push({
        id: `signup-${user._id}`,
        type: "signup",
        title: "New User Registered",
        message: `${user.name} joined as a ${user.role}.`,
        userId: user._id,
        userName: user.name,
        createdAt: user.createdAt,
        unread: true,
      });

    });


    // --------------------------------------------------------
    // CREATOR APPLICATIONS
    // --------------------------------------------------------

    const creatorApplications = await User.find({
      role: "creator",
      "creatorApproval.status": {
        $in: [
          "pending",
          "approved",
          "rejected",
        ],
      },
    })
      .select(
        "name creatorApplication creatorApproval createdAt"
      )
      .sort({
        "creatorApplication.submittedAt": -1,
      })
      .limit(20)
      .lean();


    creatorApplications.forEach((creator) => {

      const submittedAt =
        creator.creatorApplication?.submittedAt ||
        creator.createdAt;


      notifications.push({
        id: `creator-${creator._id}`,
        type: "creator",
        title: "Creator Application Submitted",
        message:
          `${creator.name} submitted a creator application for approval.`,
        userId: creator._id,
        userName: creator.name,
        createdAt: submittedAt,
        unread: true,
      });

    });


    // --------------------------------------------------------
    // CREATOR CONTENT UPLOADS
    // --------------------------------------------------------

    const latestContent = await Content.find({
      ownerType: "creator",
    })
      .populate(
        "creatorId",
        "name"
      )
      .select(
        "title creatorId status createdAt"
      )
      .sort({
        createdAt: -1,
      })
      .limit(20)
      .lean();


    latestContent.forEach((content) => {

      notifications.push({
        id: `content-${content._id}`,
        type: "gallery",
        title: "New Creator Content",
        message:
          `${content.creatorId?.name || "A creator"} uploaded "${content.title}".`,
        userId:
          content.creatorId?._id || null,
        userName:
          content.creatorId?.name ||
          "Unknown Creator",
        contentId: content._id,
        createdAt: content.createdAt,
        unread: true,
      });

    });


    // --------------------------------------------------------
    // MEMBERSHIP UPGRADES
    // --------------------------------------------------------

    const membershipUsers = await User.find({
      "membership.plan": {
        $in: [
          "VIP",
          "ELITE",
        ],
      },
      "membership.startDate": {
        $exists: true,
      },
    })
      .select(
        "name membership updatedAt"
      )
      .sort({
        "membership.startDate": -1,
      })
      .limit(20)
      .lean();


    membershipUsers.forEach((user) => {

      notifications.push({
        id: `membership-${user._id}`,
        type: "membership",
        title: "Membership Upgrade",
        message:
          `${user.name} upgraded to ${user.membership.plan} membership.`,
        userId: user._id,
        userName: user.name,
        plan: user.membership.plan,
        createdAt:
          user.membership.startDate ||
          user.updatedAt,
        unread: true,
      });

    });


    // --------------------------------------------------------
    // FAN CREATOR SUBSCRIPTIONS
    // --------------------------------------------------------

    const subscriptions = await Subscription.find()
      .populate(
        "fanId",
        "name"
      )
      .populate(
        "creatorId",
        "name"
      )
      .sort({
        createdAt: -1,
      })
      .limit(20)
      .lean();


    subscriptions.forEach((subscription) => {

      notifications.push({
        id: `subscription-${subscription._id}`,
        type: "subscription",
        title: "New Creator Subscription",
        message:
          `${subscription.fanId?.name || "A fan"} subscribed to ${subscription.creatorId?.name || "a creator"}.`,
        userId:
          subscription.fanId?._id || null,
        userName:
          subscription.fanId?.name ||
          "Unknown Fan",
        creatorId:
          subscription.creatorId?._id ||
          null,
        creatorName:
          subscription.creatorId?.name ||
          "Unknown Creator",
        amount:
          subscription.amount ||
          0,
        createdAt:
          subscription.createdAt,
        unread: true,
      });

    });


    // --------------------------------------------------------
    // SORT NOTIFICATIONS
    // --------------------------------------------------------

    notifications.sort(
      (a, b) =>
        new Date(b.createdAt) -
        new Date(a.createdAt)
    );


    // --------------------------------------------------------
    // RESPONSE
    // --------------------------------------------------------

    const responseData = {

      success: true,

      stats: {

        totalFans,

        totalCreators,

        pendingApplications,

        vipMembers,

        eliteMembers,

        freeMembers,

        totalBrandVideos,

        pendingContent,

        publishedVideos,

        featuredVideos,

        draftVideos,

        scheduledVideos,

        totalRevenue,

        pendingPayouts,

        todaysRevenue,

      },

      pendingCreators,

      latestUsers,

      notifications:
        notifications.slice(0, 50),

    };


    // --------------------------------------------------------
    // SAVE TO REDIS
    // --------------------------------------------------------

    await setCache(
      CACHE_KEYS.STATS,
      responseData,
      CACHE_TTL.STATS
    );


    console.log(
      "💾 Admin stats saved to Redis"
    );


    return res.json({
      ...responseData,
      notifications: applyAdminReadState(
        responseData.notifications,
        readIds
      ),
    });

  } catch (err) {

    console.error(
      "ADMIN STATS ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }
};


// ============================================================
// GET ALL USERS
// ============================================================

exports.getAllUsers = async (req, res) => {

  try {

    const cachedUsers =
      await getCache(
        CACHE_KEYS.USERS
      );


    if (cachedUsers) {

      console.log(
        "⚡ Admin users served from Redis"
      );

      return res.json(
        cachedUsers
      );

    }


    const users =
      await User.find()
        .select("-password")
        .sort({
          createdAt: -1,
        })
        .lean();


    const responseData = {

      success: true,

      users,

    };


    await setCache(
      CACHE_KEYS.USERS,
      responseData,
      CACHE_TTL.LISTS
    );


    return res.json(
      responseData
    );

  } catch (err) {

    console.error(
      "GET ALL USERS ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// GET ALL CONTENT
// ============================================================

exports.getAllContent = async (req, res) => {

  try {

    const cachedContent =
      await getCache(
        CACHE_KEYS.CONTENT
      );


    if (cachedContent) {

      console.log(
        "⚡ Admin content served from Redis"
      );

      return res.json(
        cachedContent
      );

    }


    const content =
      await Content.find()
        .populate(
          "creatorId",
          "name email profileImage"
        )
        .populate(
          "approvedCollaborators",
          "name"
        )
        .sort({
          createdAt: -1,
        })
        .lean();


    const responseData = {

      success: true,

      content,

    };


    await setCache(
      CACHE_KEYS.CONTENT,
      responseData,
      CACHE_TTL.LISTS
    );


    return res.json(
      responseData
    );

  } catch (err) {

    console.error(
      "GET ALL CONTENT ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// APPROVE CONTENT
// ============================================================

exports.approveContent = async (req, res) => {

  try {

    const content =
      await Content.findById(
        req.params.id
      );


    if (!content) {

      return res.status(404).json({

        success: false,

        error:
          "Content not found.",

      });

    }


    if (
      content.status !==
      "pending_review"
    ) {

      return res.status(400).json({

        success: false,

        message:
          "Only pending review content can be approved.",

      });

    }


    content.status =
      "scheduled";

    content.reviewedBy =
      req.user._id;

    content.reviewedAt =
      new Date();


    await content.save();


    // Get creator
    const creator =
      await User.findById(
        content.creatorId
      );


    // Create notification
    if (creator) {

      await createNotification({

        recipient:
          creator._id,

        sender:
          req.user?._id ||
          null,

        type:
          "creator_content_approved",

        title:
          "Content Approved",

        message:
          "Your content has been approved and is now scheduled for publication.",

        link:
          "/dashboard/content",

      });

    }


    // Invalidate cache
    await invalidateAdminCache();


    return res.json({

      success: true,

      message:
        "Content approved successfully.",

      content,

    });

  } catch (err) {

    console.error(
      "APPROVE CONTENT ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// REJECT CONTENT
// ============================================================

exports.rejectContent = async (req, res) => {

  try {

    const content =
      await Content.findById(
        req.params.id
      );


    if (!content) {

      return res.status(404).json({

        success: false,

        error:
          "Content not found.",

      });

    }


    if (
      content.status !==
      "pending_review"
    ) {

      return res.status(400).json({

        success: false,

        message:
          "Only pending review content can be rejected.",

      });

    }


    content.status =
      "rejected";

    content.reviewComment =
      req.body.comment || "";

    content.reviewedBy =
      req.user._id;

    content.reviewedAt =
      new Date();


    await content.save();


    // Get creator
    const creator =
      await User.findById(
        content.creatorId
      );


    // Create notification
    if (creator) {

      await createNotification({

        recipient:
          creator._id,

        sender:
          req.user?._id ||
          null,

        type:
          "creator_content_rejected",

        title:
          "Content Rejected",

        message:
          content.reviewComment

            ? `Your content was rejected. Reason: ${content.reviewComment}`

            : "Your content was rejected. Please review the feedback.",

        link:
          "/dashboard/content",

      });

    }


    // Invalidate cache
    await invalidateAdminCache();


    return res.json({

      success: true,

      message:
        "Content rejected.",

      content,

    });

  } catch (err) {

    console.error(
      "REJECT CONTENT ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// GET PENDING CONTENT
// ============================================================

exports.getPendingContent = async (req, res) => {

  try {

    const cachedContent =
      await getCache(
        CACHE_KEYS.PENDING_CONTENT
      );


    if (cachedContent) {

      console.log(
        "⚡ Pending content served from Redis"
      );

      return res.json(
        cachedContent
      );

    }


    const content =
      await Content.find({

        status: {

          $in: [
            "pending_review",
            "pending",
          ],

        },

      })
        .populate(
          "creatorId",
          "name email profileImage creatorApplication"
        )
        .sort({
          createdAt: -1,
        })
        .lean();


    const responseData = {

      success: true,

      content,

    };


    await setCache(

      CACHE_KEYS.PENDING_CONTENT,

      responseData,

      CACHE_TTL.PENDING

    );


    return res.json(
      responseData
    );

  } catch (err) {

    console.error(
      "GET PENDING CONTENT ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// REQUEST CONTENT CHANGES
// ============================================================

exports.requestChanges = async (req, res) => {

  try {

    const content =
      await Content.findById(
        req.params.id
      );


    if (!content) {

      return res.status(404).json({

        success: false,

        error:
          "Content not found.",

      });

    }


    content.status =
      "changes_requested";

    content.reviewComment =
      req.body.comment || "";

    content.reviewedBy =
      req.user._id;

    content.reviewedAt =
      new Date();


    await content.save();


    await invalidateAdminCache();


    return res.json({

      success: true,

      message:
        "Changes requested.",

      content,

    });

  } catch (err) {

    console.error(
      "REQUEST CHANGES ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// PUBLISH SCHEDULED CONTENT
// ============================================================

exports.publishScheduledContent = async (req, res) => {

  try {

    const contents =
      await Content.find({

        status:
          "scheduled",

        releaseDate: {

          $lte:
            new Date(),

        },

      });


    for (
      const content of contents
    ) {

      content.status =
        "published";

      await content.save();

    }


    await invalidateAdminCache();


    return res.json({

      success: true,

      published:
        contents.length,

    });

  } catch (err) {

    console.error(
      "PUBLISH SCHEDULED CONTENT ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// APPROVE CREATOR
// ============================================================

exports.approveCreator = async (req, res) => {

  try {

    const user =
      await User.findById(
        req.params.id
      );


    if (!user) {

      return res.status(404).json({

        success: false,

        error:
          "Creator not found.",

      });

    }


    if (
      user.role !==
      "creator"
    ) {

      return res.status(400).json({

        success: false,

        error:
          "User is not a creator.",

      });

    }


    if (
      !user.creatorApproval
    ) {

      user.creatorApproval = {};

    }


    user.creatorApproval.status =
      "approved";

    user.creatorApproval.reviewedAt =
      new Date();

    user.creatorApproval.rejectionReason =
      "";


    await user.save();


    await createNotification({

      recipient:
        user._id,

      sender:
        req.user?._id ||
        null,

      type:
        "creator_application_approved",

      title:
        "Creator Application Approved",

      message:
        "Congratulations! Your creator application has been approved.",

      link:
        "/dashboard",

    });


    await creatorApprovedEmail(
      user
    );


    await invalidateAdminCache();


    return res.json({

      success: true,

      message:
        "Creator approved successfully.",

      creatorApproval:
        user.creatorApproval,

    });

  } catch (err) {

    console.error(
      "APPROVE CREATOR ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// REJECT CREATOR
// ============================================================

exports.rejectCreator = async (req, res) => {

  try {

    const user =
      await User.findById(
        req.params.id
      );


    if (!user) {

      return res.status(404).json({

        success: false,

        error:
          "Creator not found.",

      });

    }


    if (
      user.role !==
      "creator"
    ) {

      return res.status(400).json({

        success: false,

        error:
          "User is not a creator.",

      });

    }


    const rejectionReason =
      req.body.reason || "";


    if (
      !user.creatorApproval
    ) {

      user.creatorApproval = {};

    }


    user.creatorApproval.status =
      "rejected";

    user.creatorApproval.reviewedAt =
      new Date();

    user.creatorApproval.rejectionReason =
      rejectionReason;


    await user.save();


    await createNotification({

      recipient:
        user._id,

      sender:
        req.user?._id ||
        null,

      type:
        "creator_application_rejected",

      title:
        "Creator Application Rejected",

      message:
        rejectionReason

          ? `Your creator application was rejected. Reason: ${rejectionReason}`

          : "Your creator application was rejected.",

      link:
        "/dashboard",

    });


    await creatorRejectedEmail(
      user,
      rejectionReason
    );


    await invalidateAdminCache();


    return res.json({

      success: true,

      message:
        "Creator rejected successfully.",

      creatorApproval:
        user.creatorApproval,

    });

  } catch (err) {

    console.error(
      "REJECT CREATOR ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// GET PENDING CREATORS
// ============================================================

exports.getPendingCreators = async (req, res) => {

  try {

    const cachedCreators =
      await getCache(
        CACHE_KEYS.PENDING_CREATORS
      );


    if (cachedCreators) {

      console.log(
        "⚡ Pending creators served from Redis"
      );

      return res.json(
        cachedCreators
      );

    }


    const creators =
      await User.find({

        role:
          "creator",

        "creatorApproval.status":
          "pending",

      })
        .select(
          `
          name
          email
          profileImage
          country
          state
          city
          bio
          createdAt
          didit
          isKYCVerified
          kycStatus
          creatorApplication
          creatorApproval
          `
        )
        .sort({

          "creatorApplication.submittedAt":
            -1,

        })
        .lean();


    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [approvedToday, rejectedTotal] = await Promise.all([
      User.countDocuments({
        role: "creator",
        "creatorApproval.status": "approved",
        "creatorApproval.reviewedAt": { $gte: startOfToday },
      }),
      User.countDocuments({
        role: "creator",
        "creatorApproval.status": "rejected",
      }),
    ]);

    const responseData = {

      success: true,

      count:
        creators.length,

      creators,

      approvedToday,

      rejectedTotal,

    };


    await setCache(

      CACHE_KEYS.PENDING_CREATORS,

      responseData,

      CACHE_TTL.PENDING

    );


    return res.json(
      responseData
    );

  } catch (err) {

    console.error(
      "GET PENDING CREATORS ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// GET ALL FANS
// ============================================================

exports.getAllFans = async (req, res) => {

  try {

    const cachedFans =
      await getCache(
        CACHE_KEYS.FANS
      );


    if (cachedFans) {

      console.log(
        "⚡ Fans served from Redis"
      );

      return res.json(
        cachedFans
      );

    }


    const fans = await User.find({ role: "fan" })
      .select("-password")
      .sort({ createdAt: -1 })
      .lean();

    const fanIds = fans.map((f) => f._id);

    const spendByUser = await Payment.aggregate([
      {
        $match: {
          userId: { $in: fanIds },
          paymentStatus: "finished",
        },
      },
      {
        $group: {
          _id: "$userId",
          totalSpent: { $sum: "$amount" },
        },
      },
    ]);

    const spendMap = new Map(
      spendByUser.map((s) => [String(s._id), s.totalSpent])
    );

    const enrichedFans = fans.map((f) => ({
      ...f,
      totalSpent: spendMap.get(String(f._id)) || 0,
    }));

    const responseData = {
      success: true,
      fans: enrichedFans,
    };

    await setCache(CACHE_KEYS.FANS, responseData, CACHE_TTL.LISTS);

    return res.json(responseData);
  } catch (err) {
    console.error("GET ALL FANS ERROR:", err);

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// GET ALL CREATORS
// ============================================================

exports.getAllCreators = async (req, res) => {

  try {

    const cachedCreators =
      await getCache(
        CACHE_KEYS.CREATORS
      );


    if (cachedCreators) {

      console.log(
        "⚡ Creators served from Redis"
      );

      return res.json(
        cachedCreators
      );

    }


    const creators =
      await User.find({

        role:
          "creator",

      })
        .select("-password")
        .sort({
          createdAt: -1,
        })
        .lean();

    const creatorIds = creators.map((c) => c._id);

    const [subscriberCounts, contentCounts] = await Promise.all([
      Subscription.aggregate([
        {
          $match: {
            creatorId: { $in: creatorIds },
            status: "active",
          },
        },
        {
          $group: {
            _id: "$creatorId",
            count: { $sum: 1 },
          },
        },
      ]),
      Content.aggregate([
        {
          $match: {
            creatorId: { $in: creatorIds },
            ownerType: "creator",
            status: "published",
          },
        },
        {
          $group: {
            _id: "$creatorId",
            videos: {
              $sum: {
                $cond: [{ $eq: ["$mediaType", "video"] }, 1, 0],
              },
            },
            images: {
              $sum: {
                $cond: [{ $eq: ["$mediaType", "image"] }, 1, 0],
              },
            },
          },
        },
      ]),
    ]);

    const subMap = new Map(
      subscriberCounts.map((s) => [String(s._id), s.count])
    );
    const contentMap = new Map(
      contentCounts.map((c) => [
        String(c._id),
        { videos: c.videos, images: c.images },
      ])
    );

    const enrichedCreators = creators.map((c) => ({
      ...c,
      subscribersCount: subMap.get(String(c._id)) || 0,
      videosCount: contentMap.get(String(c._id))?.videos || 0,
      imagesCount: contentMap.get(String(c._id))?.images || 0,
    }));

    const responseData = {

      success: true,

      creators: enrichedCreators,

    };


    await setCache(

      CACHE_KEYS.CREATORS,

      responseData,

      CACHE_TTL.LISTS

    );


    return res.json(
      responseData
    );

  } catch (err) {

    console.error(
      "GET ALL CREATORS ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// GET MEMBERSHIPS
// ============================================================

exports.getMemberships = async (req, res) => {

  try {

    const cachedMemberships =
      await getCache(
        CACHE_KEYS.MEMBERSHIPS
      );


    if (cachedMemberships) {

      console.log(
        "⚡ Memberships served from Redis"
      );

      return res.json(
        cachedMemberships
      );

    }


    const members =
      await User.find({

        role:
          "fan",

      })
        .select("-password")
        .sort({
          createdAt: -1,
        })
        .lean();


    const stats = {

      total:
        members.length,

      free:
        members.filter(
          (m) =>
            m.membership?.plan ===
            "FREE"
        ).length,

      vip:
        members.filter(
          (m) =>
            m.membership?.plan ===
            "VIP"
        ).length,

      elite:
        members.filter(
          (m) =>
            m.membership?.plan ===
            "ELITE"
        ).length,

      active:
        members.filter(
          (m) =>
            m.membership?.status ===
            "active"
        ).length,

      expired:
        members.filter(
          (m) =>
            m.membership?.status ===
            "expired"
        ).length,

    };


    const responseData = {

      success: true,

      members,

      stats,

    };


    await setCache(

      CACHE_KEYS.MEMBERSHIPS,

      responseData,

      CACHE_TTL.LISTS

    );


    return res.json(
      responseData
    );

  } catch (err) {

    console.error(
      "GET MEMBERSHIPS ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// DELETE USER
// ============================================================

exports.deleteUser = async (req, res) => {

  try {

    const {
      id,
    } = req.params;


    const user =
      await User.findById(
        id
      );


    if (!user) {

      return res.status(404).json({

        success: false,

        message:
          "User not found",

      });

    }


    await User.findByIdAndDelete(
      id
    );


    await invalidateAdminCache();


    return res.json({

      success: true,

      message:
        "User deleted successfully",

    });

  } catch (err) {

    console.error(
      "DELETE USER ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};


// ============================================================
// GET REVIEWED CONTENT
// ============================================================

exports.getReviewedContent = async (req, res) => {

  try {

    const cachedContent =
      await getCache(
        CACHE_KEYS.REVIEWED_CONTENT
      );


    if (cachedContent) {

      console.log(
        "⚡ Reviewed content served from Redis"
      );

      return res.json(
        cachedContent
      );

    }


    const content =
      await Content.find({

        status: {

          $in: [

            "scheduled",

            "published",

            "rejected",

            "changes_requested",

          ],

        },

      })
        .populate(

          "creatorId",

          "name creatorApplication profileImage"

        )
        .sort({

          reviewedAt:
            -1,

        })
        .lean();


    const responseData = {

      success: true,

      content,

    };


    await setCache(

      CACHE_KEYS.REVIEWED_CONTENT,

      responseData,

      CACHE_TTL.LISTS

    );


    return res.json(
      responseData
    );

  } catch (err) {

    console.error(
      "GET REVIEWED CONTENT ERROR:",
      err
    );

    return res.status(500).json({

      success: false,

      error: err.message,

    });

  }

};

// ============================================================
// GET ALL PAYOUT REQUESTS
// ============================================================

exports.getAllPayouts = async (req, res) => {
  try {
    const payouts = await Payout.find()
      .populate(
        "creatorId",
        "name email profileImage"
      )
      .populate(
        "processedBy",
        "name email"
      )
      .sort({
        createdAt: -1,
      })
      .lean();

    return res.json({
      success: true,
      count: payouts.length,
      payouts,
    });

  } catch (err) {
    console.error(
      "GET ALL PAYOUTS ERROR:",
      err
    );

    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

// ============================================================
// GET PAYOUT STATS
// ============================================================

exports.getPayoutStats = async (req, res) => {
  try {
    const [
      totalRequests,
      pending,
      approved,
      processing,
      paid,
      declined,
    ] = await Promise.all([
      Payout.countDocuments(),

      Payout.countDocuments({
        status: "pending",
      }),

      Payout.countDocuments({
        status: "approved",
      }),

      Payout.countDocuments({
        status: "processing",
      }),

      Payout.countDocuments({
        status: "paid",
      }),

      Payout.countDocuments({
        status: "declined",
      }),
    ]);

    const amountStats =
      await Payout.aggregate([
        {
          $group: {
            _id: null,

            totalRequested: {
              $sum: "$amount",
            },

            totalPaid: {
              $sum: {
                $cond: [
                  {
                    $eq: [
                      "$status",
                      "paid",
                    ],
                  },
                  "$amount",
                  0,
                ],
              },
            },

            totalPending: {
              $sum: {
                $cond: [
                  {
                    $eq: [
                      "$status",
                      "pending",
                    ],
                  },
                  "$amount",
                  0,
                ],
              },
            },
          },
        },
      ]);

    const amounts =
      amountStats[0] || {
        totalRequested: 0,
        totalPaid: 0,
        totalPending: 0,
      };

    return res.json({
      success: true,

      stats: {
        totalRequests,
        pending,
        approved,
        processing,
        paid,
        declined,

        totalRequested:
          amounts.totalRequested,

        totalPaid:
          amounts.totalPaid,

        totalPending:
          amounts.totalPending,
      },
    });

  } catch (err) {
    console.error(
      "GET PAYOUT STATS ERROR:",
      err
    );

    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

// ============================================================
// APPROVE PAYOUT
// ============================================================

exports.approvePayout = async (req, res) => {
  try {
    const payout =
      await Payout.findById(
        req.params.id
      );

    if (!payout) {
      return res.status(404).json({
        success: false,
        error: "Payout request not found.",
      });
    }

    if (
      payout.status !== "pending"
    ) {
      return res.status(400).json({
        success: false,
        error:
          "Only pending payouts can be approved.",
      });
    }

    payout.status = "approved";

    payout.processedBy =
      req.user?._id || null;

    payout.processedAt =
      new Date();

    await payout.save();

    return res.json({
      success: true,
      message:
        "Payout approved successfully.",
      payout,
    });

  } catch (err) {
    console.error(
      "APPROVE PAYOUT ERROR:",
      err
    );

    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

// ============================================================
// DECLINE PAYOUT
// ============================================================

exports.declinePayout = async (req, res) => {
  try {
    const payout =
      await Payout.findById(
        req.params.id
      );

    if (!payout) {
      return res.status(404).json({
        success: false,
        error: "Payout request not found.",
      });
    }

    if (
      payout.status !== "pending"
    ) {
      return res.status(400).json({
        success: false,
        error:
          "Only pending payouts can be declined.",
      });
    }

    const reason =
      req.body.reason || "";

    // Fan wallet withdrawals reserve funds from walletBalance when the
    // request is created, so a decline must return them. Creator
    // earnings payouts are backed by lifetimeEarnings math, not a
    // held balance, so nothing to refund there.
    if (payout.kind === "fan_wallet") {
      const fan = await User.findById(payout.creatorId);
      if (fan) {
        fan.walletBalance =
          Number(fan.walletBalance || 0) + payout.amount;
        await fan.save();
      }
    }

    payout.status = "declined";

    payout.rejectionReason =
      reason;

    payout.processedBy =
      req.user?._id || null;

    payout.processedAt =
      new Date();

    await payout.save();

    return res.json({
      success: true,
      message:
        "Payout declined successfully.",
      payout,
    });

  } catch (err) {
    console.error(
      "DECLINE PAYOUT ERROR:",
      err
    );

    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

// ============================================================
// MARK PAYOUT AS PROCESSING
// ============================================================

exports.processPayout = async (req, res) => {
  try {
    const payout =
      await Payout.findById(
        req.params.id
      );

    if (!payout) {
      return res.status(404).json({
        success: false,
        error: "Payout request not found.",
      });
    }

    if (
      payout.status !== "approved"
    ) {
      return res.status(400).json({
        success: false,
        error:
          "Only approved payouts can be processed.",
      });
    }

    payout.status =
      "processing";

    await payout.save();

    return res.json({
      success: true,
      message:
        "Payout is now being processed.",
      payout,
    });

  } catch (err) {
    console.error(
      "PROCESS PAYOUT ERROR:",
      err
    );

    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

// ============================================================
// MARK PAYOUT AS PAID
// ============================================================

exports.completePayout = async (req, res) => {
  try {
    const payout =
      await Payout.findById(
        req.params.id
      );

    if (!payout) {
      return res.status(404).json({
        success: false,
        error: "Payout request not found.",
      });
    }

    if (
      ![
        "approved",
        "processing",
      ].includes(payout.status)
    ) {
      return res.status(400).json({
        success: false,
        error:
          "Only approved or processing payouts can be marked as paid.",
      });
    }

    payout.status = "paid";

    payout.transactionId =
      req.body.transactionId ||
      payout.transactionId ||
      "";

    payout.processedBy =
      req.user?._id || null;

    payout.processedAt =
      new Date();

    await payout.save();

    return res.json({
      success: true,
      message:
        "Payout marked as paid.",
      payout,
    });

  } catch (err) {
    console.error(
      "COMPLETE PAYOUT ERROR:",
      err
    );

    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

// ============================================================
// GET ADMIN REPORTS
// ============================================================


exports.getAdminReports = async (req, res) => {
  try {
    const range = Math.max(
      Number(req.query.range) || 30,
      1
    );

    const now = new Date();

    const startDate = new Date(now);

    if (range === 365) {
      startDate.setFullYear(
        now.getFullYear() - 1
      );
    } else {
      startDate.setDate(
        now.getDate() - range
      );
    }

    // Previous period
    const previousStartDate = new Date(
      startDate
    );

    previousStartDate.setDate(
      previousStartDate.getDate() - range
    );

    // ============================================================
    // BASIC COUNTS
    // ============================================================

    const [
      totalUsers,
      totalCreators,
      totalFans,
      publishedVideos,
      totalVideoViews,
      newUsers,
      newPublishedVideos,
      activeMemberships,
    ] = await Promise.all([

      User.countDocuments(),

      User.countDocuments({
        role: "creator",
      }),

      User.countDocuments({
        role: "fan",
      }),

      Content.countDocuments({
        status: "published",
        mediaType: "video",
      }),

      Content.aggregate([
        {
          $match: {
            mediaType: "video",
          },
        },
        {
          $group: {
            _id: null,
            total: {
              $sum: "$views",
            },
          },
        },
      ]),

      User.countDocuments({
        createdAt: {
          $gte: startDate,
        },
      }),

      Content.countDocuments({
        status: "published",
        mediaType: "video",
        createdAt: {
          $gte: startDate,
        },
      }),

      Membership.countDocuments({
        status: "active",
      }),

    ]);

    // ============================================================
    // REVENUE
    // ============================================================

    const revenueResult =
      await Payment.aggregate([
        {
          $match: {
            completed: true,

            createdAt: {
              $gte: startDate,
            },
          },
        },

        {
          $group: {
            _id: null,

            total: {
              $sum: platformFeeExpr,
            },
          },
        },
      ]);

    const platformRevenue =
      revenueResult[0]?.total || 0;

    // ============================================================
    // PREVIOUS PERIOD REVENUE
    // ============================================================

    const previousRevenueResult =
      await Payment.aggregate([
        {
          $match: {
            completed: true,

            createdAt: {
              $gte: previousStartDate,
              $lt: startDate,
            },
          },
        },

        {
          $group: {
            _id: null,

            total: {
              $sum: platformFeeExpr,
            },
          },
        },
      ]);

    const previousRevenue =
      previousRevenueResult[0]?.total || 0;

    let revenueChange = 0;

    if (previousRevenue > 0) {
      revenueChange =
        (
          (
            platformRevenue -
            previousRevenue
          ) /
          previousRevenue
        ) *
        100;
    }

    revenueChange =
      Number(
        revenueChange.toFixed(1)
      );

    // ============================================================
    // VIDEO VIEWS
    // ============================================================

    const videoViews =
      totalVideoViews[0]?.total || 0;

    // ============================================================
    // TOP CREATORS
    // ============================================================

    const topCreators =
      await Content.aggregate([

        {
          $match: {
            ownerType: "creator",
            status: "published",
          },
        },

        {
          $group: {
            _id: "$creatorId",

            videos: {
              $sum: {
                $cond: [
                  { $eq: ["$mediaType", "video"] },
                  1,
                  0,
                ],
              },
            },

            images: {
              $sum: {
                $cond: [
                  { $eq: ["$mediaType", "image"] },
                  1,
                  0,
                ],
              },
            },

            views: {
              $sum: "$views",
            },
          },
        },

        {
          $lookup: {
            from: "users",
            localField: "_id",
            foreignField: "_id",
            as: "creator",
          },
        },

        {
          $unwind: {
            path: "$creator",
            preserveNullAndEmptyArrays: true,
          },
        },

        {
          $project: {
            _id: 0,

            name: {
              $ifNull: [
                "$creator.name",
                "Unknown Creator",
              ],
            },

            videos: 1,

            images: 1,

            views: 1,
          },
        },

        {
          $sort: {
            views: -1,
          },
        },

        {
          $limit: 10,
        },

      ]);

    // ============================================================
    // REVENUE CHART
    // ============================================================

    const revenueChart =
      await Payment.aggregate([

        {
          $match: {
            completed: true,

            createdAt: {
              $gte: startDate,
            },
          },
        },

        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$createdAt",
              },
            },

            revenue: {
              $sum: platformFeeExpr,
            },
          },
        },

        {
          $sort: {
            "_id": 1,
          },
        },

      ]);

    // ============================================================
    // MEMBERSHIP GROWTH
    // ============================================================

    const membershipGrowth =
      await Membership.aggregate([

        {
          $match: {
            createdAt: {
              $gte: startDate,
            },
          },
        },

        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$createdAt",
              },
            },

            memberships: {
              $sum: 1,
            },
          },
        },

        {
          $sort: {
            "_id": 1,
          },
        },

      ]);

    // ============================================================
    // RESPONSE
    // ============================================================

    return res.json({

      success: true,

      range,

      stats: {

        platformRevenue,

        revenueChange,

        totalUsers,

        totalCreators,

        totalFans,

        newUsers,

        videoViews,

        publishedVideos,

        newPublishedVideos,

        activeMemberships,

      },

      topCreators,

      revenueChart,

      membershipGrowth,

    });

  } catch (error) {

    console.error(
      "GET ADMIN REPORTS ERROR:",
      error
    );

    return res.status(500).json({

      success: false,

      error: error.message,

    });

  }
};

exports.manualUpgradeMembership = async (req, res) => {
  try {
    const { id } = req.params;

    const {
      plan,
      duration = 30,
    } = req.body;

    if (!["VIP", "ELITE"].includes(plan)) {
      return res.status(400).json({
        success: false,
        message: "Invalid membership plan.",
      });
    }

    const user = await User.findById(id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Fan not found.",
      });
    }

    if (user.role !== "fan") {
      return res.status(400).json({
        success: false,
        message: "Membership can only be assigned to fans.",
      });
    }

    const startDate = new Date();

    const endDate = new Date(startDate);

    endDate.setDate(endDate.getDate() + Number(duration));

    let membership =
      await Membership.findOne({
        userId: user._id,
      });

    if (!membership) {
      membership = await Membership.create({
        userId: user._id,
        plan,
        amount: 0,
        currency: "USD",
        provider: "ADMIN",
        status: "active",
        paymentStatus: "manual",
        orderId: `ADMIN_${Date.now()}_${user._id}`,
        startDate,
        endDate,
      });
    } else {
      membership.plan = plan;
      membership.amount = 0;
      membership.provider = "ADMIN";
      membership.status = "active";
      membership.paymentStatus = "manual";
      membership.startDate = startDate;
      membership.endDate = endDate;

      await membership.save();
    }

    user.membership = {
      plan,
      status: "active",
      startDate,
      endDate,
    };

    await user.save();

    return res.json({
      success: true,
      message: `${user.name} upgraded to ${plan}.`,
      membership,
      user,
    });
  } catch (err) {
    console.error(
      "MANUAL MEMBERSHIP ERROR:",
      err
    );

    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

const paymentService = require("../payments/payment.service");

exports.getBankTransferReceipts = async (req, res) => {
    try {


       const payments = await Payment.find({
    paymentProvider: "bank_transfer",
    paymentStatus: "pending_verification",
    "bankTransfer.receiptStatus": "uploaded",
})
.populate("userId", "name email profileImage")
.sort({ createdAt: -1 });

console.log(payments);

        return res.json({
            success: true,
            payments,
        });

    } catch (err) {

        return res.status(500).json({
            success: false,
            message: err.message,
        });

    }
};


exports.approveBankTransferReceipt = async (req, res) => {

    try {

        const payment =
            await Payment.findById(req.params.id);

        if (!payment) {
            return res.status(404).json({
                success: false,
                message: "Payment not found.",
            });
        }

        if (payment.paymentProvider !== "bank_transfer") {
            return res.status(400).json({
                success: false,
                message: "Not a bank transfer payment.",
            });
        }

        if (payment.completed) {
            return res.status(400).json({
                success: false,
                message: "Payment already completed.",
            });
        }

       payment.paymentStatus = "finished";

payment.bankTransfer.receiptStatus = "approved";

payment.bankTransfer.verifiedAt = new Date();

payment.bankTransfer.verifiedBy = req.user._id;

await payment.save();

await paymentService.completePayment(payment);

        return res.json({
            success: true,
            message: "Receipt approved successfully.",
        });

    } catch (err) {

        return res.status(500).json({
            success: false,
            message: err.message,
        });

    }

};

exports.rejectBankTransferReceipt = async (req, res) => {

    try {

        const { reason } = req.body;

        const payment =
            await Payment.findById(req.params.id);

        if (!payment) {
            return res.status(404).json({
                success: false,
                message: "Payment not found.",
            });
        }

        payment.paymentStatus = "rejected";

payment.bankTransfer.receiptStatus = "rejected";

payment.bankTransfer.rejectionReason = reason || "";

await payment.save();


        return res.json({
            success: true,
            message: "Receipt rejected.",
        });

    } catch (err) {

        return res.status(500).json({
            success: false,
            message: err.message,
        });

    }

};

const { AccessToken } = require("livekit-server-sdk");
const LiveSession = require("../models_/liveSession");

// ============================================
// CREATE LIVE
// ============================================

exports.createAdminLiveSession = async (req, res) => {
  try {
    const {
      title,
      description,
      category,
    } = req.body;

    if (!title) {
      return res.status(400).json({
        success: false,
        message: "Session title is required.",
      });
    }

    const existingSession = await LiveSession.findOne({
      creatorId: req.user._id,
      isLive: true,
      isAdminLive: true,
    });

    if (existingSession) {
      return res.status(400).json({
        success: false,
        message: "You already have an active admin live session.",
      });
    }

    const roomName = `admin-live-${Date.now()}`;

    const token = new AccessToken(
      process.env.LIVEKIT_API_KEY,
      process.env.LIVEKIT_API_SECRET,
      {
        identity: req.user.name,
      }
    );

    token.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
    });

    const jwt = await token.toJwt();

    const session = await LiveSession.create({
      creatorId: req.user._id,
      roomName,
      title,
      description,
      category,
      isAdminLive: true,
      isLive: true,
    });

    return res.status(201).json({
      success: true,
      session,
      token: jwt,
      roomName,
      joinUrl: `${process.env.LIVEKIT_URL}/${roomName}`,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// ============================================
// MY LIVE SESSIONS
// ============================================

exports.getAdminLiveSessions = async (req, res) => {
  try {
    const sessions = await LiveSession.find({
      creatorId: req.user._id,
    }).sort({
      createdAt: -1,
    });

    return res.json({
      success: true,
      sessions,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// ============================================
// CURRENT LIVE
// ============================================

exports.getCurrentAdminLive = async (req, res) => {
  try {
    const session = await LiveSession.findOne({
      creatorId: req.user._id,
      isLive: true,
    });

    return res.json({
      success: true,
      session,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// ============================================
// LIVE STATS
// ============================================

exports.getAdminLiveStats = async (req, res) => {
  try {
    const sessions = await LiveSession.find({
      creatorId: req.user._id,
    });

    const stats = {
      totalStreams: sessions.length,
      totalViews: sessions.reduce(
        (sum, s) => sum + (s.totalViews || s.viewers || 0),
        0
      ),
      totalTips: sessions.reduce(
        (sum, s) => sum + (s.totalTips || 0),
        0
      ),
      followersWatching: sessions
        .filter((s) => s.isLive)
        .reduce((sum, s) => sum + (s.viewers || 0), 0),
    };

    return res.json({
      success: true,
      stats,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

// ============================================
// END LIVE
// ============================================

exports.endAdminLiveSession = async (req, res) => {
  try {
    const session = await LiveSession.findById(req.params.id);

    if (!session) {
      return res.status(404).json({
        success: false,
        message: "Live session not found.",
      });
    }

    if (
      session.creatorId.toString() !==
      req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        message: "Unauthorized.",
      });
    }

    session.isLive = false;

    await session.save();

    return res.json({
      success: true,
      message: "Live session ended.",
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};



exports.getAdminLiveSessionById = async (req, res) => {
  try {
    const session = await LiveSession.findById(req.params.id);

    if (!session) {
      return res.status(404).json({
        success: false,
        message: "Live session not found.",
      });
    }

    return res.json({
      success: true,
      session,
    });

  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

exports.joinAdminLiveSession = async (req, res) => {
  try {
    const session = await LiveSession.findById(req.params.id);

    if (!session) {
      return res.status(404).json({
        success: false,
        message: "Live session not found.",
      });
    }

    if (!session.isLive) {
      return res.status(400).json({
        success: false,
        message: "This live session has ended.",
      });
    }

    const token = new AccessToken(
      process.env.LIVEKIT_API_KEY,
      process.env.LIVEKIT_API_SECRET,
      {
        identity: req.user.name,
      }
    );

    token.addGrant({
      roomJoin: true,
      room: session.roomName,
      canPublish: true,
      canSubscribe: true,
    });

    session.viewers += 1;
    await session.save();

    return res.json({
      success: true,
      token: await token.toJwt(),
      roomName: session.roomName,
      session,
    });

  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};

exports.leaveAdminLiveSession = async (req, res) => {
  try {
    const session = await LiveSession.findById(req.params.id);

    if (!session) {
      return res.status(404).json({
        success: false,
        message: "Live session not found.",
      });
    }

    if (session.viewers > 0) {
      session.viewers -= 1;
    }

    await session.save();

    return res.json({
      success: true,
      message: "Left live session.",
    });

  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};
exports.markNotificationRead = async (req, res) => {
  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({
        success: false,
        error: "Notification id is required.",
      });
    }

    await User.updateOne(
      { _id: req.user._id },
      { $addToSet: { adminReadNotifications: id } }
    );

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};


// ============================================================
// MARK ALL NOTIFICATIONS READ
// ============================================================

exports.markAllNotificationsRead = async (req, res) => {
  try {
    const { ids } = req.body || {};

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({
        success: false,
        error: "A non-empty ids array is required.",
      });
    }

    await User.updateOne(
      { _id: req.user._id },
      { $addToSet: { adminReadNotifications: { $each: ids } } }
    );

    return res.json({ success: true, count: ids.length });
  } catch (err) {
    console.error("MARK ALL NOTIFICATIONS READ ERROR:", err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};


// ============================================================
// DELETE CONTENT
// ============================================================

exports.deleteContent = async (req, res) => {
  try {
    const { id } = req.params;

    const content = await Content.findById(id);

    if (!content) {
      return res.status(404).json({
        success: false,
        error: "Content not found.",
      });
    }

    await Content.deleteOne({ _id: id });

    await invalidateAdminCache();

    return res.json({
      success: true,
      message: "Content deleted.",
    });
  } catch (err) {
    console.error("DELETE CONTENT ERROR:", err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};


// ============================================================
// SUSPEND / UNSUSPEND USER
// ============================================================

exports.suspendUser = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body || {};

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({
        success: false,
        error: "User not found.",
      });
    }

    if (user.role === "admin") {
      return res.status(403).json({
        success: false,
        error: "Cannot suspend an admin account.",
      });
    }

    user.isSuspended = true;
    user.suspendedAt = new Date();
    user.suspensionReason = reason || "";
    await user.save();

    await invalidateAdminCache();

    return res.json({
      success: true,
      message: "User suspended.",
    });
  } catch (err) {
    console.error("SUSPEND USER ERROR:", err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

exports.unsuspendUser = async (req, res) => {
  try {
    const { id } = req.params;

    const user = await User.findById(id);
    if (!user) {
      return res.status(404).json({
        success: false,
        error: "User not found.",
      });
    }

    user.isSuspended = false;
    user.suspendedAt = undefined;
    user.suspensionReason = "";
    await user.save();

    await invalidateAdminCache();

    return res.json({
      success: true,
      message: "User unsuspended.",
    });
  } catch (err) {
    console.error("UNSUSPEND USER ERROR:", err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};


// ============================================================
// SEND EMAIL TO USER
// ============================================================

exports.sendUserEmail = async (req, res) => {
  try {
    const { id } = req.params;
    const { subject, body } = req.body || {};

    if (!subject?.trim() || !body?.trim()) {
      return res.status(400).json({
        success: false,
        error: "Subject and body are required.",
      });
    }

    const user = await User.findById(id).select("email name");
    if (!user) {
      return res.status(404).json({
        success: false,
        error: "User not found.",
      });
    }

    const html = `
      <div style="font-family:Arial,sans-serif;background:#0b0b0b;padding:32px;color:#e5e5e5;">
        <h2 style="color:#f59e0b;margin:0 0 16px;">${subject}</h2>
        <p style="line-height:1.7;white-space:pre-wrap;color:#d4d4d8;">${body}</p>
        <hr style="border:none;border-top:1px solid #27272a;margin:32px 0;" />
        <p style="font-size:12px;color:#71717a;">Message from the Bryson Tyler admin team.</p>
      </div>
    `;

    await sendEmail({
      to: user.email,
      subject,
      html,
    });

    return res.json({
      success: true,
      message: "Email sent.",
    });
  } catch (err) {
    console.error("SEND USER EMAIL ERROR:", err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};
