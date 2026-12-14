const nodemailer = require("nodemailer");
require("dotenv").config();

const { getSettings } = require("./platformSettings");

const transporter = nodemailer.createTransport({
  host: "smtp-relay.brevo.com",
  port: 587,
  secure: false,
  auth: {
    user: process.env.BREVO_SMTP_LOGIN,
    pass: process.env.BREVO_SMTP_KEY,
  },
});

exports.sendEmail = async ({ to, subject, html, transactional = false }) => {
  try {
    if (!transactional) {
      const platform = await getSettings();
      if (!platform.emailNotifications) {
        console.log(`[mailer] notification suppressed (emailNotifications off): ${subject}`);
        return { suppressed: true };
      }
    }

    return await transporter.sendMail({
      from: `"${process.env.MAIL_FROM_NAME}" <${process.env.MAIL_FROM_EMAIL}>`,
      to,
      subject,
      html,
    });
  } catch (err) {
    console.error(err);
    throw err;
  }
};