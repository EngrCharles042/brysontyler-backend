const { getSettings } = require("../utils_/platformSettings");
const jwt = require("jsonwebtoken");
const User = require("../models_/user");

const SAFE_PATH_PREFIXES = [
  "/admin",
  "/auth/login",
  "/auth/me",
  "/auth/logout",
  "/webhooks",
  "/test-redis",
];

function isSafePath(path) {
  if (path === "/") return true;
  return SAFE_PATH_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + "/"));
}

async function isAdminRequest(req) {
  try {
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) return false;

    const token = header.slice(7);
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (!decoded?.id) return false;

    const user = await User.findById(decoded.id).select("role").lean();
    return user?.role === "admin";
  } catch {
    return false;
  }
}

module.exports = async function maintenanceMiddleware(req, res, next) {
  try {
    if (isSafePath(req.path)) return next();

    const settings = await getSettings();
    if (!settings.maintenance) return next();

    if (await isAdminRequest(req)) return next();

    return res.status(503).json({
      success: false,
      error: "The platform is currently under maintenance. Please check back shortly.",
      maintenance: true,
    });
  } catch (err) {
    console.error("maintenance middleware error:", err.message);
    return next();
  }
};
