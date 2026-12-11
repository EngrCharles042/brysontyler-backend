const axios = require ("axios");
const crypto = require("crypto");

function verifyDiditSignature(req) {
    const secret = process.env.DIDIT_WEBHOOK_SECRET;

    // Verification is opt-in: if no secret is configured, skip with a warning
    // so existing dev setups keep working. In production, set the secret.
    if (!secret) {
        console.warn(
            "DIDIT_WEBHOOK_SECRET not set — webhook signatures are NOT being verified."
        );
        return true;
    }

    const signature = req.get("X-Signature") || req.get("x-signature");
    const timestamp = req.get("X-Timestamp") || req.get("x-timestamp");

    if (!signature || !req.rawBody) {
        return false;
    }

    // Reject replays older than 5 minutes
    if (timestamp) {
        const age = Math.abs(Date.now() / 1000 - Number(timestamp));
        if (!Number.isFinite(age) || age > 300) {
            return false;
        }
    }

    const expected = crypto
        .createHmac("sha256", secret)
        .update(req.rawBody)
        .digest("hex");

    const given = Buffer.from(signature, "hex");
    const want = Buffer.from(expected, "hex");

    if (given.length !== want.length) {
        return false;
    }

    return crypto.timingSafeEqual(given, want);
}

exports.startKYC = async (req, res) => {
    try {

        if (!req.user) {
            return res.status(401).json({
                error: "Unauthorized"
            });
        }

        if (req.user.isKYCVerified) {
            return res.status(400).json({
                error: "User already verified."
            });
        }

        // Default callback is onboarding
        // Restart KYC can override this
        const callback =
            req.body.callback ||
            `${process.env.FRONTEND_URL}/kyc-complete`;

        const response = await axios.post(
            "https://verification.didit.me/v3/session/",
            {
                workflow_id: process.env.DIDIT_WORKFLOW_ID,

                vendor_data: req.user._id.toString(),

                callback,

                callback_method: "both",

                language: "en",

                metadata: {
                    userId: req.user._id
                },

                contact_details: {
                    email: req.user.email,
                    send_notification_emails: false
                }
            },
            {
                headers: {
                    "x-api-key": process.env.DIDIT_API_KEY,
                    "Content-Type": "application/json"
                }
            }
        );

        const user = await User.findById(req.user._id);

        user.didit.workflowId = process.env.DIDIT_WORKFLOW_ID;
        user.didit.sessionId = response.data.session_id;
        user.didit.sessionToken = response.data.token || "";
        user.didit.verificationUrl = response.data.url;
        user.didit.status = "pending";

        await user.save();

        return res.json({
            success: true,
            sessionId: response.data.session_id,
            verificationUrl: response.data.url
        });

    } catch (error) {

        console.error(error.response?.data || error);

        const diditError = error.response?.data;
        const message =
            diditError?.detail ||
            diditError?.message ||
            (typeof diditError === "string" ? diditError : null) ||
            error.message ||
            "Unable to start KYC session.";

        return res.status(500).json({
            error: message,
            diditDetails: diditError,
        });

    }
};
const User = require("../models_/user");

exports.diditWebhook = async (req, res) => {
    try {

        if (!verifyDiditSignature(req)) {
            console.warn("DIDIT webhook rejected: invalid signature");
            return res.sendStatus(401);
        }

        // DIDIT's "Send test event" uses a fake vendor_data that isn't
        // a real user. Signature already passed, so acknowledge and exit.
        if (req.body.metadata?.test_webhook) {
            console.log("DIDIT test webhook received — signature OK");
            return res.sendStatus(200);
        }

        const status = (
            req.body.status ||
            req.body.decision?.status ||
            ""
        ).toLowerCase();

        const userId =
            req.body.metadata?.userId ||
            req.body.vendor_data;

        if (!userId) {
            return res.status(400).json({
                error: "Missing userId."
            });
        }

        const user = await User.findById(userId);

        if (!user) {
            return res.status(404).json({
                error: "User not found."
            });
        }

        user.didit.status = status;

        if (status === "approved") {

            user.isKYCVerified = true;
            user.kycStatus = "approved";
            user.didit.verifiedAt = new Date();

            // user.creatorApplication.verified = true;
            // user.isVerifiedCreator = true;

        }

        if (status === "rejected") {

            user.isKYCVerified = false;
            user.kycStatus = "rejected";

            // user.creatorApplication.verified = false;
            // user.isVerifiedCreator = false;

        }

        await user.save();

        res.sendStatus(200);

    } catch (err) {

        console.error(err);

        res.sendStatus(500);

    }
};

exports.getKYCStatus = async (req, res) => {

    try {

        const user = await User.findById(req.user._id);

        res.json({

            success: true,

            isKYCVerified: user.isKYCVerified,

            kycStatus: user.kycStatus,

            didit: user.didit,

            creatorApplication:
user.creatorApplication,

creatorApproval:
user.creatorApproval,

        });

    }

    catch (error) {

        res.status(500).json({

            error: error.message

        });

    }

};

// exports.restartKYC = async (req, res) => {

//     try {

//         if (req.user.isKYCVerified) {
//             return res.status(400).json({
//                 error: "KYC already completed."
//             });
//         }

//         const verificationUrl =
//             `${process.env.DIDIT_KYC_URL}?userId=${req.user._id}`;

//         res.json({
//             success: true,
//             verificationUrl
//         });

//     } catch (error) {

//         res.status(500).json({
//             error: error.message
//         });

//     }

// };


exports.restartKYC = async (req, res) => {
    return exports.startKYC(req, res);
};

exports.updateCreatorProfile = async (req, res) => {

    const user = await User.findById(req.user._id);

    user.creatorApplication.stageName =
        req.body.stageName;

    user.creatorApplication.category =
        req.body.category;

    user.creatorApplication.socialLinks =
        req.body.socialLinks;

    await user.save();

    res.json({
        success: true,
        creatorApplication:
            user.creatorApplication
    });

};