// Sending the sign-in code by email, through Resend (https://resend.com).
//
// Variables (Cloudflare > Worker > Settings > Variables and Secrets, runtime section):
//   RESEND_API_KEY   secret, from Resend > API Keys (permission: Sending access)
//   MAIL_FROM        optional, e.g.  LCKD <track@lckd.qa>   (the address must be on the domain verified in Resend)
// (RESEND_URL exists only so the local tests can use a pretend Resend; leave it unset in Cloudflare.)

export function emailReady(env) {
  return !!(env.RESEND_API_KEY && String(env.RESEND_API_KEY).length > 8);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// -> true when Resend accepted the message
export async function sendMail(env, { to, subject, text, html }, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  const res = await doFetch(env.RESEND_URL || 'https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM || 'LCKD <track@lckd.qa>', to: [to], subject, text, html }),
  });
  return res.ok;
}

// The email with the 6-digit code. Black and white like the rest of LCKD; bgcolor attributes so Gmail keeps the colours.
export function codeEmail(code) {
  const spaced = code.slice(0, 3) + ' ' + code.slice(3);
  const text = 'Your LCKD code is ' + spaced + '.\n\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.\n\nLCKD';
  const html = '<!doctype html><html><body style="margin:0;padding:0;background:#0a0a0a" bgcolor="#0a0a0a">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0a0a0a"><tr><td align="center" style="padding:32px 16px">' +
    '<table role="presentation" width="420" cellpadding="0" cellspacing="0" style="max-width:420px" bgcolor="#151515">' +
    '<tr><td style="padding:28px 28px 8px;font:700 20px Helvetica,Arial,sans-serif;letter-spacing:3px;color:#f2ede2">LCKD</td></tr>' +
    '<tr><td style="padding:8px 28px;font:16px Helvetica,Arial,sans-serif;color:#f2ede2">Your code to sign in to LCKD Track:</td></tr>' +
    '<tr><td align="center" style="padding:12px 28px;font:700 36px Helvetica,Arial,sans-serif;letter-spacing:8px;color:#4fd8c8">' + esc(spaced) + '</td></tr>' +
    '<tr><td style="padding:8px 28px 28px;font:14px Helvetica,Arial,sans-serif;color:#b8b2a4">It works for 10 minutes. If you did not ask for it, you can ignore this email.</td></tr>' +
    '</table></td></tr></table></body></html>';
  return { subject: 'Your LCKD code: ' + spaced, text, html };
}
