const express = require("express");
const jwt = require("jsonwebtoken");
const router = express.Router();

const auth = require("../middleware_/authMiddleware");
const User = require("../models_/user");

const {
  getReactions,
  setReaction,
} = require("../controllers_/reactionController");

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

router.get("/content/:contentId", optionalAuth, getReactions);
router.post("/content/:contentId", auth, setReaction);

module.exports = router;
