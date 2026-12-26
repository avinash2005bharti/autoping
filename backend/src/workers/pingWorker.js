import mongoose from 'mongoose';
import { Monitor } from '../models/Monitor.js';
import { PingLog } from '../models/PingLog.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { executePing } from '../services/ping.service.js';
import {
  getNextValidRunTime,
  getRetryRunTime,
  isWithinWindow,
} from '../services/scheduler.service.js';

/**
 * Atomically claims the earliest due, unlocked (or lock-expired) enabled monitor.
 * Safe across multiple concurrent worker instances.
 */
export async function claimDueJob(workerId, now = new Date(), lockDurationMs = env.workerLockDurationMs) {
  const lockExpiresAt = new Date(now.getTime() + lockDurationMs);

  return Monitor.findOneAndUpdate(
    {
      enabled: true,
      nextJobAt: { $ne: null, $lte: now },
      $or: [
        { lockExpiresAt: null },
        { lockExpiresAt: { $lte: now } },
      ],
    },
    {
      $set: {
        lockOwner: workerId,
        lockExpiresAt,
      },
    },
    {
      sort: { nextJobAt: 1 },
      new: true,
    }
  );
}

/**
 * Releases a lock if still owned by `workerId` without overwriting user edits.
 */
async function releaseLockSafely(monitorId, workerId) {
  try {
    await Monitor.updateOne(
      { _id: monitorId, lockOwner: workerId },
      { $set: { lockOwner: null, lockExpiresAt: null } }
    );
  } catch (err) {
    logger.error('Failed to release monitor lock', {
      monitorId: monitorId.toString(),
      workerId,
      error: err.message,
    });
  }
}

/**
 * Processes a single claimed monitor job:
 * 1. Verifies it is still enabled and within its configured timezone window.
 * 2. Executes the HTTP health check (SSRF-protected).
 * 3. Persists the PingLog record.
 * 4. Computes the next scheduled time (or bounded in-window retry).
 * 5. Updates the Monitor atomically if its config version has not changed, and releases the lock.
 */
export async function processClaimedJob(job, options = {}) {
  const {
    workerId = env.workerId,
    nowFn = () => new Date(),
    pingFn = executePing,
    pingOptions = {},
  } = options;

  const now = nowFn();

  try {
    if (!job.enabled) {
      await releaseLockSafely(job._id, workerId);
      return { action: 'skipped_disabled', monitorId: job._id.toString() };
    }

    // Re-evaluate time window strictly before pinging (handles missed windows after downtime)
    if (!isWithinWindow(job.schedule, now)) {
      const nextValid = getNextValidRunTime(job.schedule, job.intervalMinutes, now, {
        includeNow: false,
      });

      await Monitor.updateOne(
        { _id: job._id, lockOwner: workerId, version: job.version },
        {
          $set: {
            nextPingAt: nextValid,
            nextJobAt: nextValid,
            retryCount: 0,
            lockOwner: null,
            lockExpiresAt: null,
          },
        }
      );

      // Ensure lock is released even if version changed concurrently
      await releaseLockSafely(job._id, workerId);

      logger.debug('Monitor outside configured time window; rescheduled', {
        monitorId: job._id.toString(),
        nextPingAt: nextValid?.toISOString() || null,
      });

      return { action: 'rescheduled_outside_window', monitorId: job._id.toString(), nextPingAt: nextValid };
    }

    // Execute the actual HTTP ping
    const attemptNumber = (job.retryCount || 0) + 1;
    const result = await pingFn(job.targetUrl, {
      method: job.method,
      timeoutMs: env.pingTimeoutMs,
      maxResponseBytes: env.pingMaxResponseBytes,
      ...pingOptions,
    });

    // Record actual result in PingLog collection
    await PingLog.create({
      monitorId: job._id,
      userId: job.userId,
      status: result.status,
      statusCode: result.statusCode,
      responseTime: result.responseTime,
      checkedAt: result.checkedAt,
      errorMessage: result.errorMessage,
      attempt: attemptNumber,
    });

    const afterNow = nowFn();
    const isSuccess = result.status === 'success';
    const nextRegularRun = getNextValidRunTime(job.schedule, job.intervalMinutes, afterNow, {
      includeNow: false,
    });

    let nextJobAt = nextRegularRun;
    let nextRetryCount = 0;

    if (!isSuccess) {
      const maxRetries = job.maxRetries ?? env.maxMonitorRetries;
      const retryAt = getRetryRunTime(
        job.schedule,
        job.intervalMinutes,
        job.retryCount || 0,
        maxRetries,
        afterNow,
        nextRegularRun
      );

      if (retryAt) {
        nextJobAt = retryAt;
        nextRetryCount = (job.retryCount || 0) + 1;
      }
    }

    const updateSet = {
      lastPingAt: result.checkedAt,
      lastResponseTime: result.responseTime,
      lastStatusCode: result.statusCode,
      lastErrorMessage: result.errorMessage,
      status: isSuccess ? 'up' : 'down',
      consecutiveFailures: isSuccess ? 0 : (job.consecutiveFailures || 0) + 1,
      retryCount: nextRetryCount,
      nextPingAt: nextJobAt,
      nextJobAt,
      lockOwner: null,
      lockExpiresAt: null,
    };

    if (isSuccess) {
      updateSet.lastSuccessAt = result.checkedAt;
    }

    const updateResult = await Monitor.updateOne(
      { _id: job._id, lockOwner: workerId, version: job.version },
      { $set: updateSet }
    );

    if (updateResult.matchedCount === 0) {
      // User edited/disabled the monitor while this ping was in flight; preserve user's new schedule.
      await releaseLockSafely(job._id, workerId);
    }

    logger.info('Monitor ping executed', {
      monitorId: job._id.toString(),
      workerId,
      status: result.status,
      statusCode: result.statusCode,
      responseTime: result.responseTime,
      attempt: attemptNumber,
      nextJobAt: nextJobAt?.toISOString() || null,
    });

    return {
      action: isSuccess ? 'ping_success' : 'ping_failure',
      monitorId: job._id.toString(),
      result,
      nextJobAt,
      retryScheduled: nextRetryCount > 0,
    };
  } catch (err) {
    logger.error('Error processing claimed job', {
      monitorId: job._id.toString(),
      workerId,
      error: err.message,
    });
    await releaseLockSafely(job._id, workerId);
    return { action: 'error', monitorId: job._id.toString(), error: err.message };
  }
}

/**
 * Modular polling worker with controlled concurrency, atomic claiming,
 * DB disconnect resilience, and graceful shutdown.
 */
export class PingWorker {
  constructor(options = {}) {
    this.workerId = options.workerId || env.workerId;
    this.pollIntervalMs = options.pollIntervalMs || env.workerPollIntervalMs;
    this.lockDurationMs = Math.max(
      options.lockDurationMs || env.workerLockDurationMs,
      env.pingTimeoutMs + 15000
    );
    this.maxConcurrency = options.maxConcurrency || env.maxWorkerConcurrency;
    this.pingFn = options.pingFn || executePing;
    this.pingOptions = options.pingOptions || {};
    this.nowFn = options.nowFn || (() => new Date());

    this.running = false;
    this.pollTimer = null;
    this.inFlight = new Set();
    this.isPolling = false;
  }

  start() {
    if (this.running) return;
    this.running = true;

    logger.info('AutoPing worker started', {
      workerId: this.workerId,
      pollIntervalMs: this.pollIntervalMs,
      lockDurationMs: this.lockDurationMs,
      maxConcurrency: this.maxConcurrency,
    });

    this.scheduleNextTick(0);
  }

  scheduleNextTick(delayMs) {
    if (!this.running) return;
    this.pollTimer = setTimeout(() => {
      this.tick().finally(() => {
        if (this.running) {
          this.scheduleNextTick(this.pollIntervalMs);
        }
      });
    }, delayMs);
  }

  async tick() {
    if (this.isPolling || !this.running) return;
    if (mongoose.connection.readyState !== 1) {
      logger.warn('Worker waiting for MongoDB connection', {
        workerId: this.workerId,
        readyState: mongoose.connection.readyState,
      });
      return;
    }

    this.isPolling = true;
    try {
      while (this.running && this.inFlight.size < this.maxConcurrency) {
        const job = await claimDueJob(this.workerId, this.nowFn(), this.lockDurationMs);
        if (!job) break;

        const promise = processClaimedJob(job, {
          workerId: this.workerId,
          nowFn: this.nowFn,
          pingFn: this.pingFn,
          pingOptions: this.pingOptions,
        }).finally(() => {
          this.inFlight.delete(promise);
        });

        this.inFlight.add(promise);
      }
    } catch (err) {
      logger.error('Worker poll cycle error', {
        workerId: this.workerId,
        error: err.message,
      });
    } finally {
      this.isPolling = false;
    }
  }

  async stop(gracefulTimeoutMs = 15000) {
    if (!this.running) return;
    this.running = false;

    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }

    if (this.inFlight.size > 0) {
      logger.info('Waiting for in-flight pings to finish before shutdown', {
        workerId: this.workerId,
        inFlightCount: this.inFlight.size,
      });

      const drainPromise = Promise.allSettled([...this.inFlight]);
      const timeoutPromise = new Promise((resolve) => setTimeout(resolve, gracefulTimeoutMs));
      await Promise.race([drainPromise, timeoutPromise]);
    }

    logger.info('AutoPing worker stopped', { workerId: this.workerId });
  }
}
