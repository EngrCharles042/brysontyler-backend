const express = require("express");
const router = express.Router();

const auth = require("../middleware_/authMiddleware");
const role = require("../middleware_/roleMiddleware");
const {
  getEarningsSummary,
  getMyPayouts,
  requestPayout,
  cancelMyPayout,
} = require("../controllers_/payoutController");

router.get("/summary", auth, role(["creator"]), getEarningsSummary);
router.get("/mine", auth, role(["creator"]), getMyPayouts);
router.post("/request", auth, role(["creator"]), requestPayout);
router.patch("/:id/cancel", auth, role(["creator"]), cancelMyPayout);

module.exports = router;
