// Outgoing email (alerts) through the Resend HTTP API.
// Env: RESEND_API_KEY (required), ALERT_EMAIL_FROM (verified sender, e.g. "SpeedLab <alerts@your-domain.com>").
// Without a verified domain Resend only delivers to the email address of the Resend account.

export const emailConfigured = () => !!process.env.RESEND_API_KEY;

export async function sendEmail({ to, subject, html, text }) {
  if (!emailConfigured()) throw new Error('Email is not configured (RESEND_API_KEY)');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: process.env.ALERT_EMAIL_FROM || 'SpeedLab Pro <onboarding@resend.dev>',
      to: [to],
      subject: subject.slice(0, 200),
      html,
      text,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Email failed (${res.status}): ${body.message || body.error || 'unknown error'}`);
  return body;
}
