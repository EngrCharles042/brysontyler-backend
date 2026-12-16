const express = require("express");
const router = express.Router();

const {
    getPublicStats,
    getPublicCreators,
    getPublicLive,
} = require("../controllers_/publicController");

router.get("/stats", getPublicStats);
router.get("/creators", getPublicCreators);
router.get("/live", getPublicLive);

module.exports = router;
