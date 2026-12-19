import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

const BREVO_EMAIL_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isBrevoApiConfigured() {
  return Boolean(env.emailEnabled && env.brevoApiKey.trim() && env.brevoSenderEmail.trim());
}

export function isBrevoSmtpConfigured() {
  return Boolean(
    env.emailEnabled &&
      env.brevoSmtpHost.trim() &&
      env.brevoSmtpUser.trim() &&
      env.brevoSmtpKey.trim() &&
      env.brevoSenderEmail.trim()
  );
}

export function isBrevoConfigured() {
  return isBrevoApiConfigured() || isBrevoSmtpConfigured();
}

export async function sendBrevoApiEmail({ to, toName, subject, htmlContent, textContent }, options = {}) {
  const apiKey = options.apiKey ?? env.brevoApiKey.trim();
  const senderEmail = options.senderEmail ?? env.brevoSenderEmail.trim();
  const senderName = options.senderName ?? (env.brevoSenderName.trim() || 'AutoPing');
  const fetchFn = options.fetchFn ?? fetch;

  if (!apiKey || !senderEmail) {
    throw new Error('Brevo API is not configured. Set BREVO_API_KEY and BREVO_SENDER_EMAIL in backend/.env');
  }

  const response = await fetchFn(BREVO_EMAIL_ENDPOINT, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: {
        name: senderName,
        email: senderEmail,
      },
      to: [
        {
          email: to,
          name: toName || to,
        },
      ],
      subject,
      htmlContent,
      textContent,
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    throw new Error(`Brevo API error (${response.status}): ${errorBody.slice(0, 300)}`);
  }

  return response.json().catch(() => ({}));
}

export async function sendBrevoSmtpEmail({ to, toName, subject, htmlContent, textContent }, options = {}) {
  const host = options.smtpHost ?? env.brevoSmtpHost.trim();
  const port = options.smtpPort ?? env.brevoSmtpPort;
  const user = options.smtpUser ?? env.brevoSmtpUser.trim();
  const pass = options.smtpKey ?? env.brevoSmtpKey.trim();
  const senderEmail = options.senderEmail ?? env.brevoSenderEmail.trim();
  const senderName = options.senderName ?? (env.brevoSenderName.trim() || 'AutoPing');

  if (!host || !user || !pass || !senderEmail) {
    throw new Error('Brevo SMTP is not configured.');
  }

  const transporter =
    options.transporter ??
    nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
    });

  const info = await transporter.sendMail({
    from: `"${senderName.replace(/"/g, '')}" <${senderEmail}>`,
    to: toName ? `"${toName.replace(/"/g, '')}" <${to}>` : to,
    subject,
    text: textContent,
    html: htmlContent,
  });

  return { messageId: info?.messageId || null };
}

export async function sendBrevoEmail(payload, options = {}) {
  const useApi =
    options.transport === 'api' || (!options.transport && (options.apiKey || isBrevoApiConfigured()));
  const useSmtp =
    options.transport === 'smtp' || (!useApi && (options.smtpKey || isBrevoSmtpConfigured()));

  if (useApi) {
    return { provider: 'brevo-api', ...(await sendBrevoApiEmail(payload, options)) };
  }
  if (useSmtp) {
    return { provider: 'brevo-smtp', ...(await sendBrevoSmtpEmail(payload, options)) };
  }

  throw new Error('Brevo email delivery is not configured.');
}

export async function sendOtpEmail({ to, name, code, expiresMinutes = 10 }, options = {}) {
  const safeName = escapeHtml(name || 'there');
  const safeCode = escapeHtml(code);
  const subject = `${code} is your AutoPing sign-in code`;

  const textContent = [
    `Hi ${name || 'there'},`,
    '',
    `Your AutoPing verification code is: ${code}`,
    '',
    `This code expires in ${expiresMinutes} minutes and can only be used once.`,
    'If you did not request this code, you can safely ignore this email.',
  ].join('\n');

  const htmlContent = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; color: #0f172a;">
      <h2 style="margin: 0 0 12px; color: #4f46e5;">AutoPing</h2>
      <p style="margin: 0 0 12px; font-size: 15px;">Hi ${safeName},</p>
      <p style="margin: 0 0 20px; font-size: 15px; color: #334155;">
        Use the one-time verification code below to sign in to your AutoPing account:
      </p>
      <div style="background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 12px; padding: 20px; text-align: center; margin: 0 0 20px;">
        <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #4f46e5; font-variant-numeric: tabular-nums;">
          ${safeCode}
        </span>
      </div>
      <p style="margin: 0 0 8px; font-size: 13px; color: #64748b;">
        This code expires in <strong>${escapeHtml(expiresMinutes)} minutes</strong> and can only be used once.
      </p>
      <p style="margin: 20px 0 0; font-size: 12px; color: #94a3b8;">
        If you did not request this sign-in code, you can safely ignore this email.
      </p>
    </div>
  `.trim();

  const result = await sendBrevoEmail(
    {
      to,
      toName: name,
      subject,
      htmlContent,
      textContent,
    },
    options
  );

  logger.info('OTP email sent via Brevo', {
    provider: result.provider,
    messageId: result?.messageId || null,
  });
  return result;
}
