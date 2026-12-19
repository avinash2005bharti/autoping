import mongoose from 'mongoose';
import { AppError } from '../utils/errors.js';
import { sendError } from '../utils/response.js';
import { logger } from '../utils/logger.js';

export function notFoundHandler(req, _res, next) {
  next(new AppError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return sendError(res, err.statusCode, err.message, err.details);
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message,
    }));
    return sendError(res, 400, 'Validation failed', details);
  }

  if (err instanceof mongoose.Error.CastError) {
    return sendError(res, 400, `Invalid identifier for field: ${err.path}`);
  }

  if (err && err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return sendError(res, 409, `A record with this ${field} already exists`);
  }

  if (err && err.type === 'entity.parse.failed') {
    return sendError(res, 400, 'Malformed JSON request body');
  }

  if (err && err.message && err.message.startsWith('CORS blocked')) {
    return sendError(res, 403, err.message);
  }

  logger.error('Unhandled API error', {
    method: req.method,
    path: req.originalUrl,
    error: err?.message || String(err),
  });

  const message =
    process.env.NODE_ENV === 'production'
      ? 'Internal server error'
      : err?.message || 'Internal server error';

  return sendError(res, 500, message);
}
