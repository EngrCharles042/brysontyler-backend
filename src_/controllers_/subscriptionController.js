const Subscription = require('../models_/subscription');
const User = require("../models_/user");
const paymentService = require("../payments/payment.service");

// Subscribing to a creator always goes through the payment pipeline now
// so platform fees are taken, the Subscription row is created only after
// the webhook confirms, and the creator shows up in analytics. The old
// free-toggle behavior has been removed. Prefer POST /payments/subscription
// going forward; this route delegates to it for backward compatibility.
exports.subscribeToCreator = async (req, res) => {

    try {

        const { creatorId, provider = "chain2pay" } = req.body;

        if (!creatorId) {
            return res.status(400).json({
                error: "creatorId is required.",
            });
        }

        if (creatorId === req.user._id.toString()) {
            return res.status(400).json({
                error: "You cannot subscribe to yourself.",
            });
        }

        const existing = await Subscription.findOne({
            fanId: req.user._id,
            creatorId,
            status: "active",
        });

        if (existing) {
            return res.status(400).json({
                error: "You are already subscribed.",
            });
        }

        const result = await paymentService.createSubscriptionPayment({
            user: req.user,
            creatorId,
            providerName: provider,
        });

        return res.status(201).json({
            success: true,
            payment: result.payment,
            checkout: result.invoice,
        });

    } catch (error) {

        return res.status(500).json({
            error: error.message,
        });

    }

};

exports.getMySubscriptions = async (req,res)=>{

    try{

        const subscriptions = await Subscription.find({

            fanId:req.user._id

        })

        .populate("creatorId","name")

        .sort({

            createdAt:-1

        });

        res.json({

            success:true,

            count:subscriptions.length,

            subscriptions

        });

    }

    catch(error){

        res.status(500).json({

            error:error.message

        });

    }

};

exports.getSubscriptionById = async (req,res)=>{

    try{

        const subscription = await Subscription.findById(req.params.id)
        .populate("creatorId","name");

        if(!subscription){

            return res.status(404).json({
                error:"Subscription not found."
            });

        }

        if(subscription.fanId.toString() !== req.user._id.toString()){

            return res.status(403).json({
                error:"Unauthorized."
            });

        }

        res.json({

            success:true,

            subscription

        });

    }

    catch(error){

        res.status(500).json({

            error:error.message

        });

    }

};

exports.cancelSubscription = async (req,res)=>{

    try{

        const subscription = await Subscription.findById(req.params.id);

        if(!subscription){

            return res.status(404).json({
                error:"Subscription not found."
            });

        }

        if(subscription.fanId.toString() !== req.user._id.toString()){

            return res.status(403).json({
                error:"Unauthorized."
            });

        }

        subscription.status="cancelled";

        await subscription.save();

        res.json({

            success:true,

            message:"Subscription cancelled."

        });

    }

    catch(error){

        res.status(500).json({

            error:error.message

        });

    }

};

exports.renewSubscription = async (req,res)=>{

    try{

        const subscription = await Subscription.findById(req.params.id);

        if(!subscription){

            return res.status(404).json({
                error:"Subscription not found."
            });

        }

        if(subscription.fanId.toString() !== req.user._id.toString()){

            return res.status(403).json({
                error:"Unauthorized."
            });

        }

        subscription.status="active";

        subscription.endDate = new Date(

            Date.now() + 30*24*60*60*1000

        );

        await subscription.save();

        res.json({

            success:true,

            subscription

        });

    }

    catch(error){

        res.status(500).json({

            error:error.message

        });

    }

};

exports.checkSubscription = async (req, res) => {
    try {
        const subscription = await Subscription.findOne({
            fanId: req.user._id,
            creatorId: req.params.creatorId,
            status: "active"
        });

        res.json({
            success: true,
            subscribed: !!subscription,
            subscription
        });
    } catch (error) {
        res.status(500).json({
            error: error.message
        });
    }
};

exports.getCreatorSubscribers = async (req, res) => {
  try {

    console.log("LOGGED IN USER");
    console.log(req.user);

    const creator = await User.findById(req.user._id);

    console.log("CREATOR");
    console.log(creator);

    console.log("Collection:", Subscription.collection.name);

const all = await Subscription.find();

console.log("ALL SUBSCRIPTIONS");
console.log(all);


const subscribers = await Subscription.find({
    creatorId: req.user.id,
})
.populate("fanId", "name email profileImage")
console.log("MATCHED");
console.log(subscribers);

    console.log("FOUND SUBSCRIBERS");
    console.log(subscribers);

    return res.json({
      success: true,
      subscriptionPrice: creator.subscriptionPrice,
      subscribers,
    });

  } catch (err) {
    console.log(err);

    res.status(500).json({
      success:false,
      message:err.message
    });
  }
};

exports.updateSubscriptionPrice = async (req, res) => {
  try {
    const {
      price,
      freeTrial,
      trialDays,
      acceptTips,
      privateMessages,
      livestreamAccess,
      downloadableContent,
    } = req.body;

    const update = {};

    if (price !== undefined) {
      const numericPrice = Number(price);
      // Chain2Pay's multihosted minimum is $6 USD; other providers sit
      // around that too. Enforce at the server boundary so a creator
      // can't save a price the checkout will later refuse.
      const minPrice = Number(process.env.MIN_SUBSCRIPTION_PRICE || 6);

      if (!Number.isFinite(numericPrice) || numericPrice < 0) {
        return res.status(400).json({
          success: false,
          message: "Valid subscription price is required.",
        });
      }

      if (numericPrice > 0 && numericPrice < minPrice) {
        return res.status(400).json({
          success: false,
          message: `Subscription price must be at least $${minPrice}.`,
        });
      }

      update.subscriptionPrice = numericPrice;
    }

    if (freeTrial !== undefined) {
      update.freeTrial = Boolean(freeTrial);
    }

    if (trialDays !== undefined) {
      const days = Number(trialDays);

      if (!Number.isFinite(days) || days < 0) {
        return res.status(400).json({
          success: false,
          message: "Trial days must be a positive number.",
        });
      }

      update.trialDays = days;
    }

    if (acceptTips !== undefined) update.acceptTips = Boolean(acceptTips);
    if (privateMessages !== undefined) update.privateMessages = Boolean(privateMessages);
    if (livestreamAccess !== undefined) update.livestreamAccess = Boolean(livestreamAccess);
    if (downloadableContent !== undefined) update.downloadableContent = Boolean(downloadableContent);

    if (!Object.keys(update).length) {
      return res.status(400).json({
        success: false,
        message: "No settings provided.",
      });
    }

    const creator = await User.findByIdAndUpdate(
      req.user._id,
      update,
      { new: true }
    );

    return res.json({
      success: true,
      message: "Subscription settings updated.",
      subscriptionPrice: creator.subscriptionPrice,
      freeTrial: creator.freeTrial,
      trialDays: creator.trialDays,
      acceptTips: creator.acceptTips,
      privateMessages: creator.privateMessages,
      livestreamAccess: creator.livestreamAccess,
      downloadableContent: creator.downloadableContent,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err.message,
    });
  }
};
