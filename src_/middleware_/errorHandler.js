const isProd = () => process.env.NODE_ENV === "production";

const sanitizeServerErrors = (req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 500 && res.statusCode < 600) {
      console.error("5xx response:", {
        method: req.method,
        url: req.originalUrl,
        statusCode: res.statusCode,
        body,
      });
      if (isProd()) {
        return originalJson({ error: "Internal server error" });
      }
    }
    return originalJson(body);
  };
  next();
};

const errorHandler = (err, req, res, next) => {
  console.error("Server error:", {
    method: req.method,
    url: req.originalUrl,
    message: err.message,
    stack: err.stack,
  });

  const status = err.status || err.statusCode || 500;

  if (status >= 500 && isProd()) {
    return res.status(status).json({ error: "Internal server error" });
  }

  return res.status(status).json({
    error: err.message || "Internal server error",
  });
};

module.exports = { errorHandler, sanitizeServerErrors };
