const express = require("express");
const router = express.Router();

const auth = require("../middleware_/authMiddleware");

const {
    getPublicKey,
    subscribe,
    unsubscribe,
    testPush,
} = require("../controllers_/pushController");

router.get("/vapid-public-key", getPublicKey);
router.post("/subscribe", auth, subscribe);
router.post("/unsubscribe", auth, unsubscribe);
router.post("/test", auth, testPush);

module.exports = router;
