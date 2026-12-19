import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { parseDurationToMs } from './duration.js';

export const REFRESH_COOKIE_NAME = 'autoping_refresh_token';

export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export function generateRandomToken(byteLength = 32) {
  return crypto.randomBytes(byteLength).toString('hex');
}

export function generateFamilyId() {
  return crypto.randomUUID();
}

export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      type: 'access',
    },
    env.jwtAccessSecret,
    {
      expiresIn: env.accessTokenExpiry,
      issuer: 'autoping',
      audience: 'autoping-api',
    }
  );
}

export function signRefreshToken(userId, familyId) {
  const jti = crypto.randomUUID();
  const token = jwt.sign(
    {
      sub: userId.toString(),
      familyId,
      jti,
      type: 'refresh',
    },
    env.jwtRefreshSecret,
    {
      expiresIn: env.refreshTokenExpiry,
      issuer: 'autoping',
      audience: 'autoping-auth',
    }
  );

  const expiresAt = new Date(Date.now() + parseDurationToMs(env.refreshTokenExpiry));
  return { token, expiresAt, tokenHash: hashToken(token) };
}

export function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.jwtAccessSecret, {
    issuer: 'autoping',
    audience: 'autoping-api',
  });
  if (payload.type !== 'access') {
    throw new Error('Invalid token type');
  }
  return payload;
}

export function verifyRefreshToken(token) {
  const payload = jwt.verify(token, env.jwtRefreshSecret, {
    issuer: 'autoping',
    audience: 'autoping-auth',
  });
  if (payload.type !== 'refresh') {
    throw new Error('Invalid token type');
  }
  return payload;
}

export function getRefreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/api/auth',
    maxAge: parseDurationToMs(env.refreshTokenExpiry),
  };
}

export function clearRefreshCookieOptions() {
  return {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSameSite,
    path: '/api/auth',
  };
}
