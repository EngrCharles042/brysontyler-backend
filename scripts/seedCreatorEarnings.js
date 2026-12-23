/**
 * Seed synthetic creator earnings so the payout/statements flow can be tested
 * end-to-end without needing real fan payments.
 *
 * Usage:
 *   node scripts/seedCreatorEarnings.js <creatorEmail> [totalUsd=500] [rows=6]
 *
 * Clean up later:
 *   node scripts/seedCreatorEarnings.js --cleanup <creatorEmail>
 *
 * Seeded rows use orderId prefix "TEST_SEED_" and paymentId "test_seed_*",
 * which the cleanup command uses to find and remove them.
 */

require("dotenv").config();
const mongoose = require("mongoose");

const User = require("../src_/models_/user");
const Payment = require("../src_/models_/payment");

const MONGO_URI = process.env.MONGO_URI || process.env.MONGODB_URI;
const FEE_RATE = Number(process.env.PLATFORM_FEE_RATE || 0.2);

const TEST_FANS = [
  "Alex",
  "Jordan",
  "Taylor",
  "Casey",
  "Riley",
  "Morgan",
  "Sky",
  "Blake",
];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const randInt = (min, max) =>
  Math.floor(Math.random() * (max - min + 1)) + min;

const randomDateWithinDays = (days) => {
  const now = Date.now();
  const offset = Math.floor(Math.random() * days * 24 * 60 * 60 * 1000);
  return new Date(now - offset);
};

const ensureTestFan = async (name) => {
  const email = `test_${name.toLowerCase()}_fan@brysontyler.test`;
  let fan = await User.findOne({ email });
  if (!fan) {
    fan = await User.create({
      name,
      email,
      password: `TEST_SEED_${Date.now()}_${Math.random()}`,
      role: "fan",
    });
  }
  return fan;
};

const seed = async (email, totalUsd, rows) => {
  const creator = await User.findOne({ email: email.toLowerCase() });
  if (!creator) {
    console.error(`No user found for email: ${email}`);
    process.exit(1);
  }
  if (creator.role !== "creator") {
    console.warn(
      `Warning: user is role "${creator.role}", not "creator" — continuing anyway.`
    );
  }

  const fanPool = await Promise.all(TEST_FANS.map(ensureTestFan));

  const perRow = Math.max(5, Math.floor(totalUsd / rows));
  const payments = [];

  for (let i = 0; i < rows; i++) {
    const paymentType = Math.random() < 0.7 ? "subscription" : "tip";
    const amount =
      paymentType === "subscription" ? perRow : randInt(2, 25);
    const fee = Math.round(amount * FEE_RATE * 100) / 100;
    const net = Math.max(0, amount - fee);
    const fan = pick(fanPool);
    const ts = Date.now();

    payments.push({
      userId: fan._id,
      creatorId: creator._id,
      paymentType,
      amount,
      platformFee: fee,
      netAmount: net,
      currency: "USD",
      completed: true,
      paymentStatus: "finished",
      paymentProvider: "chain2pay",
      orderId: `TEST_SEED_${ts}_${i}`,
      paymentId: `test_seed_${ts}_${i}`,
      createdAt: randomDateWithinDays(60),
    });
  }

  const inserted = await Payment.insertMany(payments);
  const gross = inserted.reduce((s, p) => s + p.amount, 0);
  const totalNet = inserted.reduce((s, p) => s + p.netAmount, 0);

  console.log(
    `Seeded ${inserted.length} payments for ${creator.email} — gross $${gross.toFixed(2)}, net $${totalNet.toFixed(2)}`
  );
};

const cleanup = async (email) => {
  const creator = await User.findOne({ email: email.toLowerCase() });
  if (!creator) {
    console.error(`No user found for email: ${email}`);
    process.exit(1);
  }
  const paymentRes = await Payment.deleteMany({
    creatorId: creator._id,
    orderId: { $regex: /^TEST_SEED_/ },
  });
  const userRes = await User.deleteMany({
    email: { $regex: /^test_.*_fan@brysontyler\.test$/ },
  });
  console.log(
    `Removed ${paymentRes.deletedCount} seeded payments for ${creator.email} and ${userRes.deletedCount} test fan accounts.`
  );
};

const main = async () => {
  if (!MONGO_URI) {
    console.error("MONGO_URI (or MONGODB_URI) is not set in your env.");
    process.exit(1);
  }

  await mongoose.connect(MONGO_URI);

  try {
    const args = process.argv.slice(2);
    if (args[0] === "--cleanup") {
      if (!args[1]) {
        console.error("Usage: node scripts/seedCreatorEarnings.js --cleanup <email>");
        process.exit(1);
      }
      await cleanup(args[1]);
    } else {
      if (!args[0]) {
        console.error(
          "Usage: node scripts/seedCreatorEarnings.js <creatorEmail> [totalUsd=500] [rows=6]"
        );
        process.exit(1);
      }
      const email = args[0];
      const totalUsd = Number(args[1]) || 500;
      const rows = Number(args[2]) || 6;
      await seed(email, totalUsd, rows);
    }
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
