const User = require('../models_/user');

const Content = require("../models_/content");
const createNotification = require("../utils_/createNotification");

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { sendEmail } = require('../utils_/mailer');
const {
  sendWelcomeEmail,
  notifyAdminNewUser,
} = require("../services/emailService");


exports.register = async (req, res) => {
try {
const { name, email, password, role, ref } = req.body;

if (!name || !email || !password) {
    return res.status(400).json({
        error: "All fields are required"
    });
}

const { getSettings: getPlatformSettings } = require("../utils_/platformSettings");
const platform = await getPlatformSettings();

const requestedRole = role || "fan";

if (requestedRole === "creator" && !platform.creatorRegistration) {
    return res.status(403).json({
        error: "Creator registration is currently disabled."
    });
}

if (requestedRole === "fan" && !platform.allowFreeRegistration) {
    return res.status(403).json({
        error: "New fan registrations are currently disabled."
    });
}

const cleanName = name.trim();
const cleanEmail = email.toLowerCase().trim();
const existingUser = await User.findOne({
    email: cleanEmail
});


if (existingUser) return res.status(400).json({ error: 'User already exists' });
if(password.length < 8){
   return res.status(400).json({
      error:"Password must be at least 8 characters."
   })
}
const hashedPassword = await bcrypt.hash(password, 10);

const { resolveReferrerFromCode, ensureReferralCode } = require("../utils_/referral");
let referrer = null;
if (ref) {
    referrer = await resolveReferrerFromCode(ref);
}

const user = new User({
    name: cleanName,
    email: cleanEmail,
    password: hashedPassword,
    role: requestedRole,
    membership: {
        plan: requestedRole === "fan" ? platform.defaultMembership : "FREE",
        status: "active",
    },
    referredBy: referrer ? referrer._id : null,
});
if (!name || !email || !password) {
    return res.status(400).json({
        error: "All fields are required"
    });
}
await user.save();

try {
  await ensureReferralCode(user);
} catch (err) {
  console.error("Referral code generation failed:", err.message);
}

if (referrer) {
  User.updateOne(
    { _id: referrer._id },
    { $inc: { "referralStats.count": 1 } }
  ).catch(() => {});
}

// Fire-and-forget: SMTP can hang for 30+s and would block the
// response, causing the client to time out even though the user
// was already saved above.
sendWelcomeEmail(user).catch((err) =>
  console.error("Welcome email failed:", err.message),
);
notifyAdminNewUser(user).catch((err) =>
  console.error("Admin notify failed:", err.message),
);

const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
const safeUser = await User.findById(user._id).select("-password");

res.status(201).json({
    token,
    user: safeUser
});
} catch (error) {
res.status(500).json({ error: error.message });
}

};

exports.login = async (req, res) => {
try {
const { email, password } = req.body;

if (!email || !password) {
 
   return res.status(400).json({
      error:"Email and password required."
   })
}

const cleanEmail = email.toLowerCase().trim();

const user = await User.findOne({
    email: cleanEmail
});
if (!user) return res.status(400).json({ error: 'Invalid credentials' });

const isMatch = await bcrypt.compare(password, user.password);
if (!isMatch) return res.status(400).json({ error: 'Invalid credentials' });

const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
const safeUser = await User.findById(user._id).select("-password");

res.json({
    token,
    user: safeUser
});} catch (error) {
res.status(500).json({ error: error.message });
}
};
const {
    forgotPasswordEmail,
} = require("../services/emailService");

exports.forgotPassword = async (req, res) => {
try {
const { email } = req.body;
const cleanEmail = email.toLowerCase().trim();

const user = await User.findOne({
    email: cleanEmail
});if (!user) return res.status(404).json({ error: 'User not found' });

const resetToken = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '15m' });
const resetLink =
`${process.env.FRONTEND_URL}/reset-password/${resetToken}`;

await forgotPasswordEmail(
    user,
    resetLink
);

res.json({ success: true, message: 'Reset link sent to email' });
} catch (error) {
res.status(500).json({ error: error.message });
}
};
const {
    passwordChangedEmail,
} = require("../services/emailService");
exports.changePassword = async (req, res) => {
try {
const { currentPassword, newPassword } = req.body;
const user = await User.findById(req.user._id);
if(!user){
   return res.status(404).json({
      error:"User not found"
   })
}

if(!newPassword || newPassword.length < 8){
    return res.status(400).json({
        error:"Password must be at least 8 characters."
    });
}

const isMatch = await bcrypt.compare(currentPassword, user.password);
if (!isMatch) return res.status(400).json({ error: 'Current password incorrect' });

user.password = await bcrypt.hash(newPassword, 10);
await user.save();


await passwordChangedEmail(user);
res.json({ success: true, message: 'Password changed successfully' });
} catch (error) {
res.status(500).json({ error: error.message });
}
};

exports.resetPassword = async (req, res) => {
    try {

        const { token } = req.params;
        const { password } = req.body;

        if (!password || password.length < 8) {
            return res.status(400).json({
                error: "Password must be at least 8 characters."
            });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        const user = await User.findById(decoded.id);

        if (!user) {
            return res.status(404).json({
                error: "User not found"
            });
        }

        user.password = await bcrypt.hash(password, 10);

        await user.save();

        res.json({
            success: true,
            message: "Password reset successful."
        });

    } catch (err) {

        res.status(400).json({
            error: "Invalid or expired reset token."
        });

    }
};

exports.getMe = async (req, res) => {

    const user = await User.findById(req.user._id)
        .select("-password");

    res.json(user);

};
const {
    profileCompletedEmail,
} = require("../services/emailService");
exports.completeProfile = async (req, res) => {
    try {

        const {
            phoneNumber,
            dateOfBirth,
            gender,
            country,
            state,
            city,
            bio
        } = req.body;

        const user = await User.findById(req.user._id);

        if (!user) {
            return res.status(404).json({
                error: "User not found"
            });
        }

        user.phoneNumber = phoneNumber;
        user.dateOfBirth = dateOfBirth;
        user.gender = gender;
        user.country = country;
        user.state = state;
        user.city = city;
        user.bio = bio;
        user.profileCompleted = true;

      await user.save();

try {
    await profileCompletedEmail(user);
} catch (err) {
    console.error("Profile email failed:", err.message);
}

return res.json({
    success: true,
    message: "Profile completed successfully.",
});
    } catch (error) {

        res.status(500).json({
            error: error.message
        });

    }
};

const cloudinary = require("../utils_/cloudinary");

exports.uploadProfileImage = async (req, res) => {
    try {

        console.log(req.file);

        if (!req.file) {
            return res.status(400).json({
                error: "Image is required."
            });
        }

        const result = await cloudinary.uploader.upload(req.file.path, {
            folder: "brysontyler/profile-images",
        });

        const user = await User.findByIdAndUpdate(
            req.user._id,
            {
                profileImage: result.secure_url,
            },
            {
                new: true,
            }
        ).select("-password");

        return res.json({
            success: true,
            user,
        });

    } catch (error) {
        return res.status(500).json({
            error: error.message,
        });
    }
};

exports.uploadCoverImage = async (req, res) => {
    try {

        if (!req.file) {
            return res.status(400).json({
                error: "Image is required."
            });
        }

        const result = await cloudinary.uploader.upload(
            req.file.path,
            {
                folder: "brysontyler/cover-images"
            }
        );


     const user = await User.findByIdAndUpdate(
    req.user._id,
    {
        coverImage: result.secure_url
    },
    {
        new: true
    }
).select("-password");

res.json({
    success: true,
    user
});

    } catch (error) {

        res.status(500).json({
            error: error.message
        });

    }
};

exports.getOnboardingStatus = async (req, res) => {

    try {

        const user = await User.findById(req.user._id);

        res.json({

            profileCompleted: user.profileCompleted,

            profileImageUploaded: !!user.profileImage,

            coverImageUploaded: !!user.coverImage,

            kycStatus: user.kyc?.status || "pending",

           creatorApproval:
user.creatorApproval.status

        });

    } catch (error) {

        res.status(500).json({
            error: error.message
        });

    }

};
    const {
  creatorApplicationReceived,
  notifyAdminCreatorApplication,
  creatorApprovedEmail,
} = require("../services/emailService");
const { getSettings } = require("../utils_/platformSettings");
exports.submitCreatorApplication = async (req, res) => {

    try {

        const {
            stageName,
            category,
            socialLinks
        } = req.body;

        const user = await User.findById(req.user._id);

       user.creatorApplication = {

    stageName,

    category,

    socialLinks,

    submittedAt: new Date(),

};

const platform = await getSettings();

if (platform.autoApproveCreators) {
  user.creatorApproval = {
    ...(user.creatorApproval?.toObject?.() || user.creatorApproval || {}),
    status: "approved",
    reviewedAt: new Date(),
    rejectionReason: "",
  };
} else {
  user.creatorApproval.status = "pending";
}

        await user.save();


try {
  if (platform.autoApproveCreators) {
    await creatorApprovedEmail(user);
  } else {
    await creatorApplicationReceived(user);
    await notifyAdminCreatorApplication(user);
  }
} catch (err) {
  console.log(err);
}

        res.json({

            success: true,

            message: platform.autoApproveCreators
                ? "Creator application auto-approved."
                : "Creator verification submitted."

        });

    } catch (error) {

        res.status(500).json({
            error: error.message
        });

    }

};

exports.updateProfile = async (req, res) => {
    try {

        const user = await User.findById(req.user._id);

        if (!user) {
            return res.status(404).json({
                error: "User not found"
            });
        }

        user.name = req.body.name;
        user.phoneNumber = req.body.phoneNumber;
        user.bio = req.body.bio;
        user.country = req.body.country;
        user.state = req.body.state;
        user.city = req.body.city;

user.creatorApplication.stageName =
            req.body.stageName;

user.creatorApplication.socialLinks =
            req.body.socialLinks;

        await user.save();

        const updatedUser = await User.findById(user._id)
            .select("-password");

        res.json({
            success: true,
            user: updatedUser
        });

    } catch (error) {

        res.status(500).json({
            error: error.message
        });

    }
};

exports.adminLogin = async (req, res) => {
    try {

        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                error: "Email and password are required.",
            });
        }

        const cleanEmail = email.toLowerCase().trim();

        const user = await User.findOne({
            email: cleanEmail,
        });

        if (!user) {
            return res.status(401).json({
                error: "Invalid credentials.",
            });
        }

        const isMatch = await bcrypt.compare(
            password,
            user.password
        );

        if (!isMatch) {
            return res.status(401).json({
                error: "Invalid credentials.",
            });
        }

        if (user.role !== "admin") {
            return res.status(403).json({
                error: "Access denied. Admins only.",
            });
        }

        const token = jwt.sign(
            {
                id: user._id,
                role: user.role,
            },
            process.env.JWT_SECRET,
            {
                expiresIn: "7d",
            }
        );

        const safeUser = await User.findById(user._id)
            .select("-password");

        res.json({
            success: true,
            token,
            user: safeUser,
        });

    } catch (err) {

        res.status(500).json({
            error: err.message,
        });

    }
};


exports.submitCreatorForReview = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);

    console.log("USER ROLE:", user?.role);
    console.log("STATUS:", user?.creatorApproval?.status);

    if (!user) {
      return res.status(404).json({
        error: "User not found",
      });
    }

    if (user.role !== "creator") {
      return res.status(400).json({
        error: "Only creators can apply.",
      });
    }

    if (user.creatorApproval.status === "pending") {
      return res.status(400).json({
        error: "Application already submitted.",
      });
    }

    user.creatorApproval.status = "pending";
    user.creatorApplication.submittedAt = new Date();

    await user.save();

    const updatedUser = await User.findById(user._id)
      .select("-password");

    // =========================================
    // CREATOR NOTIFICATION
    // =========================================

    await createNotification({
      recipient: user._id,
      type: "creator_application_submitted",
      title: "Application Submitted",
      message:
        "Your creator application has been submitted and is awaiting review.",
      link: "/dashboard",
    });

    // =========================================
    // RESPONSE
    // =========================================

    res.json({
      success: true,
      user: updatedUser,
    });

    // =========================================
    // EMAILS
    // =========================================

    try {
      await creatorApplicationReceived(updatedUser);
      await notifyAdminCreatorApplication(updatedUser);
    } catch (err) {
      console.error("APPLICATION EMAIL ERROR:", err);
    }

  } catch (err) {
    console.error(err);

    res.status(500).json({
      error: err.message,
    });
  }
};

exports.getPublicProfile = async (req, res) => {
  try {
    const { username } = req.params;

    const user = await User.findOne({
      $or: [
        {
          "creatorApplication.stageName": username,
        },
        {
          name: new RegExp(`^${username}$`, "i"),
        },
      ],
    }).select("-password");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Profile not found",
      });
    }

    const Follow = require("../models_/follow");

    const [videos, followerCount] = await Promise.all([
      Content.find({
        creatorId: user._id,
        status: "published",
        mediaType: { $ne: "status" },
      })
        .select(
          "title description thumbnail previewUrl duration membership views visibility mediaType createdAt"
        )
        .sort({ createdAt: -1 })
        .limit(12)
        .lean(),
      Follow.countDocuments({ creator: user._id }),
    ]);

    res.json({
      success: true,
      profile: user,
      videos,
      stats: {
        totalVideos: videos.length,
        followerCount,
      },
    });
  } catch (err) {
    console.error(err);

    res.status(500).json({
      success: false,
      message: "Failed to load profile",
    });
  }
};