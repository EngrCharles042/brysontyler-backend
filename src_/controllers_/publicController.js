const User = require("../models_/user");
const Content = require("../models_/content");
const LiveSession = require("../models_/liveSession");
const Subscription = require("../models_/subscription");

exports.getPublicStats = async (req, res) => {
  try {
    const now = new Date();
    const startOfDay = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    );

    const [
      totalCreators,
      totalMembers,
      publishedVideos,
      uploadsToday,
      viewsAgg,
      vipMembers,
      eliteMembers,
    ] = await Promise.all([
      User.countDocuments({
        role: "creator",
        "creatorApproval.status": "approved",
      }),
      User.countDocuments({ role: "fan" }),
      Content.countDocuments({ status: "published" }),
      Content.countDocuments({
        status: "published",
        createdAt: { $gte: startOfDay },
      }),
      Content.aggregate([
        { $match: { status: "published" } },
        {
          $group: {
            _id: null,
            totalViews: { $sum: { $ifNull: ["$views", 0] } },
          },
        },
      ]),
      User.countDocuments({ "membership.plan": "VIP" }),
      User.countDocuments({ "membership.plan": "ELITE" }),
    ]);

    res.json({
      success: true,
      stats: {
        totalCreators,
        totalMembers,
        publishedVideos,
        uploadsToday,
        totalViews: viewsAgg?.[0]?.totalViews || 0,
        premiumMembers: vipMembers + eliteMembers,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

exports.getPublicCreators = async (req, res) => {
  try {
    const limit = Math.min(
      parseInt(req.query.limit, 10) || 12,
      50
    );

    const creators = await User.find({
      role: "creator",
      "creatorApproval.status": "approved",
    })
      .select(
        "name profileImage coverImage bio creatorApplication membership createdAt"
      )
      .limit(limit)
      .sort({ createdAt: -1 });

    const creatorsWithStats = await Promise.all(
      creators.map(async (creator) => {
        const [subscriberCount, contentCount] = await Promise.all([
          Subscription.countDocuments({
            creatorId: creator._id,
            status: "active",
          }),
          Content.countDocuments({
            creatorId: creator._id,
            status: "published",
          }),
        ]);

        return {
          _id: creator._id,
          name: creator.name,
          stageName: creator.creatorApplication?.stageName,
          profileImage: creator.profileImage,
          coverImage: creator.coverImage,
          bio: creator.bio,
          tier: creator.membership?.plan,
          subscriberCount,
          contentCount,
        };
      })
    );

    res.json({
      success: true,
      count: creatorsWithStats.length,
      creators: creatorsWithStats,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

exports.getPublicSearch = async (req, res) => {
  try {
    const { q, category, mediaType } = req.query;
    const limit = Math.min(
      parseInt(req.query.limit, 10) || 24,
      60
    );

    const filter = { status: "published" };

    if (q) {
      const rx = new RegExp(q.trim(), "i");
      filter.$or = [
        { title: rx },
        { description: rx },
        { tags: rx },
      ];
    }

    if (category && category.toLowerCase() !== "all") {
      filter.category = category;
    }

    if (mediaType && ["video", "image"].includes(mediaType)) {
      filter.mediaType = mediaType;
    }

    const content = await Content.find(filter)
      .populate(
        "creatorId",
        "name profileImage creatorApplication.stageName"
      )
      .sort({ createdAt: -1 })
      .limit(limit);

    res.json({
      success: true,
      count: content.length,
      content,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

exports.getPublicCategories = async (req, res) => {
  try {
    const categories = await Content.distinct("category", {
      status: "published",
    });

    res.json({
      success: true,
      categories: categories.filter(Boolean).sort(),
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

exports.getPublicLive = async (req, res) => {
  try {
    const populateFields =
      "name profileImage creatorApplication.stageName";

    const [sessions, upcoming] = await Promise.all([
      LiveSession.find({ isLive: true })
        .populate("creatorId", populateFields)
        .sort({ createdAt: -1 })
        .limit(12),
      LiveSession.find({
        status: "scheduled",
        scheduledDate: { $gte: new Date() },
      })
        .populate("creatorId", populateFields)
        .sort({ scheduledDate: 1 })
        .limit(6),
    ]);

    res.json({
      success: true,
      count: sessions.length,
      sessions,
      upcoming,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

const Follow = require("../models_/follow");

const htmlEscape = (str = "") =>
  String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const SITE_NAME = "Bryson Tyler";
const DEFAULT_IMAGE =
  "https://res.cloudinary.com/zy7u4nqi/image/upload/v1783268228/favicon2_tzcc8h.jpg";

const toOgImage = (url) => {
  if (!url || typeof url !== "string") return DEFAULT_IMAGE;
  if (url.includes("res.cloudinary.com") && url.includes("/upload/")) {
    return url.replace(
      "/upload/",
      "/upload/c_fill,g_auto,w_1200,h_630,f_auto,q_auto/"
    );
  }
  return url;
};

const renderOgPage = ({ title, description, image, url, type = "profile" }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${htmlEscape(title)}</title>
<meta name="description" content="${htmlEscape(description)}" />
<meta name="robots" content="index,follow" />
<link rel="canonical" href="${htmlEscape(url)}" />
<meta property="og:site_name" content="${SITE_NAME}" />
<meta property="og:type" content="${htmlEscape(type)}" />
<meta property="og:title" content="${htmlEscape(title)}" />
<meta property="og:description" content="${htmlEscape(description)}" />
<meta property="og:image" content="${htmlEscape(image)}" />
<meta property="og:url" content="${htmlEscape(url)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${htmlEscape(title)}" />
<meta name="twitter:description" content="${htmlEscape(description)}" />
<meta name="twitter:image" content="${htmlEscape(image)}" />
<meta http-equiv="refresh" content="0;url=${htmlEscape(url)}" />
</head>
<body><p>Redirecting to <a href="${htmlEscape(url)}">${htmlEscape(title)}</a>...</p></body>
</html>`;

exports.getProfileOg = async (req, res) => {
  try {
    const { username } = req.params;
    const frontendBase =
      process.env.FRONTEND_URL || "https://brysontyler.com";
    const canonical = `${frontendBase.replace(/\/$/, "")}/profile/${encodeURIComponent(
      username
    )}`;

    const user = await User.findOne({
      $or: [
        { "creatorApplication.stageName": username },
        { name: new RegExp(`^${username}$`, "i") },
      ],
    }).select(
      "name profileImage coverImage creatorApplication.stageName creatorApplication.bio"
    );

    if (!user) {
      return res.status(404).type("html").send(
        renderOgPage({
          title: `Profile not found — ${SITE_NAME}`,
          description: "This profile could not be found.",
          image: DEFAULT_IMAGE,
          url: canonical,
        })
      );
    }

    const displayName =
      user.creatorApplication?.stageName || user.name || "Creator";
    const bio =
      user.creatorApplication?.bio ||
      `Follow ${displayName} on ${SITE_NAME} for exclusive videos, livestreams and members-only content.`;
    const image = toOgImage(user.coverImage || user.profileImage);

    return res.type("html").send(
      renderOgPage({
        title: `${displayName} — ${SITE_NAME}`,
        description: bio,
        image,
        url: canonical,
        type: "profile",
      })
    );
  } catch (err) {
    console.error("getProfileOg error:", err);
    return res.status(500).type("html").send(
      renderOgPage({
        title: SITE_NAME,
        description: "Premium creator experiences.",
        image: DEFAULT_IMAGE,
        url: process.env.FRONTEND_URL || "https://brysontyler.com",
      })
    );
  }
};

exports.getSitemap = async (_req, res) => {
  try {
    const frontendBase =
      process.env.FRONTEND_URL || "https://brysontyler.com";
    const base = frontendBase.replace(/\/$/, "");

    const creators = await User.find({
      role: "creator",
      "creatorApproval.status": "approved",
    })
      .select("name creatorApplication.stageName updatedAt")
      .lean();

    const staticUrls = ["", "/creators", "/all-streams", "/search", "/login", "/signup"];
    const urls = [
      ...staticUrls.map(
        (p) =>
          `<url><loc>${base}${p}</loc><changefreq>daily</changefreq></url>`
      ),
      ...creators.map((c) => {
        const slug =
          c.creatorApplication?.stageName || c.name || "";
        if (!slug) return "";
        const lastmod = c.updatedAt
          ? new Date(c.updatedAt).toISOString()
          : "";
        return `<url><loc>${base}/profile/${encodeURIComponent(
          slug
        )}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}<changefreq>weekly</changefreq></url>`;
      }),
    ].filter(Boolean);

    res.type("application/xml").send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join(
        "\n"
      )}\n</urlset>`
    );
  } catch (err) {
    console.error("getSitemap error:", err);
    res.status(500).type("text/plain").send("sitemap error");
  }
};

exports.submitContact = async (req, res) => {
  try {
    const { name, email, username, subject, message } = req.body || {};
    const cleanName = String(name || "").trim();
    const cleanEmail = String(email || "").trim();
    const cleanUsername = String(username || "").trim().slice(0, 60);
    const cleanSubject = String(subject || "General").trim().slice(0, 120);
    const cleanMessage = String(message || "").trim();

    if (!cleanName || !cleanEmail || !cleanMessage) {
      return res.status(400).json({
        success: false,
        message: "Name, email and message are required.",
      });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email.",
      });
    }
    if (cleanMessage.length > 4000) {
      return res.status(400).json({
        success: false,
        message: "Message is too long.",
      });
    }

    const to =
      process.env.CONTACT_INBOX ||
      process.env.MAIL_FROM_EMAIL ||
      process.env.EMAIL_FROM;

    const body = `New contact form submission\n\nFrom: ${cleanName} <${cleanEmail}>\n${cleanUsername ? `Username: ${cleanUsername}\n` : ""}Subject: ${cleanSubject}\n\n${cleanMessage}\n\n--\nIP: ${req.ip || ""}\nUser-Agent: ${req.get("user-agent") || ""}`;

    try {
      const { sendEmail } = require("../utils_/mailer");
      if (typeof sendEmail === "function" && to) {
        const html = `<p><strong>From:</strong> ${cleanName} &lt;${cleanEmail}&gt;</p>
${cleanUsername ? `<p><strong>Username:</strong> ${cleanUsername.replace(/</g, "&lt;")}</p>` : ""}
<p><strong>Subject:</strong> ${cleanSubject}</p>
<pre style="white-space:pre-wrap;font-family:inherit">${cleanMessage.replace(/</g, "&lt;")}</pre>
<hr/>
<p style="color:#888;font-size:12px">IP: ${req.ip || ""}<br/>User-Agent: ${(req.get("user-agent") || "").replace(/</g, "&lt;")}</p>`;
        await sendEmail({
          to,
          subject: `[Contact] ${cleanSubject} — ${cleanName}`,
          html,
        });
      } else {
        console.log("CONTACT MESSAGE:", body);
      }
    } catch (mailErr) {
      console.error("Contact email failed:", mailErr?.message || mailErr);
      console.log("CONTACT MESSAGE:", body);
    }

    return res.json({ success: true });
  } catch (err) {
    console.error("submitContact error:", err);
    return res.status(500).json({
      success: false,
      message: "Could not send message.",
    });
  }
};

exports.getRobots = (_req, res) => {
  const frontendBase =
    process.env.FRONTEND_URL || "https://brysontyler.com";
  const base = frontendBase.replace(/\/$/, "");
  const apiBase =
    process.env.API_PUBLIC_URL ||
    "https://brysontyler-backend.onrender.com";
  res.type("text/plain").send(
    `User-agent: *\nAllow: /\nDisallow: /dashboard/\nDisallow: /admin/\nDisallow: /adminlogin\n\nSitemap: ${apiBase.replace(/\/$/, "")}/public/sitemap.xml\n`
  );
};
