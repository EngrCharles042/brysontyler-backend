const express = require("express");
const router = express.Router();

const auth = require("../middleware_/authMiddleware");

const {
  createStatusPost,
  getCommunityFeed,
  getCreatorUpdates,
} = require("../controllers_/communityController");

router.post("/posts", auth, createStatusPost);
router.get("/feed", auth, getCommunityFeed);
router.get("/creator/:username", getCreatorUpdates);

module.exports = router;
