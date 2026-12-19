import mongoose from 'mongoose';
import { PingLog } from '../models/PingLog.js';

export function getRangeStartDate(range) {
  const now = Date.now();
  switch (range) {
    case '24h':
      return new Date(now - 24 * 60 * 60 * 1000);
    case '7d':
      return new Date(now - 7 * 24 * 60 * 60 * 1000);
    case '30d':
      return new Date(now - 30 * 24 * 60 * 60 * 1000);
    case 'all':
      return null;
    default:
      return new Date(now - 24 * 60 * 60 * 1000);
  }
}

export async function calculatePingStats(matchFilter) {
  const [summary] = await PingLog.aggregate([
    { $match: matchFilter },
    {
      $group: {
        _id: null,
        totalChecks: { $sum: 1 },
        successfulChecks: {
          $sum: { $cond: [{ $eq: ['$status', 'success'] }, 1, 0] },
        },
        failedChecks: {
          $sum: { $cond: [{ $in: ['$status', ['failure', 'timeout']] }, 1, 0] },
        },
        timeoutChecks: {
          $sum: { $cond: [{ $eq: ['$status', 'timeout'] }, 1, 0] },
        },
        successResponseTimeSum: {
          $sum: { $cond: [{ $eq: ['$status', 'success'] }, '$responseTime', 0] },
        },
        minResponseTime: {
          $min: { $cond: [{ $eq: ['$status', 'success'] }, '$responseTime', null] },
        },
        maxResponseTime: {
          $max: { $cond: [{ $eq: ['$status', 'success'] }, '$responseTime', null] },
        },
      },
    },
  ]);

  if (!summary || summary.totalChecks === 0) {
    return {
      totalChecks: 0,
      successfulChecks: 0,
      failedChecks: 0,
      timeoutChecks: 0,
      uptimePercentage: null, // Explicitly null so UI shows "No data"
      avgResponseTime: null,
      minResponseTime: null,
      maxResponseTime: null,
    };
  }

  const uptimePercentage = Number(((summary.successfulChecks / summary.totalChecks) * 100).toFixed(2));
  const avgResponseTime =
    summary.successfulChecks > 0
      ? Math.round(summary.successResponseTimeSum / summary.successfulChecks)
      : null;

  return {
    totalChecks: summary.totalChecks,
    successfulChecks: summary.successfulChecks,
    failedChecks: summary.failedChecks,
    timeoutChecks: summary.timeoutChecks,
    uptimePercentage,
    avgResponseTime,
    minResponseTime: summary.minResponseTime ?? null,
    maxResponseTime: summary.maxResponseTime ?? null,
  };
}

export async function getMonitorResponseTimeSeries(monitorId, userId, range = '24h', maxPoints = 60) {
  const since = getRangeStartDate(range);
  const match = {
    monitorId: new mongoose.Types.ObjectId(monitorId),
    userId: new mongoose.Types.ObjectId(userId),
  };
  if (since) match.checkedAt = { $gte: since };

  const logs = await PingLog.find(match)
    .sort({ checkedAt: -1 })
    .limit(maxPoints)
    .select('checkedAt responseTime status statusCode')
    .lean();

  return logs.reverse().map((log) => ({
    checkedAt: log.checkedAt,
    responseTime: log.responseTime,
    status: log.status,
    statusCode: log.statusCode,
  }));
}

export async function getUserResponseTimeSeries(userId, range = '24h') {
  const since = getRangeStartDate(range);
  const match = {
    userId: new mongoose.Types.ObjectId(userId),
  };
  if (since) match.checkedAt = { $gte: since };

  // Bucket size adapts to selected range for clean charts
  let unit = 'hour';
  let binSize = 1;
  if (range === '24h') {
    unit = 'minute';
    binSize = 30;
  } else if (range === '7d') {
    unit = 'hour';
    binSize = 4;
  } else if (range === '30d') {
    unit = 'day';
    binSize = 1;
  }

  const buckets = await PingLog.aggregate([
    { $match: match },
    {
      $group: {
        _id: {
          $dateTrunc: {
            date: '$checkedAt',
            unit,
            binSize,
          },
        },
        avgResponseTime: {
          $avg: { $cond: [{ $eq: ['$status', 'success'] }, '$responseTime', null] },
        },
        totalChecks: { $sum: 1 },
        successfulChecks: {
          $sum: { $cond: [{ $eq: ['$status', 'success'] }, 1, 0] },
        },
        failedChecks: {
          $sum: { $cond: [{ $in: ['$status', ['failure', 'timeout']] }, 1, 0] },
        },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  return buckets.map((b) => ({
    timestamp: b._id,
    avgResponseTime: b.avgResponseTime !== null ? Math.round(b.avgResponseTime) : null,
    totalChecks: b.totalChecks,
    successfulChecks: b.successfulChecks,
    failedChecks: b.failedChecks,
    uptimePercentage:
      b.totalChecks > 0 ? Number(((b.successfulChecks / b.totalChecks) * 100).toFixed(2)) : null,
  }));
}
