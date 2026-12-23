const express = require("express");
const router = express.Router();

const auth = require("../middleware_/authMiddleware");

const {
    followCreator,
    unfollowCreator,
    getFollowStatus,
    getMyFollows,
    getFollowerCount,
} = require("../controllers_/followController");

router.get("/count/:creatorId", getFollowerCount);
router.get("/status/:creatorId", auth, getFollowStatus);
router.get("/me", auth, getMyFollows);
router.post("/:creatorId", auth, followCreator);
router.delete("/:creatorId", auth, unfollowCreator);

module.exports = router;
