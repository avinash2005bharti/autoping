import mongoose from 'mongoose';
import { Monitor } from '../models/Monitor.js';
import { PingLog } from '../models/PingLog.js';
import { sendSuccess, asyncHandler } from '../utils/response.js';
import {
  calculatePingStats,
  getRangeStartDate,
  getUserResponseTimeSeries,
} from '../services/stats.service.js';

export const getDashboardStats = asyncHandler(async (req, res) => {
  const { range } = req.validatedQuery;
  const userId = new mongoose.Types.ObjectId(req.user._id);
  const since = getRangeStartDate(range);

  const logMatch = { userId };
  if (since) {
    logMatch.checkedAt = { $gte: since };
  }

  const [monitorCounts, pingStats, nextScheduled] = await Promise.all([
    Monitor.aggregate([
      { $match: { userId } },
      {
        $group: {
          _id: null,
          totalMonitors: { $sum: 1 },
          enabledMonitors: { $sum: { $cond: ['$enabled', 1, 0] } },
          disabledMonitors: { $sum: { $cond: ['$enabled', 0, 1] } },
          upMonitors: {
            $sum: {
              $cond: [{ $and: ['$enabled', { $eq: ['$status', 'up'] }] }, 1, 0],
            },
          },
          downMonitors: {
            $sum: {
              $cond: [{ $and: ['$enabled', { $eq: ['$status', 'down'] }] }, 1, 0],
            },
          },
          pendingMonitors: {
            $sum: {
              $cond: [{ $and: ['$enabled', { $eq: ['$status', 'pending'] }] }, 1, 0],
            },
          },
        },
      },
    ]),
    calculatePingStats(logMatch),
    Monitor.findOne({ userId, enabled: true, nextPingAt: { $ne: null } })
      .sort({ nextPingAt: 1 })
      .select('name targetUrl nextPingAt intervalMinutes schedule')
      .lean(),
  ]);

  const counts = monitorCounts[0] || {
    totalMonitors: 0,
    enabledMonitors: 0,
    disabledMonitors: 0,
    upMonitors: 0,
    downMonitors: 0,
    pendingMonitors: 0,
  };

  return sendSuccess(res, 200, 'Dashboard statistics retrieved', {
    range,
    monitors: {
      total: counts.totalMonitors,
      enabled: counts.enabledMonitors,
      disabled: counts.disabledMonitors,
      up: counts.upMonitors,
      down: counts.downMonitors,
      pending: counts.pendingMonitors,
    },
    pings: pingStats,
    nextScheduledMonitor: nextScheduled
      ? {
          id: nextScheduled._id,
          name: nextScheduled.name,
          targetUrl: nextScheduled.targetUrl,
          nextPingAt: nextScheduled.nextPingAt,
          intervalMinutes: nextScheduled.intervalMinutes,
          timezone: nextScheduled.schedule?.timezone || 'Asia/Kolkata',
        }
      : null,
  });
});

export const getRecentActivity = asyncHandler(async (req, res) => {
  const { limit, status } = req.validatedQuery;
  const query = { userId: req.user._id };

  if (status === 'failed') {
    query.status = { $in: ['failure', 'timeout'] };
  } else if (status !== 'all') {
    query.status = status;
  }

  const logs = await PingLog.find(query)
    .sort({ checkedAt: -1 })
    .limit(limit)
    .populate('monitorId', 'name targetUrl method')
    .select('monitorId status statusCode responseTime checkedAt errorMessage attempt')
    .lean();

  const activity = logs.map((log) => ({
    id: log._id,
    monitorId: log.monitorId?._id || null,
    monitorName: log.monitorId?.name || 'Deleted monitor',
    targetUrl: log.monitorId?.targetUrl || null,
    method: log.monitorId?.method || 'GET',
    status: log.status,
    statusCode: log.statusCode,
    responseTime: log.responseTime,
    checkedAt: log.checkedAt,
    errorMessage: log.errorMessage,
    attempt: log.attempt,
  }));

  return sendSuccess(res, 200, 'Recent monitoring activity retrieved', { activity });
});

export const getDashboardResponseTimes = asyncHandler(async (req, res) => {
  const { range } = req.validatedQuery;
  const series = await getUserResponseTimeSeries(req.user._id, range);

  return sendSuccess(res, 200, 'Response time series retrieved', {
    range,
    series,
  });
});
