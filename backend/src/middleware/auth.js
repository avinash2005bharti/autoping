import { User } from '../models/User.js';
import { AppError } from '../utils/errors.js';
import { verifyAccessToken } from '../utils/token.js';

export async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(401, 'Authentication required');
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new AppError(401, 'Authentication required');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new AppError(401, 'Invalid or expired access token');
    }

    const user = await User.findById(payload.sub).select('_id name email role plan createdAt updatedAt');
    if (!user) {
      throw new AppError(401, 'User account no longer exists');
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAdmin(req, _res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return next(new AppError(403, 'Admin privileges required'));
  }
  return next();
}
