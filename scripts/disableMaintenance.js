require("dotenv").config();

const mongoose = require("mongoose");
const Settings = require("../src_/models_/settings");
const User = require("../src_/models_/user");

(async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log("MongoDB connected");

    const settings = await Settings.findOneAndUpdate(
      { singleton: "platform" },
      {
        $set: {
          maintenance: false,
          creatorRegistration: true,
          allowFreeRegistration: true,
          emailNotifications: true,
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    console.log("\n=== Platform settings ===");
    console.log("maintenance:", settings.maintenance);
    console.log("creatorRegistration:", settings.creatorRegistration);
    console.log("allowFreeRegistration:", settings.allowFreeRegistration);
    console.log("emailNotifications:", settings.emailNotifications);

    console.log("\n=== Admin accounts ===");
    const admins = await User.find({ role: "admin" })
      .select("name email role isSuspended suspensionReason")
      .lean();

    if (admins.length === 0) {
      console.log("NO ADMIN ACCOUNTS FOUND.");
    } else {
      admins.forEach((a) => {
        console.log(
          `- ${a.email} | role=${a.role} | suspended=${a.isSuspended || false}${
            a.suspensionReason ? ` (${a.suspensionReason})` : ""
          }`
        );
      });
    }

    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
})();
