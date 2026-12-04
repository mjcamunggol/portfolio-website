/**
 * Authenticated Gmail REST API (OAuth 2.0) Contact Handler — Cloudflare Pages Function
 * Endpoint: POST /api/contact
 *
 * Required Cloudflare Pages Secrets:
 *   - GMAIL_CLIENT_ID
 *   - GMAIL_CLIENT_SECRET
 *   - GMAIL_REFRESH_TOKEN
 * Optional Environment Variables:
 *   - GMAIL_SENDER_EMAIL      (default: "mjcamunggol@gmail.com")
 *   - GMAIL_SENDER_NAME       (default: "Marisa Camunggol")
 *   - GMAIL_RECIPIENT_EMAIL   (default: GMAIL_SENDER_EMAIL)
 *   - TURNSTILE_SECRET_KEY    (optional Cloudflare Turnstile verification)
 */

const MAX_BODY_BYTES = 16384;
const MIN_FILL_MS = 2200;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_REQUESTS = 3;
const DEDUPE_WINDOW_MS = 10 * 60 * 1000;

const ipBuckets = new Map();
const recentSubmissionHashes = new Map();
let cachedOAuthToken = { accessToken: null, expiresAt: 0 };

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}

function pruneMap(map, now) {
  if (map.size < 200) return;
  for (const [key, entry] of map.entries()) {
    const expiry = typeof entry === 'number' ? entry : entry.resetAt;
    if (expiry <= now) map.delete(key);
  }
}

function isAllowedOrigin(request) {
  const origin = request.headers.get('Origin') || '';
  const referer = request.headers.get('Referer') || '';
  const candidate = origin || referer;
  if (!candidate) return false;
  try {
    const url = new URL(candidate);
    const host = url.hostname.toLowerCase();
    return (
      host === 'mjcamunggol.com' ||
      host === 'www.mjcamunggol.com' ||
      host.endsWith('.pages.dev') ||
      host === 'localhost' ||
      host === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

function stripHeaderControls(str) {
  return String(str || '').replace(/[\r\n\0\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidEmail(email) {
  if (!email || email.length > 160) return false;
  if (/[\r\n\0\s]/.test(email)) return false;
  return /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/.test(email);
}

function generateReferenceId() {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  const now = new Date();
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
  return `MJC-${ymd}-${hex}`;
}

function formatManilaTimestamp(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-PH', {
      timeZone: 'Asia/Manila',
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(date) + ' PHT';
  } catch {
    return date.toUTCString();
  }
}

async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function wrapBase64Lines(b64, lineLen = 76) {
  const chunks = [];
  for (let i = 0; i < b64.length; i += lineLen) {
    chunks.push(b64.slice(i, i + lineLen));
  }
  return chunks.join('\r\n');
}

function encodeMimeHeaderWord(text) {
  const clean = stripHeaderControls(text);
  if (!clean) return '';
  if (/^[\x20-\x7E]*$/.test(clean) && !/[",<>()\\:;@[\]]/.test(clean)) {
    return clean;
  }
  return `=?UTF-8?B?${utf8ToBase64(clean)}?=`;
}

function formatAddressHeader(displayName, email) {
  const cleanEmail = stripHeaderControls(email);
  const cleanName = stripHeaderControls(displayName);
  if (!cleanName) return `<${cleanEmail}>`;
  return `${encodeMimeHeaderWord(cleanName)} <${cleanEmail}>`;
}

function buildRawMimeBase64Url({ fromName, fromEmail, toName, toEmail, replyToName, replyToEmail, subject, textBody, htmlBody, extraHeaders = {} }) {
  const boundaryBytes = new Uint8Array(12);
  crypto.getRandomValues(boundaryBytes);
  const boundary = '=_Part_' + Array.from(boundaryBytes, b => b.toString(16).padStart(2, '0')).join('');

  const headers = [
    `MIME-Version: 1.0`,
    `Date: ${new Date().toUTCString()}`,
    `From: ${formatAddressHeader(fromName, fromEmail)}`,
    `To: ${formatAddressHeader(toName, toEmail)}`,
    ...(replyToEmail ? [`Reply-To: ${formatAddressHeader(replyToName, replyToEmail)}`] : []),
    `Subject: =?UTF-8?B?${utf8ToBase64(stripHeaderControls(subject))}?=`,
    ...Object.entries(extraHeaders).map(([k, v]) => `${k}: ${stripHeaderControls(v)}`),
    `Content-Type: multipart/alternative; boundary="${boundary}"`
  ];

  const mime = [
    ...headers,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64Lines(utf8ToBase64(textBody)),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64Lines(utf8ToBase64(htmlBody)),
    '',
    `--${boundary}--`,
    ''
  ].join('\r\n');

  return utf8ToBase64(mime).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function buildOwnerEmailHtml({ referenceId, name, email, subject, message, submittedAt }) {
  const safeName = escapeHtml(name);
  const safeEmail = escapeHtml(email);
  const safeSubject = escapeHtml(subject);
  const safeRef = escapeHtml(referenceId);
  const safeTime = escapeHtml(submittedAt);
  const safeMessageHtml = escapeHtml(message).replace(/\r?\n/g, '<br />');
  const mailtoHref = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Re: ${subject} [${referenceId}]`)}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>New Portfolio Inquiry — ${safeRef}</title>
</head>
<body style="margin:0;padding:0;background-color:#eef3f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0e1420;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#eef3f6;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #d5e4e2;box-shadow:0 8px 28px rgba(8,12,18,0.06);">
          <tr>
            <td style="background-color:#080c12;border-top:4px solid #29aa9b;padding:22px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="font-family:'Courier New',Consolas,monospace;font-size:14px;font-weight:700;letter-spacing:0.06em;color:#e8edf5;">
                    <span style="color:#29aa9b;">[</span>MARISA CAMUNGGOL<span style="color:#29aa9b;">]</span>
                  </td>
                  <td align="right" style="font-family:'Courier New',Consolas,monospace;font-size:11px;font-weight:700;letter-spacing:0.08em;color:#29aa9b;text-transform:uppercase;">
                    NEW INQUIRY
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 28px 10px 28px;">
              <p style="margin:0 0 6px 0;font-family:'Courier New',Consolas,monospace;font-size:11px;font-weight:700;letter-spacing:0.1em;color:#137a6f;text-transform:uppercase;">
                Portfolio Contact Notification
              </p>
              <h1 style="margin:0 0 10px 0;font-size:22px;line-height:1.3;color:#080c12;font-weight:700;">
                ${safeSubject}
              </h1>
              <p style="margin:0;font-size:14px;line-height:1.6;color:#475569;">
                You received a new inquiry through <strong>mjcamunggol.com</strong>. Hit <strong>Reply</strong> in Gmail or use the button below to respond directly to <strong>${safeName}</strong>.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f5faf9;border:1px solid #d4e8e5;border-radius:12px;padding:18px 20px;">
                <tr>
                  <td colspan="2" style="padding-bottom:10px;border-bottom:1px solid #d9ebe8;font-family:'Courier New',Consolas,monospace;font-size:11px;font-weight:700;letter-spacing:0.09em;color:#137a6f;text-transform:uppercase;">
                    Sender &amp; Inquiry Summary
                  </td>
                </tr>
                <tr>
                  <td style="padding:10px 12px 4px 0;font-size:13px;color:#64748b;width:130px;vertical-align:top;"><strong>Reference ID</strong></td>
                  <td style="padding:10px 0 4px 0;font-family:'Courier New',Consolas,monospace;font-size:13px;color:#0e1420;font-weight:700;">${safeRef}</td>
                </tr>
                <tr>
                  <td style="padding:4px 12px 4px 0;font-size:13px;color:#64748b;vertical-align:top;"><strong>Visitor Name</strong></td>
                  <td style="padding:4px 0;font-size:14px;color:#0e1420;font-weight:600;">${safeName}</td>
                </tr>
                <tr>
                  <td style="padding:4px 12px 4px 0;font-size:13px;color:#64748b;vertical-align:top;"><strong>Reply-To Email</strong></td>
                  <td style="padding:4px 0;font-size:14px;"><a href="mailto:${safeEmail}" style="color:#137a6f;text-decoration:none;font-weight:600;">${safeEmail}</a></td>
                </tr>
                <tr>
                  <td style="padding:4px 12px 4px 0;font-size:13px;color:#64748b;vertical-align:top;"><strong>Subject</strong></td>
                  <td style="padding:4px 0;font-size:14px;color:#0e1420;">${safeSubject}</td>
                </tr>
                <tr>
                  <td style="padding:4px 12px 0 0;font-size:13px;color:#64748b;vertical-align:top;"><strong>Received</strong></td>
                  <td style="padding:4px 0 0 0;font-size:13px;color:#475569;">${safeTime}</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:4px 28px 20px 28px;">
              <p style="margin:0 0 8px 0;font-family:'Courier New',Consolas,monospace;font-size:11px;font-weight:700;letter-spacing:0.09em;color:#137a6f;text-transform:uppercase;">
                Submitted Message
              </p>
              <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #29aa9b;border-radius:8px;padding:16px 18px;font-size:14px;line-height:1.7;color:#1e293b;word-break:break-word;">
                ${safeMessageHtml}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:4px 28px 28px 28px;">
              <a href="${mailtoHref}" style="display:inline-block;background-color:#080c12;color:#ffffff;border:1px solid #29aa9b;text-decoration:none;padding:12px 22px;border-radius:8px;font-family:'Courier New',Consolas,monospace;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">
                Reply to ${safeName} &rarr;
              </a>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 28px;font-size:12px;line-height:1.6;color:#64748b;">
              Sent via authenticated Gmail API for <a href="https://mjcamunggol.com" style="color:#137a6f;text-decoration:none;font-weight:600;">mjcamunggol.com</a> &middot; Reply-To is set directly to ${safeEmail}.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildVisitorConfirmationHtml({ referenceId, name, subject, submittedAt, senderName, senderEmail }) {
  const safeName = escapeHtml(name);
  const safeSubject = escapeHtml(subject);
  const safeRef = escapeHtml(referenceId);
  const safeTime = escapeHtml(submittedAt);
  const safeSenderName = escapeHtml(senderName);
  const safeSenderEmail = escapeHtml(senderEmail);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Thank you for reaching out — ${safeSenderName}</title>
</head>
<body style="margin:0;padding:0;background-color:#eef3f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0e1420;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#eef3f6;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #d5e4e2;box-shadow:0 8px 28px rgba(8,12,18,0.06);">
          <tr>
            <td style="background-color:#080c12;border-top:4px solid #29aa9b;padding:22px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="font-family:'Courier New',Consolas,monospace;font-size:14px;font-weight:700;letter-spacing:0.06em;color:#e8edf5;">
                    <span style="color:#29aa9b;">[</span>MARISA CAMUNGGOL<span style="color:#29aa9b;">]</span>
                  </td>
                  <td align="right" style="font-family:'Courier New',Consolas,monospace;font-size:11px;font-weight:700;letter-spacing:0.08em;color:#29aa9b;text-transform:uppercase;">
                    MESSAGE RECEIVED
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 28px 12px 28px;">
              <h1 style="margin:0 0 12px 0;font-size:22px;line-height:1.3;color:#080c12;font-weight:700;">
                Thank you for getting in touch!
              </h1>
              <p style="margin:0 0 12px 0;font-size:15px;line-height:1.65;color:#334155;">
                Hi <strong>${safeName}</strong>,
              </p>
              <p style="margin:0;font-size:14px;line-height:1.7;color:#475569;">
                This is an automatic confirmation that I have received your message submitted through <strong>mjcamunggol.com</strong>. I review every inquiry personally and typically respond within <strong>24 to 48 hours</strong>.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f5faf9;border:1px solid #d4e8e5;border-radius:12px;padding:18px 20px;">
                <tr>
                  <td colspan="2" style="padding-bottom:10px;border-bottom:1px solid #d9ebe8;font-family:'Courier New',Consolas,monospace;font-size:11px;font-weight:700;letter-spacing:0.09em;color:#137a6f;text-transform:uppercase;">
                    Inquiry Summary
                  </td>
                </tr>
                <tr>
                  <td style="padding:10px 12px 4px 0;font-size:13px;color:#64748b;width:130px;vertical-align:top;"><strong>Reference ID</strong></td>
                  <td style="padding:10px 0 4px 0;font-family:'Courier New',Consolas,monospace;font-size:13px;color:#0e1420;font-weight:700;">${safeRef}</td>
                </tr>
                <tr>
                  <td style="padding:4px 12px 4px 0;font-size:13px;color:#64748b;vertical-align:top;"><strong>Subject</strong></td>
                  <td style="padding:4px 0;font-size:14px;color:#0e1420;font-weight:600;">${safeSubject}</td>
                </tr>
                <tr>
                  <td style="padding:4px 12px 4px 0;font-size:13px;color:#64748b;vertical-align:top;"><strong>Submitted On</strong></td>
                  <td style="padding:4px 0;font-size:13px;color:#475569;">${safeTime}</td>
                </tr>
                <tr>
                  <td style="padding:4px 12px 0 0;font-size:13px;color:#64748b;vertical-align:top;"><strong>Direct Contact</strong></td>
                  <td style="padding:4px 0 0 0;font-size:13px;"><a href="mailto:${safeSenderEmail}" style="color:#137a6f;text-decoration:none;font-weight:600;">${safeSenderEmail}</a></td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:4px 28px 26px 28px;">
              <p style="margin:0 0 16px 0;font-size:14px;line-height:1.65;color:#475569;">
                If you would like to share additional details or attachments in the meantime, simply reply directly to this email.
              </p>
              <p style="margin:0;font-size:14px;line-height:1.6;color:#0e1420;">
                Warm regards,<br />
                <strong>${safeSenderName}</strong><br />
                <span style="font-size:13px;color:#64748b;">Computer Engineering Undergraduate | AI, Full-Stack &amp; Embedded Systems</span>
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 28px;font-size:12px;line-height:1.6;color:#64748b;">
              <a href="https://mjcamunggol.com" style="color:#137a6f;text-decoration:none;font-weight:600;">Portfolio</a>
              &nbsp;&middot;&nbsp;
              <a href="https://mjcamunggol.com/resume.html" style="color:#137a6f;text-decoration:none;font-weight:600;">Resume</a>
              &nbsp;&middot;&nbsp;
              <a href="https://github.com/mjcamunggol" style="color:#137a6f;text-decoration:none;font-weight:600;">GitHub</a>
              <br />
              Imus City, Cavite, Philippines
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function getGmailAccessToken(env) {
  const now = Date.now();
  if (cachedOAuthToken.accessToken && cachedOAuthToken.expiresAt - 60000 > now) {
    return cachedOAuthToken.accessToken;
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GMAIL_CLIENT_ID,
      client_secret: env.GMAIL_CLIENT_SECRET,
      refresh_token: env.GMAIL_REFRESH_TOKEN,
      grant_type: 'refresh_token'
    })
  });

  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenData.access_token) {
    console.error(JSON.stringify({
      event: 'gmail_oauth_token_error',
      status: tokenRes.status,
      error: tokenData.error || 'unknown_oauth_error',
      description: tokenData.error_description || ''
    }));
    throw new Error('GMAIL_AUTH_FAILED');
  }

  cachedOAuthToken = {
    accessToken: tokenData.access_token,
    expiresAt: now + Number(tokenData.expires_in || 3500) * 1000
  };
  return cachedOAuthToken.accessToken;
}

async function sendViaGmailApi(accessToken, rawBase64Url) {
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ raw: rawBase64Url })
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    console.error(JSON.stringify({
      event: 'gmail_send_failed',
      status: res.status,
      detail: errBody.slice(0, 500)
    }));
    throw new Error(`GMAIL_SEND_HTTP_${res.status}`);
  }
  return res.json();
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const now = Date.now();
  pruneMap(ipBuckets, now);
  pruneMap(recentSubmissionHashes, now);

  if (!isAllowedOrigin(request)) {
    return jsonResponse({ ok: false, error: 'Forbidden origin.' }, 403);
  }

  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, error: 'Submission is too large.' }, 413);
  }

  let payload;
  try {
    const rawText = await request.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return jsonResponse({ ok: false, error: 'Submission is too large.' }, 413);
    }
    payload = JSON.parse(rawText);
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON request payload.' }, 400);
  }

  // 1. Honeypot trap
  if (payload.company_website && String(payload.company_website).trim() !== '') {
    console.warn(JSON.stringify({ event: 'contact_honeypot_blocked' }));
    return jsonResponse({ ok: false, error: 'Automated submission blocked.' }, 400);
  }

  // 2. Minimum human fill-time check
  const startedAt = Number(payload.formStartedAt || 0);
  if (!startedAt || now - startedAt < MIN_FILL_MS) {
    return jsonResponse({
      ok: false,
      error: 'Please take a moment to complete the form before sending.'
    }, 400);
  }

  // 3. Per-IP sliding-window rate limit
  const clientIp = request.headers.get('CF-Connecting-IP') || 'local';
  const bucket = ipBuckets.get(clientIp);
  if (bucket && bucket.resetAt > now && bucket.count >= RATE_MAX_REQUESTS) {
    return jsonResponse({
      ok: false,
      error: 'Too many messages sent recently. Please wait a few minutes or email mjcamunggol@gmail.com directly.'
    }, 429);
  }

  // 4. Optional Cloudflare Turnstile verification
  if (env.TURNSTILE_SECRET_KEY) {
    const tsToken = String(payload.turnstileToken || '').trim();
    if (!tsToken) {
      return jsonResponse({ ok: false, error: 'Please complete the security check.' }, 400);
    }
    const tsRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        secret: env.TURNSTILE_SECRET_KEY,
        response: tsToken,
        remoteip: clientIp
      })
    });
    const tsJson = await tsRes.json().catch(() => ({ success: false }));
    if (!tsJson.success) {
      return jsonResponse({ ok: false, error: 'Security verification failed. Please refresh and try again.' }, 400);
    }
  }

  // 5. Strict validation & header-control sanitization
  const name = stripHeaderControls(payload.name);
  const email = stripHeaderControls(payload.email).toLowerCase();
  const subject = stripHeaderControls(payload.subject);
  const message = String(payload.message || '').replace(/\0/g, '').trim();

  const fieldErrors = {};
  if (name.length < 2 || name.length > 100) {
    fieldErrors.name = 'Please enter your name (2–100 characters).';
  }
  if (!isValidEmail(email)) {
    fieldErrors.email = 'Please enter a valid email address.';
  }
  if (subject.length < 2 || subject.length > 150) {
    fieldErrors.subject = 'Please enter a subject (2–150 characters).';
  }
  if (message.length < 10 || message.length > 4000) {
    fieldErrors.message = 'Please enter a message between 10 and 4,000 characters.';
  }

  if (Object.keys(fieldErrors).length > 0) {
    return jsonResponse({
      ok: false,
      error: 'Please check the highlighted fields and try again.',
      fieldErrors
    }, 400);
  }

  // 6. Duplicate submission fingerprint check
  const submissionHash = await sha256Hex(`${clientIp}|${email}|${subject.toLowerCase()}|${message}`);
  const prevTimestamp = recentSubmissionHashes.get(submissionHash);
  if (prevTimestamp && prevTimestamp > now) {
    return jsonResponse({
      ok: false,
      error: 'This exact message was just sent. Thank you—I have already received it!'
    }, 409);
  }

  // 7. Verify server Gmail OAuth configuration
  if (!env.GMAIL_CLIENT_ID || !env.GMAIL_CLIENT_SECRET || !env.GMAIL_REFRESH_TOKEN) {
    console.error(JSON.stringify({ event: 'contact_missing_gmail_secrets' }));
    return jsonResponse({
      ok: false,
      code: 'EMAIL_NOT_CONFIGURED',
      error: 'Email service is awaiting Gmail OAuth configuration. Please reach out directly at mjcamunggol@gmail.com.'
    }, 503);
  }

  const senderEmail = stripHeaderControls(env.GMAIL_SENDER_EMAIL || 'mjcamunggol@gmail.com');
  const senderName = stripHeaderControls(env.GMAIL_SENDER_NAME || 'Marisa Camunggol');
  const recipientEmail = stripHeaderControls(env.GMAIL_RECIPIENT_EMAIL || senderEmail);
  const referenceId = generateReferenceId();
  const submittedAt = formatManilaTimestamp(new Date(now));

  try {
    const accessToken = await getGmailAccessToken(env);

    // Build Email #1: Owner Notification (Reply-To = Visitor)
    const ownerText = [
      `New Portfolio Inquiry [${referenceId}]`,
      `----------------------------------------`,
      `Visitor Name: ${name}`,
      `Reply-To Email: ${email}`,
      `Subject: ${subject}`,
      `Received: ${submittedAt}`,
      ``,
      `Message:`,
      message
    ].join('\r\n');

    const ownerHtml = buildOwnerEmailHtml({
      referenceId,
      name,
      email,
      subject,
      message,
      submittedAt
    });

    const ownerRaw = buildRawMimeBase64Url({
      fromName: `${senderName} — Portfolio`,
      fromEmail: senderEmail,
      toName: senderName,
      toEmail: recipientEmail,
      replyToName: name,
      replyToEmail: email,
      subject: `[Portfolio Inquiry] ${subject} — ${name} [${referenceId}]`,
      textBody: ownerText,
      htmlBody: ownerHtml
    });

    await sendViaGmailApi(accessToken, ownerRaw);

    // Build Email #2: Visitor Confirmation (Auto-Submitted loop guard)
    const visitorText = [
      `Hi ${name},`,
      ``,
      `Thank you for getting in touch through mjcamunggol.com!`,
      `This is a confirmation that I have received your inquiry and typically respond within 24 to 48 hours.`,
      ``,
      `Reference ID: ${referenceId}`,
      `Subject: ${subject}`,
      `Submitted On: ${submittedAt}`,
      ``,
      `Warm regards,`,
      `${senderName}`,
      `Computer Engineering Undergraduate | AI, Full-Stack & Embedded Systems`,
      `https://mjcamunggol.com`
    ].join('\r\n');

    const visitorHtml = buildVisitorConfirmationHtml({
      referenceId,
      name,
      subject,
      submittedAt,
      senderName,
      senderEmail
    });

    const visitorRaw = buildRawMimeBase64Url({
      fromName: senderName,
      fromEmail: senderEmail,
      toName: name,
      toEmail: email,
      replyToName: senderName,
      replyToEmail: senderEmail,
      subject: `Thank you for reaching out — ${senderName} [${referenceId}]`,
      textBody: visitorText,
      htmlBody: visitorHtml,
      extraHeaders: {
        'Auto-Submitted': 'auto-replied',
        'X-Auto-Response-Suppress': 'All'
      }
    });

    // Visitor confirmation failure should not roll back a delivered owner notification
    let confirmationSent = true;
    try {
      await sendViaGmailApi(accessToken, visitorRaw);
    } catch (confErr) {
      confirmationSent = false;
      console.warn(JSON.stringify({
        event: 'visitor_confirmation_failed',
        referenceId,
        message: confErr.message
      }));
    }

    // Record rate-limit & deduplication state after successful send
    ipBuckets.set(clientIp, {
      count: (bucket && bucket.resetAt > now ? bucket.count : 0) + 1,
      resetAt: bucket && bucket.resetAt > now ? bucket.resetAt : now + RATE_WINDOW_MS
    });
    recentSubmissionHashes.set(submissionHash, now + DEDUPE_WINDOW_MS);

    console.log(JSON.stringify({
      event: 'contact_submission_delivered',
      referenceId,
      confirmationSent
    }));

    return jsonResponse({
      ok: true,
      referenceId,
      confirmationSent,
      message: confirmationSent
        ? `Message sent! A confirmation copy (${referenceId}) has been sent to your email.`
        : `Message sent! Reference ID: ${referenceId}. I'll be in touch soon.`
    });
  } catch (err) {
    console.error(JSON.stringify({
      event: 'contact_delivery_error',
      referenceId,
      error: err.message
    }));
    return jsonResponse({
      ok: false,
      error: 'Unable to send your message right now. Please email me directly at mjcamunggol@gmail.com.'
    }, 502);
  }
}

export async function onRequest(context) {
  if (context.request.method === 'POST') {
    return onRequestPost(context);
  }
  return jsonResponse({ ok: false, error: 'Method not allowed.' }, 405);
}
