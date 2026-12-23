const express = require("express");
const router = express.Router();

const auth = require("../middleware_/authMiddleware");

const {
  getMyReferral,
  listMyReferrals,
  getReferrerPreview,
} = require("../controllers_/referralController");

router.get("/preview/:code", getReferrerPreview);
router.get("/me", auth, getMyReferral);
router.get("/me/history", auth, listMyReferrals);

module.exports = router;
