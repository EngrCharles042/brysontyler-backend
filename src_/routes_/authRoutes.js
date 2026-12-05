const express = require("express");
const multer = require("multer");

const router = express.Router();

const upload = multer({
    dest: "uploads/"
});

const auth = require("../middleware_/authMiddleware");
const {
    loginLimiter,
    passwordResetLimiter,
} = require("../middleware_/rateLimiters");

const {

    register,

    login,

    forgotPassword,

    resetPassword,

    changePassword,

    getMe,

    completeProfile,

    uploadProfileImage,

    uploadCoverImage,

    getOnboardingStatus,

    submitCreatorApplication,
    updateProfile,submitCreatorForReview,getPublicProfile,
    adminLogin

} = require("../controllers_/authController");

router.post("/register", register);

router.post("/login", loginLimiter, login);

router.post("/forgot-password", passwordResetLimiter, forgotPassword);

router.post("/reset-password/:token", passwordResetLimiter, resetPassword);

router.post(
    "/change-password",
    auth,
    changePassword
);

router.get(
    "/me",
    auth,
    getMe
);
router.post(
    "/admin/login",
    adminLogin
);
router.post(
    "/complete-profile",
    auth,
    completeProfile
);

router.post(
    "/upload-profile-image",
    auth,
    upload.single("image"),
    uploadProfileImage
);

router.post(
    "/upload-cover-image",
    auth,
    upload.single("image"),
    uploadCoverImage
);

router.get(
    "/onboarding-status",
    auth,
    getOnboardingStatus
);

router.post(
    "/creator-verification",
    auth,
    submitCreatorApplication
);
router.patch(
    "/profile",
    auth,
    updateProfile
);


router.patch(
    "/submit-review",
    auth,
submitCreatorForReview);







router.get(
  "/public/profile/:username",
  getPublicProfile
);
module.exports = router;
module.exports = router;