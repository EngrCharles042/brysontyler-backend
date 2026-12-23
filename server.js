const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const http = require('http');
const connectDB = require('./src_/config_/db');
const { errorHandler, sanitizeServerErrors } = require('./src_/middleware_/errorHandler');
const { initializeSocket } = require('./src_/socket/socket');

dotenv.config();

connectDB();

const corsOrigin = process.env.CORS_ORIGIN;
if (!corsOrigin) {
  console.warn("CORS_ORIGIN is not set — refusing cross-origin requests until it is configured.");
}
const allowedOrigins = corsOrigin
  ? corsOrigin.split(",").map((o) => o.trim()).filter(Boolean)
  : [];

const corsOptions = {
  origin: allowedOrigins,
  credentials: true,
};

const app = express();

app.use((req, res, next) => {
  console.log("REQUEST HIT:", req.method, req.url);
  next();
});
const server = http.createServer(app);
initializeSocket(server);
app.use(cors(corsOptions));
app.use(
    express.json({
        verify: (req, _res, buf) => {
            req.rawBody = buf.toString("utf8");
        },
    })
);
app.use(sanitizeServerErrors);

app.use(require('./src_/middleware_/maintenance'));

// Routes
app.use('/auth', require('./src_/routes_/authRoutes'));
app.use('/public', require('./src_/routes_/publicRoutes'));
app.use('/follow', require('./src_/routes_/followRoutes'));
app.use('/push', require('./src_/routes_/pushRoutes'));
app.use('/comments', require('./src_/routes_/commentRoutes'));
app.use('/reactions', require('./src_/routes_/reactionRoutes'));
app.use('/polls', require('./src_/routes_/pollRoutes'));
app.use('/referrals', require('./src_/routes_/referralRoutes'));
app.use('/community', require('./src_/routes_/communityRoutes'));
app.use('/content', require('./src_/routes_/contentRoutes'));
app.use('/kyc', require('./src_/routes_/kycRoutes'));
app.use('/payments', require('./src_/routes_/paymentRoutes'));
app.use('/subscriptions', require('./src_/routes_/subscriptionRoutes'));
app.use('/creator', require('./src_/routes_/creatorRoutes'));
app.use('/live', require('./src_/routes_/liveRoutes'));
app.use('/messages', require('./src_/routes_/messageRoutes'));
app.use('/admin', require('./src_/routes_/adminRoutes'));
app.use('/webhooks', require('./src_/routes_/webhookRoutes'));
app.use('/coins', require('./src_/routes_/coinRoutes'));
app.use('/models', require('./src_/routes_/modelRoutes'));
app.use('/collaboration', require('./src_/routes_/collaborationRoutes'));
app.use('/twitter', require('./src_/routes_/twitterRoutes'));
app.use('/wallet', require('./src_/routes_/walletRoutes'));
app.use('/payouts', require('./src_/routes_/payoutRoutes'));
app.use('/fan', require('./src_/routes_/fanRoutes'));
app.use(
    "/membership",
    require("./src_/routes_/membershipRoutes")
);

app.use(
  "/notifications",require('./src_/routes_/notificationRoutes')

);


const redis = require("./src_/config_/redis");

app.get("/test-redis", async (req, res, next) => {
  try {
    await redis.set("test", "Hello Redis");

    const value = await redis.get("test");

    res.json({
      success: true,
      value,
    });
  } catch (error) {
    next(error);
  }
});

const {
  verifyEmailConnection,
} = require("./src_/services/emailService");

verifyEmailConnection();

app.get('/', (req, res) => res.send('Bryson Tyler Productions API Running'));

app.use(errorHandler);

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`Server running on port ${PORT}`));
