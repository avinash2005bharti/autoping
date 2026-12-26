import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend/.env first, then fall back to root .env if present
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

function parseIntEnv(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseBoolEnv(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return String(value).toLowerCase() === 'true';
}

function parsePorts(value, fallback = [80, 443]) {
  if (!value) return fallback;
  const ports = String(value)
    .split(',')
    .map((p) => Number.parseInt(p.trim(), 10))
    .filter((p) => Number.isInteger(p) && p >= 1 && p <= 65535);
  return ports.length > 0 ? ports : fallback;
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  port: parseIntEnv(process.env.PORT, 5000),
  mongodbUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/autoping',
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET || '',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || '',
  accessTokenExpiry: process.env.ACCESS_TOKEN_EXPIRY || '15m',
  refreshTokenExpiry: process.env.REFRESH_TOKEN_EXPIRY || '7d',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  appBaseUrl: process.env.APP_BASE_URL || process.env.FRONTEND_URL || 'http://localhost:5173',
  cookieSecure: parseBoolEnv(process.env.COOKIE_SECURE, process.env.NODE_ENV === 'production'),
  cookieSameSite: process.env.COOKIE_SAME_SITE || 'lax',
  workerId: process.env.WORKER_ID || `worker-${process.pid}`,
  pingTimeoutMs: parseIntEnv(process.env.PING_TIMEOUT_MS, 10000),
  pingMaxResponseBytes: parseIntEnv(process.env.PING_MAX_RESPONSE_BYTES, 65536),
  workerPollIntervalMs: parseIntEnv(process.env.WORKER_POLL_INTERVAL_MS, 2000),
  workerLockDurationMs: parseIntEnv(process.env.WORKER_LOCK_DURATION_MS, 30000),
  maxWorkerConcurrency: parseIntEnv(process.env.MAX_WORKER_CONCURRENCY, 10),
  runEmbeddedWorker: parseBoolEnv(process.env.RUN_EMBEDDED_WORKER, true),
  maxMonitorRetries: Math.max(0, Math.min(5, Number.parseInt(process.env.MAX_MONITOR_RETRIES ?? '2', 10) || 2)),
  minPingIntervalMinutes: parseIntEnv(process.env.MIN_PING_INTERVAL_MINUTES, 1),
  allowedPingPorts: parsePorts(process.env.ALLOWED_PING_PORTS, [80, 443]),
  passwordResetExpiryMinutes: parseIntEnv(process.env.PASSWORD_RESET_EXPIRY_MINUTES, 30),
  emailEnabled: parseBoolEnv(process.env.EMAIL_ENABLED, true),
  brevoApiKey: process.env.BREVO_API_KEY || '',
  brevoSenderEmail: process.env.BREVO_SENDER_EMAIL || '',
  brevoSenderName: process.env.BREVO_SENDER_NAME || 'AutoPing',
  brevoSmtpHost: process.env.BREVO_SMTP_HOST || 'smtp-relay.brevo.com',
  brevoSmtpPort: parseIntEnv(process.env.BREVO_SMTP_PORT, 587),
  brevoSmtpUser: process.env.BREVO_SMTP_USER || process.env.BREVO_SENDER_EMAIL || '',
  brevoSmtpKey: process.env.SMTP_KEY || process.env.BREVO_SMTP_KEY || '',
};

export function assertRequiredSecrets() {
  const missing = [];
  if (!env.jwtAccessSecret || env.jwtAccessSecret.length < 16) {
    missing.push('JWT_ACCESS_SECRET (min 16 characters)');
  }
  if (!env.jwtRefreshSecret || env.jwtRefreshSecret.length < 16) {
    missing.push('JWT_REFRESH_SECRET (min 16 characters)');
  }
  if (missing.length > 0) {
    throw new Error(`Missing or weak required environment variables: ${missing.join(', ')}`);
  }
}

export function getAllowedOrigins() {
  return env.frontendUrl
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}
