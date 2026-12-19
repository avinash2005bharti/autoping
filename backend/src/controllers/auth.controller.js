import { User } from '../models/User.js';
import { Monitor } from '../models/Monitor.js';
import { PingLog } from '../models/PingLog.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { AppError } from '../utils/errors.js';
import { sendSuccess, asyncHandler } from '../utils/response.js';
import { logger } from '../utils/logger.js';
import {
  REFRESH_COOKIE_NAME,
  clearRefreshCookieOptions,
  generateFamilyId,
  getRefreshCookieOptions,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../utils/token.js';

function formatUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role || 'user',
    plan: user.plan || 'free',
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

async function issueSession(res, req, user, existingFamilyId = null) {
  const familyId = existingFamilyId || generateFamilyId();
  const accessToken = signAccessToken(user);
  const { token: refreshToken, expiresAt, tokenHash } = signRefreshToken(user._id, familyId);

  await RefreshToken.create({
    userId: user._id,
    tokenHash,
    familyId,
    userAgent: (req.headers['user-agent'] || '').slice(0, 300) || null,
    ipAddress: (req.ip || req.socket?.remoteAddress || '').slice(0, 100) || null,
    expiresAt,
  });

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions());

  return {
    accessToken,
    user: formatUser(user),
  };
}

export const register = asyncHandler(async (req, res) => {
  const { name, email } = req.validatedBody;

  const existing = await User.findOne({ email }).lean();
  if (existing) {
    throw new AppError(409, 'An account with this email already exists. Please sign in instead.');
  }

  const user = await User.create({ name, email });
  const session = await issueSession(res, req, user);

  logger.info('User registered (email-only)', { userId: user._id.toString() });
  return sendSuccess(res, 201, 'Account created successfully', session);
});

export const login = asyncHandler(async (req, res) => {
  const { email } = req.validatedBody;

  const user = await User.findOne({ email });
  if (!user) {
    throw new AppError(404, 'No account found with this email. Please create an account first.');
  }

  const session = await issueSession(res, req, user);
  logger.info('User signed in (email-only)', { userId: user._id.toString() });

  return sendSuccess(res, 200, 'Signed in successfully', session);
});

export const refresh = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
  if (!rawToken) {
    throw new AppError(401, 'Refresh token missing');
  }

  let payload;
  try {
    payload = verifyRefreshToken(rawToken);
  } catch {
    res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
    throw new AppError(401, 'Invalid or expired refresh token');
  }

  const tokenHash = hashToken(rawToken);
  const stored = await RefreshToken.findOne({ tokenHash });

  if (!stored) {
    res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
    throw new AppError(401, 'Session not found. Please sign in again.');
  }

  if (stored.revokedAt) {
    await RefreshToken.updateMany(
      { userId: stored.userId, familyId: stored.familyId, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
    res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
    logger.warn('Refresh token reuse detected; revoked session family', {
      userId: stored.userId.toString(),
      familyId: stored.familyId,
    });
    throw new AppError(401, 'Session invalidated for security. Please sign in again.');
  }

  if (stored.expiresAt.getTime() <= Date.now()) {
    res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
    throw new AppError(401, 'Session expired. Please sign in again.');
  }

  const user = await User.findById(payload.sub);
  if (!user) {
    res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
    throw new AppError(401, 'User account no longer exists');
  }

  const revoked = await RefreshToken.findOneAndUpdate(
    { _id: stored._id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    { new: true }
  );

  if (!revoked) {
    res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
    throw new AppError(401, 'Refresh token already rotated. Please sign in again.');
  }

  const session = await issueSession(res, req, user, stored.familyId);
  return sendSuccess(res, 200, 'Token refreshed', session);
});

export const logout = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
  if (rawToken) {
    const tokenHash = hashToken(rawToken);
    await RefreshToken.findOneAndUpdate(
      { tokenHash, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
  }

  res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
  return sendSuccess(res, 200, 'Logged out successfully');
});

export const getMe = asyncHandler(async (req, res) => {
  return sendSuccess(res, 200, 'Authenticated user retrieved', {
    user: formatUser(req.user),
  });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const { name } = req.validatedBody;

  const user = await User.findByIdAndUpdate(
    req.user._id,
    { $set: { name } },
    { new: true, runValidators: true }
  );

  return sendSuccess(res, 200, 'Profile updated successfully', {
    user: formatUser(user),
  });
});

export const getSessions = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
  const currentHash = rawToken ? hashToken(rawToken) : null;

  const sessions = await RefreshToken.find({
    userId: req.user._id,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .sort({ createdAt: -1 })
    .select('_id tokenHash userAgent ipAddress createdAt expiresAt')
    .lean();

  const formatted = sessions.map((s) => ({
    id: s._id,
    userAgent: s.userAgent || 'Unknown browser',
    ipAddress: s.ipAddress || 'Unknown IP',
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
    isCurrent: currentHash ? s.tokenHash === currentHash : false,
  }));

  return sendSuccess(res, 200, 'Active sessions retrieved', { sessions: formatted });
});

export const revokeSession = asyncHandler(async (req, res) => {
  const { sessionId } = req.params;
  const session = await RefreshToken.findOneAndUpdate(
    { _id: sessionId, userId: req.user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    { new: true }
  );

  if (!session) {
    throw new AppError(404, 'Active session not found');
  }

  return sendSuccess(res, 200, 'Session revoked successfully');
});

export const revokeAllSessions = asyncHandler(async (req, res) => {
  await RefreshToken.updateMany(
    { userId: req.user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );

  res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
  return sendSuccess(res, 200, 'All sessions have been signed out');
});

export const deleteAccount = asyncHandler(async (req, res) => {
  const { confirmEmail } = req.validatedBody;

  if (confirmEmail !== req.user.email) {
    throw new AppError(400, 'Confirmation email does not match your account email.');
  }

  await Promise.all([
    PingLog.deleteMany({ userId: req.user._id }),
    Monitor.deleteMany({ userId: req.user._id }),
    RefreshToken.deleteMany({ userId: req.user._id }),
    User.deleteOne({ _id: req.user._id }),
  ]);

  res.clearCookie(REFRESH_COOKIE_NAME, clearRefreshCookieOptions());
  logger.info('User account deleted', { userId: req.user._id.toString() });

  return sendSuccess(res, 200, 'Account and all associated monitoring data deleted');
});
