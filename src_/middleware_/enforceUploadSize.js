const fs = require("fs");
const { getSettings } = require("../utils_/platformSettings");

function cleanupFiles(req) {
  const files = [
    ...(req.files || []),
    ...(req.file ? [req.file] : []),
  ];

  for (const file of files) {
    if (!file?.path) continue;
    fs.unlink(file.path, () => {});
  }
}

module.exports = async function enforceUploadSize(req, res, next) {
  try {
    const files = [
      ...(Array.isArray(req.files) ? req.files : []),
      ...(req.file ? [req.file] : []),
    ];

    if (files.length === 0) return next();

    const settings = await getSettings();
    const limitBytes = settings.maxUploadSize * 1024 * 1024;

    const offender = files.find(
      (file) => typeof file.size === "number" && file.size > limitBytes
    );

    if (offender) {
      cleanupFiles(req);

      return res.status(413).json({
        success: false,
        error: `Upload exceeds the platform limit of ${settings.maxUploadSize} MB.`,
      });
    }

    return next();
  } catch (err) {
    console.error("enforceUploadSize error:", err.message);
    return next();
  }
};
