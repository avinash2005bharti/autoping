import { env } from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { PingWorker } from './workers/pingWorker.js';
import { logger } from './utils/logger.js';

async function startWorkerProcess() {
  await connectDB(env.mongodbUri);

  const worker = new PingWorker({
    workerId: env.workerId,
    pollIntervalMs: env.workerPollIntervalMs,
    lockDurationMs: env.workerLockDurationMs,
    maxConcurrency: env.maxWorkerConcurrency,
  });

  worker.start();

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signal}. Shutting down AutoPing worker gracefully...`);

    try {
      await worker.stop(15000);
      await disconnectDB();
      process.exit(0);
    } catch (err) {
      logger.error('Error during worker shutdown', { error: err.message });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection in worker', {
      error: reason instanceof Error ? reason.message : String(reason),
    });
  });
}

startWorkerProcess().catch((err) => {
  logger.error('Failed to start AutoPing worker', { error: err.message });
  process.exit(1);
});
