import { assertRequiredSecrets, env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';

async function startServer() {
  assertRequiredSecrets();
  await connectDB(env.mongodbUri);

  const app = createApp();
  const server = app.listen(env.port, () => {
    logger.info('AutoPing API server listening', {
      port: env.port,
      env: env.nodeEnv,
      allowedOrigins: env.frontendUrl,
    });
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signal}. Shutting down API server gracefully...`);

    server.close(async () => {
      try {
        await disconnectDB();
        logger.info('API server shut down cleanly');
        process.exit(0);
      } catch (err) {
        logger.error('Error during shutdown', { error: err.message });
        process.exit(1);
      }
    });

    setTimeout(() => {
      logger.error('Forced API server exit after timeout');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  logger.error('Failed to start API server', { error: err.message });
  process.exit(1);
});
