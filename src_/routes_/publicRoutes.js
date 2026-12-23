const express = require("express");
const router = express.Router();

const {
    getPublicStats,
    getPublicCreators,
    getPublicLive,
    getPublicSearch,
    getPublicCategories,
} = require("../controllers_/publicController");

router.get("/stats", getPublicStats);
router.get("/creators", getPublicCreators);
router.get("/live", getPublicLive);
router.get("/search", getPublicSearch);
router.get("/categories", getPublicCategories);

module.exports = router;
