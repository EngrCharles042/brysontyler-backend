const axios = require("axios");
const crypto = require("crypto");

const client = axios.create({
    baseURL: process.env.CHAIN2PAY_BASE_URL || "https://chain2pay.is/api/v2",
    headers: {
        Authorization: `Bearer ${process.env.CHAIN2PAY_API_KEY}`,
        "Content-Type": "application/json",
    },
});

/**
 * Create a hosted checkout.
 *
 * Chain2Pay returns a `checkout_url` we redirect
 * the customer to. They settle in USDC on Polygon.
 */
exports.createInvoice = async ({
    amount,
    currency = "USD",
    orderId,
    description,
    callbackUrl,
    customerEmail,
}) => {

    const payload = {
        amount: Number(amount),
        currency: currency.toUpperCase(),
        provider: "multihosted",
        callback_url: callbackUrl,
        customer_email: customerEmail,
        metadata: {
            order_id: orderId,
            description,
        },
    };

    const { data } = await client.post("/payments", payload);

    return data;
};

/**
 * Fetch payment details by Chain2Pay id.
 */
exports.getPayment = async (paymentId) => {
    const { data } = await client.get(`/payments/${paymentId}`);

    return data;
};

exports.getInvoice = exports.getPayment;

/**
 * Verify webhook.
 *
 * Chain2Pay signs the full URL (including query string)
 * with HMAC-SHA256 using the secret set in the dashboard,
 * hex-encoded in the x-chain2pay-signature header.
 *
 * If no secret is configured locally, verification is
 * skipped (returns true) — only do this in dev.
 */
exports.verifyWebhook = (fullUrl, signature) => {
    const secret = process.env.CHAIN2PAY_WEBHOOK_SECRET;

    if (!secret) {
        console.warn("[chain2pay] CHAIN2PAY_WEBHOOK_SECRET not set — skipping signature check.");
        return true;
    }

    if (!signature) return false;

    const expected = crypto
        .createHmac("sha256", secret)
        .update(fullUrl)
        .digest("hex");

    const expectedBuf = Buffer.from(expected, "hex");
    const actualBuf = Buffer.from(String(signature), "hex");

    if (expectedBuf.length !== actualBuf.length) return false;

    return crypto.timingSafeEqual(expectedBuf, actualBuf);
};

exports.refund = async () => {
    throw new Error("Chain2Pay refunds are not implemented.");
};

exports.cancelInvoice = async () => {
    return true;
};
