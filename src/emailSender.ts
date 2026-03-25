import nodemailer from "nodemailer";

export async function sendEmail(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<void> {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;

  if (!user || !pass) {
    throw new Error(
      "GMAIL_USER and GMAIL_APP_PASSWORD must be set in .env file"
    );
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
  });

  await transporter.sendMail({
    from: `"Startup Ideas Bot" <${user}>`,
    to: params.to,
    subject: params.subject,
    html: params.html,
  });

  console.log(`  ↳ Email sent to ${params.to}`);
}
