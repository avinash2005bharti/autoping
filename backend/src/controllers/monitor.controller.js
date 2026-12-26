import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { Monitor } from '../models/Monitor.js';
import { PingLog } from '../models/PingLog.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { sendSuccess, asyncHandler } from '../utils/response.js';
import { computeInitialSchedule } from '../services/scheduler.service.js';
import { validateAndResolveTarget } from '../services/ssrf.service.js';
import { executePing } from '../services/ping.service.js';
import {
  calculatePingStats,
  getMonitorResponseTimeSeries,
  getRangeStartDate,
} from '../services/stats.service.js';

function assertValidObjectId(id, label = 'Monitor') {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(400, `Invalid ${label} ID`);
  }
}

async function assertTargetSafe(url) {
  const check = await validateAndResolveTarget(url);
  // Immediately reject SSRF violations. If DNS simply failed temporarily, let the worker record it.
  if (!check.valid && !check.isDnsError) {
    throw new AppError(400, check.reason);
  }
}

function buildStatusFilter(status) {
  if (status === 'all') return null;
  if (status === 'failed') return { $in: ['failure', 'timeout'] };
  return status;
}

export const listMonitors = asyncHandler(async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';

  const query = { userId: req.user._id };

  if (search) {
    const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    query.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { targetUrl: { $regex: escaped, $options: 'i' } },
    ];
  }

  if (statusFilter === 'enabled') {
    query.enabled = true;
  } else if (statusFilter === 'disabled') {
    query.enabled = false;
  } else if (['up', 'down', 'pending', 'paused'].includes(statusFilter)) {
    query.status = statusFilter;
  }

  const monitors = await Monitor.find(query).sort({ createdAt: -1 });

  return sendSuccess(res, 200, 'Monitors retrieved successfully', { monitors });
});

export const createMonitor = asyncHandler(async (req, res) => {
  const data = req.validatedBody;

  await assertTargetSafe(data.targetUrl);

  const now = new Date();
  const nextRun = computeInitialSchedule(data.schedule, data.intervalMinutes, data.enabled, now);

  const monitor = await Monitor.create({
    userId: req.user._id,
    name: data.name,
    targetUrl: data.targetUrl,
    method: data.method,
    intervalMinutes: data.intervalMinutes,
    schedule: data.schedule,
    enabled: data.enabled,
    status: data.enabled ? 'pending' : 'paused',
    nextPingAt: nextRun,
    nextJobAt: nextRun,
    maxRetries: data.maxRetries ?? env.maxMonitorRetries,
    version: 0,
  });

  return sendSuccess(res, 201, 'Monitor created successfully', { monitor });
});

export const getMonitor = asyncHandler(async (req, res) => {
  const { id } = req.params;
  assertValidObjectId(id, 'monitor');

  const monitor = await Monitor.findOne({ _id: id, userId: req.user._id });
  if (!monitor) {
    throw new AppError(404, 'Monitor not found');
  }

  return sendSuccess(res, 200, 'Monitor retrieved successfully', { monitor });
});

export const updateMonitor = asyncHandler(async (req, res) => {
  const { id } = req.params;
  assertValidObjectId(id, 'monitor');

  const existing = await Monitor.findOne({ _id: id, userId: req.user._id });
  if (!existing) {
    throw new AppError(404, 'Monitor not found');
  }

  const data = req.validatedBody;

  if (data.targetUrl !== undefined) {
    await assertTargetSafe(data.targetUrl);
  }

  const mergedSchedule = data.schedule
    ? {
        startTime: data.schedule.startTime,
        endTime: data.schedule.endTime,
        timezone: data.schedule.timezone,
        activeDays: data.schedule.activeDays,
      }
    : existing.schedule;

  const mergedInterval = data.intervalMinutes ?? existing.intervalMinutes;
  const mergedEnabled = data.enabled ?? existing.enabled;

  const now = new Date();
  const nextRun = computeInitialSchedule(mergedSchedule, mergedInterval, mergedEnabled, now);

  let nextStatus = existing.status;
  if (!mergedEnabled) {
    nextStatus = 'paused';
  } else if (!existing.enabled && mergedEnabled) {
    nextStatus = existing.lastPingAt ? (existing.consecutiveFailures > 0 ? 'down' : 'up') : 'pending';
  }

  const updated = await Monitor.findOneAndUpdate(
    { _id: id, userId: req.user._id },
    {
      $set: {
        name: data.name ?? existing.name,
        targetUrl: data.targetUrl ?? existing.targetUrl,
        method: data.method ?? existing.method,
        intervalMinutes: mergedInterval,
        schedule: mergedSchedule,
        enabled: mergedEnabled,
        status: nextStatus,
        maxRetries: data.maxRetries ?? existing.maxRetries,
        nextPingAt: nextRun,
        nextJobAt: nextRun,
        retryCount: 0,
        lockOwner: null,
        lockExpiresAt: null,
      },
      $inc: { version: 1 },
    },
    { new: true, runValidators: true }
  );

  return sendSuccess(res, 200, 'Monitor updated successfully', { monitor: updated });
});

export const pingMonitor = asyncHandler(async (req, res) => {
  const { id } = req.params;
  assertValidObjectId(id, 'monitor');

  const userId = req.user._id;
  const pingId = `manual-${randomUUID()}`;
  const now = new Date();
  const monitor = await Monitor.findOneAndUpdate(
    {
      _id: id,
      userId,
      $or: [{ lockOwner: null }, { lockExpiresAt: { $lte: now } }],
    },
    {
      $set: {
        lockOwner: pingId,
        lockExpiresAt: new Date(now.getTime() + env.pingTimeoutMs + 30000),
      },
    },
    { new: true }
  );

  if (!monitor) {
    const ownedMonitor = await Monitor.exists({ _id: id, userId });
    if (!ownedMonitor) {
      throw new AppError(404, 'Monitor not found');
    }
    throw new AppError(409, 'A ping is already in progress for this monitor');
  }

  try {
    const result = await executePing(monitor.targetUrl, {
      method: monitor.method,
      timeoutMs: env.pingTimeoutMs,
      maxResponseBytes: env.pingMaxResponseBytes,
    });

    await PingLog.create({
      monitorId: monitor._id,
      userId,
      status: result.status,
      statusCode: result.statusCode,
      responseTime: result.responseTime,
      checkedAt: result.checkedAt,
      errorMessage: result.errorMessage,
    });

    const update = {
      $set: {
        lastPingAt: result.checkedAt,
        lastResponseTime: result.responseTime,
        lastStatusCode: result.statusCode,
        lastErrorMessage: result.errorMessage,
        status: result.status === 'success' ? 'up' : 'down',
        lockOwner: null,
        lockExpiresAt: null,
      },
    };
    if (result.status === 'success') {
      update.$set.lastSuccessAt = result.checkedAt;
      update.$set.consecutiveFailures = 0;
    } else {
      update.$inc = { consecutiveFailures: 1 };
    }

    await Monitor.updateOne(
      {
        _id: monitor._id,
        userId,
        lockOwner: pingId,
        version: monitor.version,
        targetUrl: monitor.targetUrl,
      },
      update
    );

    return sendSuccess(
      res,
      200,
      result.status === 'success' ? 'Ping succeeded' : 'Ping failed',
      { result }
    );
  } finally {
    await Monitor.updateOne(
      { _id: monitor._id, userId, lockOwner: pingId },
      { $set: { lockOwner: null, lockExpiresAt: null } }
    );
  }
});

export const toggleMonitor = asyncHandler(async (req, res) => {
  const { id } = req.params;
  assertValidObjectId(id, 'monitor');

  const existing = await Monitor.findOne({ _id: id, userId: req.user._id });
  if (!existing) {
    throw new AppError(404, 'Monitor not found');
  }

  const targetEnabled =
    typeof req.validatedBody?.enabled === 'boolean' ? req.validatedBody.enabled : !existing.enabled;

  const nextRun = computeInitialSchedule(
    existing.schedule,
    existing.intervalMinutes,
    targetEnabled,
    new Date()
  );

  const nextStatus = targetEnabled
    ? existing.lastPingAt
      ? existing.consecutiveFailures > 0
        ? 'down'
        : 'up'
      : 'pending'
    : 'paused';

  const updated = await Monitor.findOneAndUpdate(
    { _id: id, userId: req.user._id },
    {
      $set: {
        enabled: targetEnabled,
        status: nextStatus,
        nextPingAt: nextRun,
        nextJobAt: nextRun,
        retryCount: 0,
        lockOwner: null,
        lockExpiresAt: null,
      },
      $inc: { version: 1 },
    },
    { new: true }
  );

  return sendSuccess(
    res,
    200,
    targetEnabled ? 'Monitoring enabled' : 'Monitoring paused',
    { monitor: updated }
  );
});

export const deleteMonitor = asyncHandler(async (req, res) => {
  const { id } = req.params;
  assertValidObjectId(id, 'monitor');

  const deleted = await Monitor.findOneAndDelete({ _id: id, userId: req.user._id });
  if (!deleted) {
    throw new AppError(404, 'Monitor not found');
  }

  await PingLog.deleteMany({ monitorId: deleted._id, userId: req.user._id });

  return sendSuccess(res, 200, 'Monitor and its ping history deleted successfully');
});

export const getMonitorLogs = asyncHandler(async (req, res) => {
  const { id } = req.params;
  assertValidObjectId(id, 'monitor');

  const monitor = await Monitor.findOne({ _id: id, userId: req.user._id }).select('_id');
  if (!monitor) {
    throw new AppError(404, 'Monitor not found');
  }

  const { status, range, page, limit } = req.validatedQuery;
  const query = {
    monitorId: monitor._id,
    userId: req.user._id,
  };

  const statusCond = buildStatusFilter(status);
  if (statusCond) {
    query.status = statusCond;
  }

  const since = getRangeStartDate(range);
  if (since) {
    query.checkedAt = { $gte: since };
  }

  const skip = (page - 1) * limit;

  const [logs, total] = await Promise.all([
    PingLog.find(query)
      .sort({ checkedAt: -1 })
      .skip(skip)
      .limit(limit)
      .select('status statusCode responseTime checkedAt errorMessage attempt')
      .lean(),
    PingLog.countDocuments(query),
  ]);

  return sendSuccess(res, 200, 'Ping history retrieved successfully', {
    logs,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      hasNextPage: skip + logs.length < total,
      hasPrevPage: page > 1,
    },
  });
});

export const getMonitorStats = asyncHandler(async (req, res) => {
  const { id } = req.params;
  assertValidObjectId(id, 'monitor');

  const monitor = await Monitor.findOne({ _id: id, userId: req.user._id }).select('_id');
  if (!monitor) {
    throw new AppError(404, 'Monitor not found');
  }

  const { range } = req.validatedQuery;
  const since = getRangeStartDate(range);

  const match = {
    monitorId: new mongoose.Types.ObjectId(id),
    userId: new mongoose.Types.ObjectId(req.user._id),
  };
  if (since) {
    match.checkedAt = { $gte: since };
  }

  const [stats, responseTimeSeries] = await Promise.all([
    calculatePingStats(match),
    getMonitorResponseTimeSeries(id, req.user._id, range, 60),
  ]);

  return sendSuccess(res, 200, 'Monitor statistics retrieved successfully', {
    range,
    stats,
    responseTimeSeries,
  });
});
