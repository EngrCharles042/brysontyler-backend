const User = require('../models_/user');
const Subscription = require('../models_/subscription');
const crypto = require("crypto");
const Payment = require("../models_/payment");
const Membership = require("../models_/membership");
const Referral = require("../models_/referral");
const { REFERRAL_RATE } = require("../utils_/referral");

const creditReferrerFor = async (payment, source) => {
  try {
    if (!payment?.userId || !payment?.amount) return;

    const referred = await User.findById(payment.userId).select("referredBy");
    if (!referred?.referredBy) return;

    const existing = await Referral.findOne({ payment: payment._id });
    if (existing) return;

    const amount = Math.round(Number(payment.amount) * REFERRAL_RATE * 100) / 100;
    if (!(amount > 0)) return;

    await Referral.create({
      referrer: referred.referredBy,
      referred: referred._id,
      payment: payment._id,
      source,
      amount,
      rate: REFERRAL_RATE,
      status: "available",
    });

    await User.updateOne(
      { _id: referred.referredBy },
      {
        $inc: {
          "referralStats.earnings": amount,
          "referralStats.lifetimeEarnings": amount,
        },
      }
    );
  } catch (err) {
    console.error("creditReferrerFor error:", err?.message || err);
  }
};


exports.nowPaymentsWebhook = async (req, res) => {

    try {

        // Verify webhook signature
        const signature = req.headers["x-nowpayments-sig"];

        if (!signature) {
            return res.status(401).json({
                error: "Missing webhook signature."
            });
        }

        // NOTE:
        // Replace this with NOWPayments' official signature verification
        // using your IPN secret from their documentation.

        const {

            payment_status,

            order_id,

            payment_id,

            price_amount

        } = req.body;

        if (!order_id) {

            return res.status(400).json({
                error: "Missing order ID."
            });

        }

        const payment = await Payment.findOne({

            orderId: order_id

        });

        if (!payment) {

            return res.status(404).json({
                error: "Payment not found."
            });

        }

        // Prevent duplicate processing

        if (payment.paymentStatus === "confirmed") {

            return res.sendStatus(200);

        }

        payment.paymentId = payment_id;

        payment.paymentStatus = payment_status;

        await payment.save();

        const membership =
    await Membership.findOne({

        orderId: order_id

    });

if (
    membership &&
    payment_status === "finished"
) {

    membership.status = "active";

    membership.startDate = new Date();

    membership.endDate = new Date(
        Date.now() +
        30 * 24 * 60 * 60 * 1000
    );

    await membership.save();

    await User.findByIdAndUpdate(
        membership.userId,
        {
            membership: {
                plan: membership.plan,
                status: "active",
                expiresAt:
                    membership.endDate,
            },
        }
    );

    creditReferrerFor(payment, "membership").catch(() => {});

}

        if (payment_status !== "finished") {

            return res.sendStatus(200);

        }

        // Subscription purchase

        if (payment.paymentType === "subscription") {

            await Subscription.findOneAndUpdate(

                {

                    fanId: payment.userId,

                    creatorId: payment.creatorId

                },

                {

                    status: "active",

                    amount: payment.amount,

                    startDate: new Date(),

                    endDate: new Date(
                        Date.now() + 30 * 24 * 60 * 60 * 1000
                    )

                },

                {

                    upsert: true,

                    new: true

                }

            );

            creditReferrerFor(payment, "subscription").catch(() => {});

        }

        // Coin purchase

        if (payment.paymentType === "coin_purchase") {

            const coins = Math.floor(price_amount * 10);

            await User.findByIdAndUpdate(

                payment.userId,

                {

                    $inc: {

                        coinBalance: coins

                    }

                }

            );

        }

        res.sendStatus(200);

    }

    catch (error) {

        console.error(error);

        res.sendStatus(500);

    }

};




exports.getPaymentStatus = async (req,res)=>{

    try{

        const payment = await Payment.findById(req.params.id);

        if(!payment){

            return res.status(404).json({

                error:"Payment not found."

            });

        }

        res.json({

            success:true,

            status:payment.paymentStatus

        });

    }

    catch(error){

        res.status(500).json({

            error:error.message

        });

    }

};

exports.verifySubscription = async (req,res)=>{

    try{

        const subscription = await Subscription.findOne({

            fanId:req.user._id,

            creatorId:req.params.creatorId,

            status:"active",

            endDate:{

                $gt:new Date()

            }

        });

        res.json({

            active:!!subscription

        });

    }

    catch(error){

        res.status(500).json({

            error:error.message

        });

    }

};

