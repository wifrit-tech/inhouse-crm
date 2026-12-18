import nodemailer from "nodemailer";
import { env } from "./tokens.js";

const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_SECURE,
  auth: {
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
  },
});

export async function sendAuthEmail(to: string, subject: string, text: string) {
  try{
    return await transporter.sendMail({
      from:{
        name: env.SMTP_SENDER_NAME,
        address: env.SMTP_SENDER_EMAIL,
      },
      to,
      subject,
      text,
    });
  }catch(error){
    throw new Error(
      `Email sending is failed: ${
        error instanceof Error ? error.message :"unkown error"
      }`,
    );
  }
}

export async function sendNotificationBestEffort(
  to: string,
  subject: string,
  text: string,
) {
  try {
    await sendAuthEmail(to, subject, text);
  } catch (error) {
    console.error(
      "Authentication email delivery failed",
      error instanceof Error ? error.message : "unknown error",
    );
  }
}
