const mongoose = require("mongoose");
require("dotenv").config();

const User = require("../src_/models_/user");

async function migrate() {
    try {
        await mongoose.connect(process.env.MONGO_URI);

        const result = await User.collection.updateMany(
            {
                "membership.plan": "FREE",
                "membership.status": { $ne: "active" },
            },
            {
                $set: { "membership.status": "active" },
            }
        );

        console.log(
            `Matched ${result.matchedCount} FREE users, updated ${result.modifiedCount} to status "active".`
        );

        process.exit();
    } catch (err) {
        console.error(err);
        process.exit(1);
    }
}

migrate();
