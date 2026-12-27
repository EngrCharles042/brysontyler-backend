const Content = require('../models_/content');
const User = require("../models_/user");
const Subscription = require("../models_/subscription");
const Payment = require("../models_/payment");
const mongoose = require("mongoose");

const EARNING_TYPES = ["subscription", "tip"];
const FEE_RATE = Number(process.env.PLATFORM_FEE_RATE || 0.2);

const netExpr = {
    $cond: [
        { $gt: ["$netAmount", 0] },
        "$netAmount",
        {
            $subtract: [
                "$amount",
                { $multiply: ["$amount", FEE_RATE] },
            ],
        },
    ],
};

async function sumCreatorEarnings(creatorId) {
    const result = await Payment.aggregate([
        {
            $match: {
                creatorId: new mongoose.Types.ObjectId(creatorId),
                paymentType: { $in: EARNING_TYPES },
                paymentStatus: "finished",
            },
        },
        {
            $group: {
                _id: null,
                total: { $sum: netExpr },
            },
        },
    ]);

    return result[0]?.total || 0;
}

async function creatorEarningsBuckets(creatorId) {
    const now = new Date();
    const startOfDay = new Date(Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate()
    ));
    const startOfMonth = new Date(Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        1
    ));
    // Rolling 7-day window ending now
    const startOfWeek = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const result = await Payment.aggregate([
        {
            $match: {
                creatorId: new mongoose.Types.ObjectId(creatorId),
                paymentType: { $in: EARNING_TYPES },
                paymentStatus: "finished",
            },
        },
        {
            $group: {
                _id: null,
                total: { $sum: netExpr },
                today: {
                    $sum: {
                        $cond: [
                            { $gte: ["$createdAt", startOfDay] },
                            netExpr,
                            0,
                        ],
                    },
                },
                week: {
                    $sum: {
                        $cond: [
                            { $gte: ["$createdAt", startOfWeek] },
                            netExpr,
                            0,
                        ],
                    },
                },
                month: {
                    $sum: {
                        $cond: [
                            { $gte: ["$createdAt", startOfMonth] },
                            netExpr,
                            0,
                        ],
                    },
                },
            },
        },
    ]);

    const row = result[0] || {};
    return {
        total: row.total || 0,
        today: row.today || 0,
        week: row.week || 0,
        month: row.month || 0,
    };
}



exports.getDashboard = async (req, res) => {
    try {

        const totalContent = await Content.countDocuments({
            creatorId: req.user._id
        });

        const recentContent = await Content.find({
            creatorId: req.user._id
        })
        .sort({ createdAt: -1 })
        .limit(5);

        const totalEarnings = await sumCreatorEarnings(req.user._id);

        res.json({
            success: true,
            creator: {
                id: req.user._id,
                name: req.user.name,
                email: req.user.email,
                coinBalance: req.user.coinBalance,
                isVerifiedCreator: req.user.isVerifiedCreator,
                isKYCVerified: req.user.isKYCVerified
            },
            totalContent,
            totalEarnings,
            recentContent
        });

    } catch (error) {

        res.status(500).json({
            error: error.message
        });

    }
};

exports.getMyContent = async (req, res) => {
    try {

        const content = await Content.find({
            creatorId: req.user._id
        })
        .populate("taggedCreators", "name")
        .sort({ createdAt: -1 });

        res.json({
            success: true,
            count: content.length,
            content
        });

    } catch (error) {

        res.status(500).json({
            error: error.message
        });

    }
};

exports.getProfile = async (req, res) => {
    try {

        res.json({
            success: true,
            creator: req.user
        });

    } catch (error) {

        res.status(500).json({
            error: error.message
        });

    }
};


exports.updateProfile = async (req, res) => {
    try {

        const user = await User.findById(req.user._id);

        if (!user) {
            return res.status(404).json({
                error: "User not found"
            });
        }

        user.name = req.body.name ?? user.name;
        user.phoneNumber = req.body.phoneNumber ?? user.phoneNumber;
        user.bio = req.body.bio ?? user.bio;
        user.country = req.body.country ?? user.country;
        user.state = req.body.state ?? user.state;
        user.city = req.body.city ?? user.city;

        user.creatorApplication.stageName =
            req.body.stageName ??
            user.creatorApplication.stageName;

        user.creatorApplication.socialLinks =
            req.body.socialLinks ??
            user.creatorApplication.socialLinks;

        await user.save();

        const updatedUser = await User.findById(user._id)
            .select("-password");

        res.json({
            success: true,
            user: updatedUser
        });

    } catch (error) {

        res.status(500).json({
            error: error.message
        });

    }
};
exports.getAnalytics = async (req, res) => {
    try {

        const creatorId = new mongoose.Types.ObjectId(req.user._id);

        const totalContent = await Content.countDocuments({
            creatorId: req.user._id
        });

        const buckets = await creatorEarningsBuckets(req.user._id);

        const totalSubscribers = await Subscription.countDocuments({
            creatorId: req.user._id,
            status: "active"
        });

        const [
            revenueByType,
            bestVideoDoc,
            topFanAgg,
            bestLiveDoc,
        ] = await Promise.all([
            Payment.aggregate([
                {
                    $match: {
                        creatorId,
                        paymentType: { $in: EARNING_TYPES },
                        paymentStatus: "finished",
                    },
                },
                {
                    $group: {
                        _id: "$paymentType",
                        total: { $sum: netExpr },
                    },
                },
            ]),
            Content.findOne({
                creatorId: req.user._id,
                status: "published",
                mediaType: "video",
            })
                .sort({ views: -1 })
                .select("title views")
                .lean(),
            Payment.aggregate([
                {
                    $match: {
                        creatorId,
                        paymentType: { $in: EARNING_TYPES },
                        paymentStatus: "finished",
                        userId: { $ne: null },
                    },
                },
                {
                    $group: {
                        _id: "$userId",
                        total: { $sum: "$amount" },
                    },
                },
                { $sort: { total: -1 } },
                { $limit: 1 },
            ]),
            require("../models_/liveSession").findOne({
                creatorId: req.user._id,
            })
                .sort({ peakViewers: -1, totalViewers: -1 })
                .select("title peakViewers totalViewers")
                .lean(),
        ]);

        const revenueByTypeMap = revenueByType.reduce((acc, row) => {
            acc[row._id] = row.total;
            return acc;
        }, {});

        let topFan = null;
        if (topFanAgg[0]?._id) {
            const fan = await User.findById(topFanAgg[0]._id)
                .select("name creatorApplication.stageName")
                .lean();
            if (fan) {
                topFan = fan.creatorApplication?.stageName || fan.name;
            }
        }

        res.json({
            success: true,
            analytics: {
                totalContent,
                totalEarnings: buckets.total,
                todayEarnings: buckets.today,
                weeklyEarnings: buckets.week,
                monthlyEarnings: buckets.month,
                totalSubscribers,
                coinBalance: req.user.coinBalance,
                subscriptionRevenue: revenueByTypeMap.subscription || 0,
                tipRevenue: revenueByTypeMap.tip || 0,
                bestVideo: bestVideoDoc?.title || null,
                topFan,
                bestLive: bestLiveDoc?.title || null,
            }
        });

    } catch (error) {

        res.status(500).json({
            error: error.message
        });

    }
};

const Collaboration = require("../models_/collaboration");

exports.getCollaborations = async (req, res) => {
    try {

        const collaborations = await Collaboration.find({
            $or: [
                { senderId: req.user._id },
                { receiverId: req.user._id }
            ]
        })
        .populate("senderId", "name")
        .populate("receiverId", "name")
        .sort({ createdAt: -1 });

        res.json({
            success: true,
            collaborations
        });

    } catch (error) {

        res.status(500).json({
            error: error.message
        });

    }
};

exports.getAllCreators = async (req, res) => {
    try {

        const creators = await User.find({
            role: "creator",
            "creatorApproval.status": "approved",
        })

        .select("-password")

        .populate({
            path: "contents",

            match: {
                status: "published",
            },

            options: {
                sort: {
                    createdAt: -1,
                },
            },
        });

        const creatorsWithStats = await Promise.all(

            creators.map(async (creator) => {

                const subscriberCount =
                    await Subscription.countDocuments({
                        creatorId: creator._id,
                        status: "active",
                    });

                return {

                    ...creator.toObject(),

                    subscriberCount,

                    contentCount:
                        creator.contents.length,

                };
            })

        );

        res.json({

            success: true,

            count: creators.length,

            creators: creatorsWithStats,

        });

    } catch (error) {

        res.status(500).json({
            success: false,
            message: error.message,
        });

    }
};