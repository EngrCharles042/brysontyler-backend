const express = require("express");
const jwt = require("jsonwebtoken");

const router = express.Router();

const auth = require("../middleware_/authMiddleware");
const User = require("../models_/user");

const {
  listComments,
  createComment,
  deleteComment,
  toggleLikeComment,
} = require("../controllers_/commentController");

const optionalAuth = async (req, _res, next) => {
  try {
    const token = req.header("Authorization")?.replace("Bearer ", "");
    if (!token) return next();
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select("-password");
    if (user) req.user = user;
  } catch (_) {
    // ignore bad tokens on public reads
  }
  next();
};

router.get("/content/:contentId", optionalAuth, listComments);
router.post("/content/:contentId", auth, createComment);
router.delete("/:id", auth, deleteComment);
router.post("/:id/like", auth, toggleLikeComment);

module.exports = router;
