const express = require("express");
const router = express.Router();

const {
    getPublicStats,
    getPublicCreators,
    getPublicLive,
    getPublicSearch,
    getPublicCategories,
    getProfileOg,
    getSitemap,
    getRobots,
    submitContact,
} = require("../controllers_/publicController");

router.get("/stats", getPublicStats);
router.get("/creators", getPublicCreators);
router.get("/live", getPublicLive);
router.get("/search", getPublicSearch);
router.get("/categories", getPublicCategories);
router.get("/og/profile/:username", getProfileOg);
router.get("/sitemap.xml", getSitemap);
router.get("/robots.txt", getRobots);
router.post("/contact", submitContact);

module.exports = router;
