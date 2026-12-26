import { assertRequiredSecrets, env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { PingWorker } from './workers/pingWorker.js';
import { logger } from './utils/logger.js';

async function startServer() {
  assertRequiredSecrets();
  await connectDB(env.mongodbUri);

  let embeddedWorker = null;
  if (env.runEmbeddedWorker) {
    embeddedWorker = new PingWorker({
      workerId: `${env.workerId}-api-${process.pid}`,
      pollIntervalMs: env.workerPollIntervalMs,
      lockDurationMs: env.workerLockDurationMs,
      maxConcurrency: env.maxWorkerConcurrency,
    });
    embeddedWorker.start();
  } else {
    logger.info('Embedded worker disabled (RUN_EMBEDDED_WORKER=false); expecting external worker process');
  }

  const app = createApp({ worker: embeddedWorker });
  const server = app.listen(env.port, () => {
    logger.info('AutoPing API server listening', {
      port: env.port,
      env: env.nodeEnv,
      allowedOrigins: env.frontendUrl,
      embeddedWorker: Boolean(embeddedWorker),
    });
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signal}. Shutting down API server gracefully...`);

    server.close(async () => {
      try {
        if (embeddedWorker) {
          await embeddedWorker.stop(15000);
        }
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
    }, 20000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  logger.error('Failed to start API server', { error: err.message });
  process.exit(1);
});
