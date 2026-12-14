const Content = require("../models_/content");
const cloudinary = require("../utils_/cloudinary");
const uploadToBunny = require("../utils_/bunny");
const { v4: uuid } = require("uuid");
const path = require("path");
const fs = require("fs");
const axios = require("axios");
const createNotification = require("../utils_/createNotification");
const ContentParticipant =
  require("../models_/contentparticipant");

const {
  getCache,
  setCache,
  deleteCacheByPattern,
} = require("../utils_/cache");

const { getSettings } = require("../utils_/platformSettings");

const CACHE_KEYS = {
  CONTENT: "admin:content",
  REVIEWED_CONTENT: "admin:reviewed-content",
  BRAND_GALLERY: "content:brand-gallery",
};


const CACHE_TTL = {
  LISTS: 60,
};
exports.uploadContent = async (req, res) => {
  try {
    console.log("=========== UPLOAD ===========");
    console.log("BODY:", req.body);
    console.log("FILES:", req.files);

    /*
    --------------------------------
    GET FILES
    --------------------------------
    */

    const video = req.files?.find(
      (file) => file.fieldname === "video"
    );

    const preview = req.files?.find(
      (file) => file.fieldname === "preview"
    );

    const thumbnail = req.files?.find(
      (file) => file.fieldname === "thumbnail"
    );

    const consentFiles =
      req.files?.filter((file) =>
        file.fieldname.startsWith("consent_")
      ) || [];

    /*
    --------------------------------
    VALIDATION
    --------------------------------
    */

    if (!video) {
      return res.status(400).json({
        success: false,
        error: "Video is required.",
      });
    }

    if (!preview) {
      return res.status(400).json({
        success: false,
        error: "Preview video is required.",
      });
    }

    if (!thumbnail) {
      return res.status(400).json({
        success: false,
        error: "Thumbnail is required.",
      });
    }

    if (!req.body.title?.trim()) {
      return res.status(400).json({
        success: false,
        error: "Title is required.",
      });
    }

    /*
    --------------------------------
    PARSE EXTERNAL MODELS
    --------------------------------
    */

    let externalModels = [];

    try {
      externalModels = req.body.externalModels
        ? JSON.parse(req.body.externalModels)
        : [];
    } catch (error) {
      return res.status(400).json({
        success: false,
        error: "Invalid external models data.",
      });
    }

    /*
    --------------------------------
    VALIDATE EXTERNAL MODEL CONSENTS
    --------------------------------
    */

    for (const model of externalModels) {
      const consentFile = consentFiles.find(
        (file) =>
          file.fieldname ===
          `consent_${model.id}`
      );

      if (!consentFile) {
        return res.status(400).json({
          success: false,
          error: `Signed consent form is required for ${model.fullName}.`,
        });
      }
    }

    /*
    --------------------------------
    UPLOAD FULL VIDEO TO BUNNY
    --------------------------------
    */

    const videoExtension = path.extname(
      video.originalname
    );

    const videoName =
      `${uuid()}${videoExtension}`;

    const bunnyVideo =
      await uploadToBunny(
        video.path,
        videoName
      );

    /*
    --------------------------------
    UPLOAD PREVIEW TO BUNNY
    --------------------------------
    */

    const previewExtension =
      path.extname(
        preview.originalname
      );

    const previewName =
      `${uuid()}${previewExtension}`;

    const bunnyPreview =
      await uploadToBunny(
        preview.path,
        previewName
      );

    /*
    --------------------------------
    UPLOAD THUMBNAIL TO CLOUDINARY
    --------------------------------
    */

    const thumb =
      await cloudinary.uploader.upload(
        thumbnail.path,
        {
          folder:
            "bryson-tyler/thumbnails",
          resource_type: "image",
        }
      );

      /*
--------------------------------
UPLOAD CONSENT FORMS TO CLOUDINARY
--------------------------------
*/

const uploadedConsents = {};

for (const model of externalModels) {

  const consentFile =
    consentFiles.find(
      (file) =>
        file.fieldname ===
        `consent_${model.id}`
    );

  if (!consentFile) {
    continue;
  }

  const consentUpload =
    await cloudinary.uploader.upload(
      consentFile.path,
      {
        folder:
          "bryson-tyler/consent-forms",

        resource_type:
          "auto",

        type:
          "upload",
      }
    );

  uploadedConsents[model.id] = {
    url:
      consentUpload.secure_url,

    publicId:
      consentUpload.public_id,

    originalName:
      consentFile.originalname,
  };
}

    /*
    --------------------------------
    CREATE CONTENT
    --------------------------------
    */

    const platform = await getSettings();

    const content =
      await Content.create({
        creatorId:
          req.user._id,

        title:
          req.body.title.trim(),

        description:
          req.body.description || "",

        category:
          req.body.category ||
          "General",

        tags:
          req.body.tags
            ? JSON.parse(req.body.tags)
            : [],

        visibility:
          req.body.visibility ||
          "free",

        membership:
          req.body.membership ||
          "free",

        price:
          Number(
            req.body.price || 0
          ),

        releaseDate:
          req.body.releaseDate ||
          null,

        status:
          platform.autoApproveContent
            ? "published"
            : "pending_review",

        featured:
          req.body.featured ===
          "true",

        allowComments:
          req.body.allowComments !==
          "false",

        ownerType:
          "creator",

        mediaType:
          req.body.mediaType ||
          "video",

        fileUrl:
          bunnyVideo.fileUrl,

        storageProvider:
          "bunny",

        storageKey:
          bunnyVideo.fileName,

        previewUrl:
          bunnyPreview.fileUrl,

        previewStorageKey:
          bunnyPreview.fileName,

        thumbnail:
          thumb.secure_url,

        taggedCreators:
          req.body.taggedCreators
            ? JSON.parse(
                req.body.taggedCreators
              )
            : [],

        approvedCollaborators:
          [],

        consentRequired:
          externalModels.length > 0,

        participantConsentStatus:
          externalModels.length > 0
            ? "pending"
            : "not_required",

        protection:
          req.body.protection
            ? JSON.parse(
                req.body.protection
              )
            : {},
      });

    /*
    --------------------------------
    CREATE EXTERNAL PARTICIPANTS
    AND UPLOAD CONSENT FORMS
    --------------------------------
    */

    for (
      const model of externalModels
    ) {
      const consentFile =
        consentFiles.find(
          (file) =>
            file.fieldname ===
            `consent_${model.id}`
        );

      if (!consentFile) {
        continue;
      }

      /*
      --------------------------------
      UPLOAD CONSENT FORM TO CLOUDINARY
      --------------------------------

      auto resource_type allows:
      PDF
      JPG
      JPEG
      PNG
      */

      const consentUpload =
        await cloudinary.uploader.upload(
          consentFile.path,
          {
            folder:
              "bryson-tyler/consent-forms",

            resource_type:
              "auto",

            type:
              "upload",

            use_filename:
              false,

            unique_filename:
              true,
          }
        );

      console.log(
        "CONSENT UPLOADED:",
        consentUpload
      );

      /*
      --------------------------------
      CREATE PARTICIPANT
      --------------------------------
      */

      await ContentParticipant.create({
        contentId:
          content._id,

        submittedBy:
          req.user._id,

        fullName:
          model.fullName,

        email:
          model.email || "",

        participantType:
          "external_model",

        consentStatus:
          "uploaded",

        consentDocumentUrl:
          consentUpload.secure_url,

        consentCloudinaryId:
          consentUpload.public_id,

        consentDocumentName:
          consentFile.originalname,

        consentUploadedAt:
          new Date(),
      });
    }

    /*
    --------------------------------
    NOTIFICATION
    --------------------------------
    */

    await createNotification({
      recipient:
        req.user._id,

      type:
        "creator_content_uploaded",

      title:
        "Content Submitted",

      message:
        `Your content "${content.title}" has been submitted for review.`,

      link:
        "/dashboard/content",
    });

    /*
    --------------------------------
    DELETE TEMPORARY MULTER FILES
    --------------------------------
    */

    const filesToDelete =
      req.files || [];

    for (
      const file of filesToDelete
    ) {
      if (
        file.path &&
        fs.existsSync(file.path)
      ) {
        fs.unlinkSync(
          file.path
        );
      }
    }

    /*
    --------------------------------
    RESPONSE
    --------------------------------
    */

    return res.status(201).json({
      success: true,

      message:
        "Content uploaded successfully.",

      content,
    });

  } catch (error) {
    console.error(
      "UPLOAD CONTENT ERROR:",
      error
    );

    /*
    --------------------------------
    CLEAN TEMP FILES ON ERROR TOO
    --------------------------------
    */

    try {
      const filesToDelete =
        req.files || [];

      for (
        const file of filesToDelete
      ) {
        if (
          file.path &&
          fs.existsSync(file.path)
        ) {
          fs.unlinkSync(
            file.path
          );
        }
      }
    } catch (cleanupError) {
      console.error(
        "FILE CLEANUP ERROR:",
        cleanupError
      );
    }

    return res.status(500).json({
      success: false,

      error:
        error.message ||
        "Content upload failed.",
    });
  }
};

exports.getMyContent = async (req, res) => {

    try {

        const content = await Content.find({
            creatorId: req.user._id,
        })
        .populate("taggedCreators", "name")
        .sort({
            createdAt: -1,
        });

        console.log("MY CONTENT:", content);

        res.json({
            success: true,
            count: content.length,
            content,
        });

    } catch (error) {

        console.log(error);

        res.status(500).json({
            error: error.message,
        });

    }

};

exports.getAllContent = async (req, res) => {
    try {

        const content = await Content.find()
            .populate("creatorId", "name")
            .populate("taggedCreators", "name")
            .sort({ createdAt: -1 });

        res.json({
            success: true,
            count: content.length,
            content,
        });

    } catch (error) {

        res.status(500).json({
            error: error.message,
        });

    }
};

exports.getContentById = async (req, res) => {
    try {

        const content = await Content.findById(req.params.id)
            .populate("creatorId", "name email")
            .populate("taggedCreators", "name");

        if (!content) {
            return res.status(404).json({
                error: "Content not found.",
            });
        }

        res.json({
            success: true,
            content,
        });

    } catch (error) {

        res.status(500).json({
            error: error.message,
        });

    }
};


exports.updateContent = async (req, res) => {
  try {
    const content = await Content.findById(req.params.id);

    if (!content) {
      return res.status(404).json({
        success: false,
        error: "Content not found.",
      });
    }

    // Make sure the creator owns this content
    if (
      content.creatorId.toString() !==
      req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        error: "Unauthorized.",
      });
    }

    // ==============================
    // UPDATE FIELDS
    // ==============================

    if (req.body.title !== undefined) {
      content.title =
        req.body.title.trim();
    }

    if (req.body.description !== undefined) {
      content.description =
        req.body.description;
    }

    if (req.body.category !== undefined) {
      content.category =
        req.body.category;
    }

    if (req.body.visibility !== undefined) {
      content.visibility =
        req.body.visibility;
    }

    if (req.body.price !== undefined) {
      content.price =
        Number(req.body.price) || 0;
    }

    if (req.body.releaseDate !== undefined) {
      content.releaseDate =
        req.body.releaseDate;
    }

    if (req.body.releaseTime !== undefined) {
      content.releaseTime =
        req.body.releaseTime;
    }

    if (req.body.tags !== undefined) {
      // If tags are sent as JSON string
      if (typeof req.body.tags === "string") {
        try {
          content.tags =
            JSON.parse(req.body.tags);
        } catch {
          content.tags =
            req.body.tags
              .split(",")
              .map((tag) => tag.trim())
              .filter(Boolean);
        }
      } else {
        content.tags =
          req.body.tags;
      }
    }

    await content.save();

    return res.json({
      success: true,
      message: "Content updated successfully.",
      content,
    });

  } catch (error) {
    console.error(
      "UPDATE CONTENT ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      error:
        error.message ||
        "Failed to update content.",
    });
  }
};


exports.deleteContent = async (req, res) => {
  try {
    const content =
      await Content.findById(req.params.id);

    if (!content) {
      return res.status(404).json({
        success: false,
        error: "Content not found.",
      });
    }

    // ==============================
    // CHECK OWNERSHIP
    // ==============================

    if (
      content.creatorId.toString() !==
      req.user._id.toString()
    ) {
      return res.status(403).json({
        success: false,
        error: "Unauthorized.",
      });
    }

    // ==============================
    // DELETE VIDEO FROM BUNNY
    // ==============================

    if (
      content.mediaType?.toLowerCase() ===
        "video" &&
      content.storageKey
    ) {
      try {
        await axios.delete(
          `${process.env.BUNNY_STORAGE_HOST}/${process.env.BUNNY_STORAGE_ZONE}/${content.storageKey}`,
          {
            headers: {
              AccessKey:
                process.env.BUNNY_STORAGE_PASSWORD,
            },
          }
        );

        console.log(
          "Bunny video deleted:",
          content.storageKey
        );

      } catch (bunnyError) {
        console.error(
          "BUNNY VIDEO DELETE ERROR:",
          bunnyError.response?.data ||
            bunnyError.message
        );
      }
    }

    // ==============================
    // DELETE IMAGE COLLECTION
    // ==============================

    if (
      content.mediaType?.toLowerCase() ===
        "image" &&
      Array.isArray(content.images)
    ) {
      for (const image of content.images) {
        if (!image.storageKey) {
          continue;
        }

        try {
          await axios.delete(
            `${process.env.BUNNY_STORAGE_HOST}/${process.env.BUNNY_STORAGE_ZONE}/${image.storageKey}`,
            {
              headers: {
                AccessKey:
                  process.env.BUNNY_STORAGE_PASSWORD,
              },
            }
          );

          console.log(
            "Bunny image deleted:",
            image.storageKey
          );

        } catch (bunnyError) {
          console.error(
            "BUNNY IMAGE DELETE ERROR:",
            image.storageKey,
            bunnyError.response?.data ||
              bunnyError.message
          );
        }
      }
    }

    // ==============================
    // DELETE OLD CLOUDINARY THUMBNAIL
    // ==============================

    if (content.thumbnailCloudinaryId) {
      try {
        await cloudinary.uploader.destroy(
          content.thumbnailCloudinaryId
        );
      } catch (cloudinaryError) {
        console.error(
          "CLOUDINARY THUMBNAIL DELETE ERROR:",
          cloudinaryError.message
        );
      }
    }

    // ==============================
    // DELETE DATABASE RECORD
    // ==============================

    await content.deleteOne();

    return res.json({
      success: true,
      message:
        "Content deleted successfully.",
    });

  } catch (error) {
    console.error(
      "DELETE CONTENT ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      error:
        error.message ||
        "Failed to delete content.",
    });
  }
};
exports.searchContent = async (req, res) => {
    try {

        const { q } = req.query;

        const content = await Content.find({
            title: {
                $regex: q || "",
                $options: "i",
            },
        }).populate("creatorId", "name");

        res.json({
            success: true,
            count: content.length,
            content,
        });

    } catch (error) {

        res.status(500).json({
            error: error.message,
        });

    }
};

// ============================================================
// UPLOAD BRAND CONTENT
// ============================================================

exports.uploadBrandContent = async (req, res) => {
  console.log("REQ.USER:", req.user);
console.log(">>> uploadBrandContent started");
  try {
    const video = req.files?.video?.[0];
    const preview = req.files?.preview?.[0];
    const thumbnail = req.files?.thumbnail?.[0];

    // -----------------------------------------
    // VALIDATION
    // -----------------------------------------

    if (!video) {
      return res.status(400).json({
        success: false,
        error: "Video is required.",
      });
    }

    if (!preview) {
      return res.status(400).json({
        success: false,
        error: "Preview video is required.",
      });
    }

    if (!thumbnail) {
      return res.status(400).json({
        success: false,
        error: "Thumbnail is required.",
      });
    }

    if (!req.body.title) {
      return res.status(400).json({
        success: false,
        error: "Title is required.",
      });
    }

    // -----------------------------------------
    // UPLOAD FULL VIDEO TO BUNNY
    // -----------------------------------------

    const videoExtension = path.extname(
      video.originalname
    );

    const videoName =
      `${uuid()}${videoExtension}`;

    const bunnyVideo =
      await uploadToBunny(
        video.path,
        videoName
      );

    // -----------------------------------------
    // UPLOAD PREVIEW TO BUNNY
    // -----------------------------------------

    const previewExtension = path.extname(
      preview.originalname
    );

    const previewName =
      `${uuid()}${previewExtension}`;

    const bunnyPreview =
      await uploadToBunny(
        preview.path,
        previewName
      );

    // -----------------------------------------
    // UPLOAD THUMBNAIL TO CLOUDINARY
    // -----------------------------------------

    const thumb =
      await cloudinary.uploader.upload(
        thumbnail.path,
        {
          folder:
            "bryson-tyler/thumbnails",
        }
      );

    // -----------------------------------------
    // REMOVE LOCAL THUMBNAIL
    // -----------------------------------------

    if (fs.existsSync(thumbnail.path)) {
      fs.unlinkSync(thumbnail.path);
    }

    // -----------------------------------------
    // CREATE CONTENT
    // -----------------------------------------

    const content =
      await Content.create({

        creatorId:
          req.user._id,

        title:
          req.body.title.trim(),

        description:
          req.body.description || "",

        category:
          req.body.category || "General",

        tags:
          req.body.tags
            ? JSON.parse(req.body.tags)
            : [],

        geoBlocking:
          req.body.geoBlocking
            ? JSON.parse(req.body.geoBlocking)
            : {
                enabled: false,
                blockedCountries: [],
              },

        visibility:
          req.body.visibility || "free",

        membership:
          req.body.membership || "free",

        price:
          Number(req.body.price || 0),

        releaseDate:
          req.body.releaseDate || null,

        status:
          "published",

        featured:
          req.body.featured === "true",

        allowComments:
          req.body.allowComments !== "false",

        duration:
          Number(req.body.duration || 0),

        // IMPORTANT
        ownerType:
          "brand",

        mediaType:
          req.body.mediaType || "video",

        brandCollection:
          req.body.brandCollection ||
          "Bryson Tyler Originals",

        fileUrl:
          bunnyVideo.fileUrl,

        storageProvider:
          "bunny",

        storageKey:
          bunnyVideo.fileName,

        previewUrl:
          bunnyPreview.fileUrl,

        previewStorageKey:
          bunnyPreview.fileName,

        thumbnail:
          thumb.secure_url,

        thumbnailCloudinaryId:
          thumb.public_id,

        taggedCreators:
          req.body.taggedCreators
            ? JSON.parse(
                req.body.taggedCreators
              )
            : [],

        approvedCollaborators:
          [],

        protection:
          req.body.protection
            ? JSON.parse(
                req.body.protection
              )
            : {},
      });

    // -----------------------------------------
    // CLEAR BRAND GALLERY CACHE
    // -----------------------------------------

    await deleteCacheByPattern(
      CACHE_KEYS.BRAND_GALLERY
    );

    // -----------------------------------------
    // RESPONSE
    // -----------------------------------------

    return res.status(201).json({
      success: true,
      message:
        "Brand content uploaded successfully.",
      content,
    });

  } catch (error) {

    console.error(
      "UPLOAD BRAND CONTENT ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      error: error.message,
    });
  }
};

exports.getGallery = async (req, res) => {
    try {
        const content = await Content.find({
            status: "published",
            $or: [
                {
                    ownerType: "brand",
                },
                {
                    type: "brand",
                },
            ],
        })
        .sort({
            createdAt: -1,
        });

        res.json({
            success: true,
            content,
        });

    } catch (err) {
        console.error(
            "GET GALLERY ERROR:",
            err
        );

        res.status(500).json({
            success: false,
            error: err.message,
        });
    }
};
exports.watchContent = async (req, res) => {
    try {

        const content = await Content.findById(
            req.params.id
        );

        if (!content) {
            return res.status(404).json({
                success: false,
                error: "Video not found.",
            });
        }

        content.views += 1;
        await content.save();

        const userPlan =
            req.user?.membership?.plan?.toLowerCase() ||
            "free";

        const levels = {
            free: 1,
            vip: 2,
            elite: 3,
        };

        const required =
            levels[
                content.membership.toLowerCase()
            ];

        const current =
            levels[userPlan];

        const unlocked =
            current >= required;

        if (!unlocked) {

            return res.json({
                success: true,

                locked: true,

                membership:
                    content.membership,

                content: {
                    _id: content._id,
                    title: content.title,
                    description:
                        content.description,
                    thumbnail:
                        content.thumbnail,
                    duration:
                        content.duration,
                    previewUrl:
                        content.previewUrl,
                    views:
                        content.views,
                },
            });

        }

        return res.json({
            success: true,

            locked: false,

            content,
        });

    } catch (error) {

        console.log(error);

        res.status(500).json({
            success: false,
            error: error.message,
        });

    }
};
// ============================================================
// GET BRAND GALLERY
// ============================================================

exports.getBrandGallery = async (req, res) => {
  try {
    const videos = await Content.find({
      $or: [
        {
          ownerType: "brand",
        },
        {
          type: "brand",
        },
      ],
    })
      .sort({
        createdAt: -1,
      })
      .lean();

    return res.json({
      success: true,
      videos,
    });

  } catch (err) {
    console.error(
      "GET BRAND GALLERY ERROR:",
      err
    );

    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

// ============================================================
// DELETE BRAND VIDEO
// ============================================================

exports.deleteBrandVideo = async (req, res) => {
  try {
    const content = await Content.findById(req.params.id);

    if (!content) {
      return res.status(404).json({
        success: false,
        error: "Content not found.",
      });
    }

    // -----------------------------------------
    // MAKE SURE THIS IS BRAND CONTENT
    // -----------------------------------------

    if (
      content.ownerType !== "brand" &&
      content.type !== "brand"
    ) {
      return res.status(400).json({
        success: false,
        error:
          "This content does not belong to the brand gallery.",
      });
    }

    // =========================================
    // DELETE BRAND VIDEO FROM BUNNY
    // =========================================

    if (
      content.mediaType?.toLowerCase() === "video" &&
      content.storageKey
    ) {
      try {
        await axios.delete(
          `${process.env.BUNNY_STORAGE_HOST}/${process.env.BUNNY_STORAGE_ZONE}/${content.storageKey}`,
          {
            headers: {
              AccessKey:
                process.env.BUNNY_STORAGE_PASSWORD,
            },
          }
        );

        console.log(
          "Deleted Bunny video:",
          content.storageKey
        );
      } catch (err) {
        console.error(
          "BUNNY VIDEO DELETE ERROR:",
          err.response?.data || err.message
        );
      }
    }

    // =========================================
    // DELETE PREVIEW
    // =========================================

    if (content.previewStorageKey) {
      try {
        await axios.delete(
          `${process.env.BUNNY_STORAGE_HOST}/${process.env.BUNNY_STORAGE_ZONE}/${content.previewStorageKey}`,
          {
            headers: {
              AccessKey:
                process.env.BUNNY_STORAGE_PASSWORD,
            },
          }
        );

        console.log(
          "Deleted Bunny preview:",
          content.previewStorageKey
        );
      } catch (err) {
        console.error(
          "BUNNY PREVIEW DELETE ERROR:",
          err.response?.data || err.message
        );
      }
    }

    // =========================================
    // DELETE IMAGE GALLERY FROM BUNNY
    // =========================================

    if (
      content.mediaType?.toLowerCase() === "image" &&
      Array.isArray(content.images)
    ) {
      for (const image of content.images) {
        if (!image.storageKey) continue;

        try {
          await axios.delete(
            `${process.env.BUNNY_STORAGE_HOST}/${process.env.BUNNY_STORAGE_ZONE}/${image.storageKey}`,
            {
              headers: {
                AccessKey:
                  process.env.BUNNY_STORAGE_PASSWORD,
              },
            }
          );

          console.log(
            "Deleted Bunny image:",
            image.storageKey
          );
        } catch (err) {
          console.error(
            "BUNNY IMAGE DELETE ERROR:",
            err.response?.data || err.message
          );
        }
      }
    }

    // =========================================
    // DELETE THUMBNAIL
    // =========================================

    if (content.thumbnailCloudinaryId) {
      try {
        await cloudinary.uploader.destroy(
          content.thumbnailCloudinaryId
        );
      } catch (err) {
        console.error(
          "CLOUDINARY DELETE ERROR:",
          err.message
        );
      }
    }

    // =========================================
    // DELETE DATABASE RECORD
    // =========================================

    await content.deleteOne();

    // =========================================
    // CLEAR CACHE
    // =========================================

    await deleteCacheByPattern(
      `${CACHE_KEYS.BRAND_GALLERY}*`
    );

    return res.json({
      success: true,
      message: `${
        content.mediaType === "image"
          ? "Gallery"
          : "Video"
      } deleted successfully.`,
    });
  } catch (err) {
    console.error(
      "DELETE BRAND CONTENT ERROR:",
      err
    );

    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

exports.uploadBrandGallery = async (req, res) => {
  try {
    const images = req.files || [];

    if (!images.length) {
      return res.status(400).json({
        success: false,
        error: "At least one image is required.",
      });
    }

    if (!req.body.title?.trim()) {
      return res.status(400).json({
        success: false,
        error: "Title is required.",
      });
    }

    const uploadedImages = [];

    for (const image of images) {
      const extension = path.extname(
        image.originalname
      );

      const fileName =
        `gallery/${uuid()}${extension}`;

      const bunnyImage =
        await uploadToBunny(
          image.path,
          fileName
        );

      uploadedImages.push({
        url: bunnyImage.fileUrl,

        storageKey:
          bunnyImage.fileName,

        storageProvider:
          "bunny",
      });
    }

    const content =
      await Content.create({

        creatorId:
          req.user._id,

        title:
          req.body.title.trim(),

        description:
          req.body.description || "",

        category:
          req.body.category ||
          "General",

        tags:
          req.body.tags
            ? JSON.parse(req.body.tags)
            : [],

        visibility:
          req.body.visibility ||
          "free",

        membership:
          req.body.membership ||
          "free",

        price:
          Number(
            req.body.price || 0
          ),

        ownerType:
          "brand",

        mediaType:
          "image",

        images:
          uploadedImages,

        status:
          "published",

        featured:
          req.body.featured ===
          "true",

        allowComments:
          req.body.allowComments !==
          "false",

        brandCollection:
          req.body.brandCollection ||
          "Bryson Tyler Originals",

        protection:
          req.body.protection
            ? JSON.parse(
                req.body.protection
              )
            : {},
      });

    await deleteCacheByPattern(
      CACHE_KEYS.BRAND_GALLERY
    );

    return res.status(201).json({
      success: true,

      message:
        "Gallery images uploaded successfully.",

      content,
    });

  } catch (error) {

    console.error(
      "UPLOAD BRAND GALLERY ERROR:",
      error
    );

    return res.status(500).json({
      success: false,

      error:
        error.message ||
        "Gallery upload failed.",
    });
  }
};

exports.uploadCreatorImages = async (req, res) => {
  try {
    const images = req.files || [];

    if (!images.length) {
      return res.status(400).json({
        success: false,
        error: "At least one image is required.",
      });
    }

    if (!req.body.title?.trim()) {
      return res.status(400).json({
        success: false,
        error: "Title is required.",
      });
    }

    const uploadedImages = [];

    for (const image of images) {
      const extension = path.extname(
        image.originalname
      );

      const fileName =
        `creator-images/${uuid()}${extension}`;

      // Upload to Bunny
      const bunnyImage = await uploadToBunny(
        image.path,
        fileName
      );

      // IMPORTANT:
      // Map Bunny response fields to your
      // Content schema fields.
      uploadedImages.push({
        url: bunnyImage.fileUrl,

        storageKey:
          bunnyImage.fileName,

        storageProvider:
          "bunny",
      });
    }

    const content = await Content.create({
      creatorId: req.user._id,

      title: req.body.title.trim(),

      description:
        req.body.description || "",

      category:
        req.body.category || "General",

      tags: req.body.tags
        ? JSON.parse(req.body.tags)
        : [],

      visibility:
        req.body.visibility || "free",

      price:
        Number(req.body.price || 0),

      ownerType:
        "creator",

      mediaType:
        "image",

      images:
        uploadedImages,

      status:
        "published",

      featured:
        req.body.featured === "true",

      allowComments:
        req.body.allowComments !== "false",
    });

    return res.status(201).json({
      success: true,

      message:
        "Images uploaded successfully.",

      content,
    });

  } catch (error) {
    console.error(
      "UPLOAD CREATOR IMAGES ERROR:",
      error
    );

    return res.status(500).json({
      success: false,

      error:
        error.message ||
        "Image upload failed.",
    });
  }
};