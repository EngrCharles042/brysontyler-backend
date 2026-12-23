const express = require("express");
const jwt = require("jsonwebtoken");
const router = express.Router();

const auth = require("../middleware_/authMiddleware");
const User = require("../models_/user");

const {
  upsertPoll,
  deletePoll,
  getPoll,
  vote,
} = require("../controllers_/pollController");

const optionalAuth = async (req, _res, next) => {
  try {
    const token = req.header("Authorization")?.replace("Bearer ", "");
    if (!token) return next();
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select("-password");
    if (user) req.user = user;
  } catch (_) {}
  next();
};

router.get("/content/:contentId", optionalAuth, getPoll);
router.put("/content/:contentId", auth, upsertPoll);
router.delete("/content/:contentId", auth, deletePoll);
router.post("/content/:contentId/vote", auth, vote);

module.exports = router;
