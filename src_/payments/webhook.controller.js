const Payment = require("../models_/payment");

const paymentService = require("./payment.service");

const chain2pay = require("./providers/chain2pay.provider");

const {
    resolveProvider,
} = require("./providers/provider.factory");



/*
========================================
Universal Webhook
========================================
*/

exports.handleWebhook = async (
    req,
    res
) => {

    try {

        const providerName =
            req.params.provider;

        const provider =
            resolveProvider(
                providerName
            );



        /*
        ========================================
        Verify webhook
        ========================================
        */

        const verified =
            provider.verifyWebhook(

                req.body,

                req.headers[
                    "x-signature"
                ] ||

                req.headers[
                    "x-nowpayments-sig"
                ] ||

                ""

            );



        if (!verified) {

            return res.status(401).json({

                success: false,

                message:
                    "Invalid webhook signature.",

            });

        }



        /*
        ========================================
        Extract provider payload
        ========================================
        */

        let orderId;

        let paymentStatus;

        let amountReceived = 0;

        let transactionId = "";



        /*
        NOWPayments
        */

        if (
            providerName ===
            "nowpayments"
        ) {

            orderId =
                req.body.order_id;

            paymentStatus =
                req.body.payment_status;

            amountReceived =
                req.body.actually_paid || 0;

            transactionId =
                req.body.purchase_id || "";

        }



        /*
        Paxum
        */

        else if (
            providerName ===
            "paxum"
        ) {

            orderId =
                req.body.order_id;

            paymentStatus =
                req.body.status;

            amountReceived =
                req.body.amount || 0;

            transactionId =
                req.body.transaction_id || "";

        }



        const payment =
            await Payment.findOne({

                orderId,

            });

        if (!payment) {

            return res.sendStatus(
                404
            );

        }



        payment.paymentStatus =
            paymentStatus;

        payment.amountReceived =
            amountReceived;

        payment.txHash =
            transactionId;

        await payment.save();



        /*
        ========================================
        Not completed yet?
        ========================================
        */

        if (
            payment.completed
        ) {

            return res.sendStatus(
                200
            );

        }



        /*
        Only finalize successful payments.
        */

        const successStatuses = [

            "finished",

            "completed",

            "success",

            "paid",

        ];



        if (
            !successStatuses.includes(
                String(
                    paymentStatus
                ).toLowerCase()
            )
        ) {

            return res.sendStatus(
                200
            );

        }



        /*
        ========================================
        Complete Payment
        ========================================
        */

        await paymentService.completePayment(
            payment
        );



        return res.sendStatus(200);

    }

    catch (err) {

        console.error(err);

        return res.status(500).json({

            success: false,

            message:
                err.message,

        });

    }

};



/*
========================================
Chain2Pay Webhook (GET-based)
========================================

Chain2Pay delivers success callbacks as GET
requests with query params:
  chain2pay_order_id, txid_out, value_coin,
  coin, provider, sandbox, customer_email

Signature: x-chain2pay-signature = HMAC-SHA256
of the full URL (including query string).

Only a success event is documented. We look up
our Payment by the paymentId we stored when the
invoice was created.
*/

exports.handleChain2payWebhook = async (req, res) => {
    try {
        const fullUrl =
            `${process.env.BACKEND_URL || `${req.protocol}://${req.get("host")}`}${req.originalUrl}`;

        const signature = req.headers["x-chain2pay-signature"];

        const verified = chain2pay.verifyWebhook(fullUrl, signature);

        if (!verified) {
            console.warn("[chain2pay webhook] Invalid signature");
            return res.sendStatus(401);
        }

        const {
            chain2pay_order_id: chain2payPaymentId,
            txid_out: txHash,
            value_coin: amountReceived,
        } = req.query;

        if (!chain2payPaymentId) {
            return res.sendStatus(400);
        }

        const payment = await Payment.findOne({
            paymentId: chain2payPaymentId,
            paymentProvider: "chain2pay",
        });

        if (!payment) {
            console.warn(
                `[chain2pay webhook] Payment not found: ${chain2payPaymentId}`
            );
            return res.sendStatus(404);
        }

        if (payment.completed) {
            return res.sendStatus(200);
        }

        payment.amountReceived = Number(amountReceived) || 0;
        payment.txHash = txHash || "";
        payment.paymentStatus = "finished";

        await payment.save();

        await paymentService.completePayment(payment);

        return res.sendStatus(200);
    } catch (err) {
        console.error("[chain2pay webhook]", err);
        return res.sendStatus(500);
    }
};