// Outgoing email (alerts).
// 1) SMTP (e.g. Gmail with an App Password) when SMTP_USER + SMTP_PASS are set – can email anyone, no domain needed.
//    Env: SMTP_USER, SMTP_PASS, optional SMTP_HOST (smtp.gmail.com), SMTP_PORT (587, STARTTLS; 465 = implicit TLS), SMTP_FROM.
// 2) Otherwise the Resend HTTP API: RESEND_API_KEY, optional ALERT_EMAIL_FROM (verified domain).
//    Without a verified domain Resend only delivers to the email address of the Resend account.

let transport = null;

export const smtpConfigured = () => !!(process.env.SMTP_USER && process.env.SMTP_PASS);
export const emailConfigured = () => smtpConfigured() || !!process.env.RESEND_API_KEY;
export const emailProvider = () => (smtpConfigured() ? 'smtp' : process.env.RESEND_API_KEY ? 'resend' : null);

async function sendSmtp({ to, subject, html, text }) {
  if (!transport) {
    const { default: nodemailer } = await import('nodemailer');
    const port = Number(process.env.SMTP_PORT || 587);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }
  try {
    return await transport.sendMail({ from: process.env.SMTP_FROM || `SpeedLab Pro <${process.env.SMTP_USER}>`, to, subject, html, text });
  } catch (err) {
    const msg = /535|Username and Password not accepted|Invalid login/i.test(err.message)
      ? 'SMTP login failed – check SMTP_USER and the App Password (SMTP_PASS)'
      : err.message || err.code || 'could not connect to the SMTP server';
    throw new Error(`Email failed: ${msg}`);
  }
}

async function sendResend({ to, subject, html, text }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: process.env.ALERT_EMAIL_FROM || 'SpeedLab Pro <onboarding@resend.dev>', to: [to], subject, html, text }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = res.status === 403 && /own email address/i.test(body.message || '')
      ? 'Resend without a verified domain can only email the Resend account owner – set up Gmail SMTP or verify a domain'
      : body.message || body.error || 'unknown error';
    throw new Error(`Email failed (${res.status}): ${msg}`);
  }
  return body;
}

export async function sendEmail({ to, subject, html, text }) {
  const mail = { to, subject: subject.slice(0, 200), html, text };
  if (smtpConfigured()) return sendSmtp(mail);
  if (process.env.RESEND_API_KEY) return sendResend(mail);
  throw new Error('Email is not configured on the server (SMTP or RESEND_API_KEY)');
}

/** "a@x.com, b@y.com" → unique, lower-case list (max 5). Invalid entries are returned separately. */
const EMAIL = /^[^\s@<>,;]{1,64}@[^\s@<>,;]{1,190}\.[a-z]{2,}$/i;
export function parseEmails(value) {
  const all = String(value || '').split(/[,;\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const valid = [...new Set(all.filter((e) => EMAIL.test(e)))];
  return { valid: valid.slice(0, 5), invalid: all.filter((e) => !EMAIL.test(e)), tooMany: valid.length > 5 };
}
