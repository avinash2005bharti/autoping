import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import { getAllowedOrigins } from './config/env.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { logger } from './utils/logger.js';
import authRoutes from './routes/auth.routes.js';
import monitorRoutes from './routes/monitor.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';

export function createApp({ worker = null } = {}) {
  const app = express();
  const allowedOrigins = getAllowedOrigins();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        // Allow server-to-server requests or same-origin tools without Origin header
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, '');
        if (allowedOrigins.includes(normalized)) {
          return callback(null, true);
        }
        return callback(new Error(`CORS blocked for origin: ${origin}`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '50kb' }));
  app.use(cookieParser());

  const healthHandler = (req, res) => {
    const dbStateMap = {
      0: 'disconnected',
      1: 'connected',
      2: 'connecting',
      3: 'disconnecting',
    };
    const dbState = dbStateMap[mongoose.connection.readyState] || 'unknown';
    const isHealthy = dbState === 'connected';
    const workerInfo = worker
      ? {
          mode: 'embedded',
          running: worker.running,
          workerId: worker.workerId,
          inFlight: worker.inFlight.size,
        }
      : {
          mode: 'external',
        };

    if (isHealthy) {
      logger.info('Health status ok', {
        method: req.method,
        path: req.originalUrl,
        database: dbState,
        worker: workerInfo.mode,
      });
    } else {
      logger.warn('Health status degraded', {
        method: req.method,
        path: req.originalUrl,
        database: dbState,
        worker: workerInfo.mode,
      });
    }

    res.status(isHealthy ? 200 : 503).json({
      success: isHealthy,
      message: isHealthy ? 'AutoPing API is healthy' : 'AutoPing API is degraded (database unavailable)',
      data: {
        status: isHealthy ? 'ok' : 'degraded',
        database: dbState,
        worker: workerInfo,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      },
    });
  };

  app.get('/health', healthHandler);

  app.use('/api', apiRateLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api/monitors', monitorRoutes);
  app.use('/api/dashboard', dashboardRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
