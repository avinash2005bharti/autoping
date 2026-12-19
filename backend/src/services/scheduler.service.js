import { DateTime, IANAZone } from 'luxon';

export function isValidTimezone(timezone) {
  if (!timezone || typeof timezone !== 'string') return false;
  return IANAZone.isValidZone(timezone.trim());
}

export function parseTimeToMinutes(timeStr) {
  if (typeof timeStr !== 'string') return null;
  const match = timeStr.match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number.parseInt(match[1], 10);
  const minute = Number.parseInt(match[2], 10);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute, totalMinutes: hour * 60 + minute };
}

function buildLocalDateTime(baseDt, hour, minute, zone) {
  // DateTime.fromObject in Luxon safely resolves DST gaps and overlaps
  return DateTime.fromObject(
    {
      year: baseDt.year,
      month: baseDt.month,
      day: baseDt.day,
      hour,
      minute,
      second: 0,
      millisecond: 0,
    },
    { zone }
  );
}

/**
 * Returns the active window { start, end } (Luxon DateTimes in schedule.timezone)
 * containing `dt`, or null if `dt` is outside any active window.
 *
 * Semantics:
 * - Start-inclusive, end-exclusive: [start, end)
 * - activeDays uses ISO weekday numbers: 1=Monday .. 7=Sunday
 * - Normal window (start < end): e.g. 10:00 -> 17:00 on day D
 * - Overnight window (start > end): e.g. 22:00 on day D -> 06:00 on day D+1
 *   (belongs to activeDays of day D, the shift start day)
 * - Full-day window (start === end): e.g. 00:00 -> 00:00 covers [D 00:00, D+1 00:00)
 */
export function getActiveWindow(schedule, dateInput = new Date()) {
  const { startTime, endTime, timezone, activeDays } = schedule;
  const startParsed = parseTimeToMinutes(startTime);
  const endParsed = parseTimeToMinutes(endTime);
  if (!startParsed || !endParsed || !isValidTimezone(timezone) || !Array.isArray(activeDays)) {
    return null;
  }

  const activeSet = new Set(activeDays);
  const dt = DateTime.isDateTime(dateInput)
    ? dateInput.setZone(timezone)
    : DateTime.fromJSDate(new Date(dateInput), { zone: timezone });

  if (!dt.isValid) return null;

  const isFullDay = startParsed.totalMinutes === endParsed.totalMinutes;
  const isOvernight = startParsed.totalMinutes > endParsed.totalMinutes;

  // Candidate shift start days: today and (for overnight) yesterday
  const startDayCandidates = isOvernight ? [dt.startOf('day'), dt.minus({ days: 1 }).startOf('day')] : [dt.startOf('day')];

  for (const dayDt of startDayCandidates) {
    if (!activeSet.has(dayDt.weekday)) continue;

    const winStart = buildLocalDateTime(dayDt, startParsed.hour, startParsed.minute, timezone);
    const endBaseDay = isOvernight || isFullDay ? dayDt.plus({ days: 1 }) : dayDt;
    const winEnd = buildLocalDateTime(endBaseDay, endParsed.hour, endParsed.minute, timezone);

    if (dt.toMillis() >= winStart.toMillis() && dt.toMillis() < winEnd.toMillis()) {
      return { start: winStart, end: winEnd };
    }
  }

  return null;
}

export function isWithinWindow(schedule, dateInput = new Date()) {
  return getActiveWindow(schedule, dateInput) !== null;
}

/**
 * Finds the start DateTime of the next active window strictly after `fromDt`
 * (or at `fromDt` if `includeExactStart` is true).
 */
export function findNextWindowStart(schedule, dateInput = new Date(), { includeExactStart = false } = {}) {
  const { startTime, endTime, timezone, activeDays } = schedule;
  const startParsed = parseTimeToMinutes(startTime);
  const endParsed = parseTimeToMinutes(endTime);
  if (!startParsed || !endParsed || !isValidTimezone(timezone) || !Array.isArray(activeDays) || activeDays.length === 0) {
    return null;
  }

  const activeSet = new Set(activeDays);
  const fromDt = DateTime.isDateTime(dateInput)
    ? dateInput.setZone(timezone)
    : DateTime.fromJSDate(new Date(dateInput), { zone: timezone });

  const baseDay = fromDt.startOf('day');
  const fromMs = fromDt.toMillis();

  // Scanning 8 days guarantees hitting at least one active day even across DST
  for (let offset = 0; offset <= 8; offset += 1) {
    const candidateDay = baseDay.plus({ days: offset });
    if (!activeSet.has(candidateDay.weekday)) continue;

    const candidateStart = buildLocalDateTime(candidateDay, startParsed.hour, startParsed.minute, timezone);
    const candidateMs = candidateStart.toMillis();

    if (includeExactStart ? candidateMs >= fromMs : candidateMs > fromMs) {
      return candidateStart.toJSDate();
    }
  }

  return null;
}

/**
 * Computes the next valid ping execution time (JS Date in UTC).
 *
 * - If `includeNow` is true and `fromDate` is inside an active window: returns `fromDate`.
 * - If `fromDate` is inside an active window and `includeNow` is false:
 *   adds `intervalMinutes`; if still inside the same window, returns that time;
 *   otherwise returns the start of the next active window.
 * - If `fromDate` is outside an active window:
 *   returns the start of the next active window.
 */
export function getNextValidRunTime(schedule, intervalMinutes, fromDate = new Date(), { includeNow = false } = {}) {
  const baseDate = fromDate instanceof Date ? fromDate : new Date(fromDate);
  const timezone = schedule.timezone;
  const dt = DateTime.fromJSDate(baseDate, { zone: timezone });

  const activeWindow = getActiveWindow(schedule, dt);
  if (activeWindow) {
    if (includeNow) {
      return baseDate;
    }

    const candidate = dt.plus({ minutes: intervalMinutes });
    if (candidate.toMillis() < activeWindow.end.toMillis()) {
      return candidate.toJSDate();
    }

    // Current window has ended for the next interval — jump to next active window start
    // Pass activeWindow.end.minus({ milliseconds: 1 }) so adjacent full-day windows start cleanly at exact end
    return findNextWindowStart(schedule, activeWindow.end, { includeExactStart: true });
  }

  // Outside active window — snap forward to next window start
  return findNextWindowStart(schedule, dt, { includeExactStart: true });
}

/**
 * Computes a bounded retry timestamp after a failure, strictly inside the active
 * window and strictly before the next regular interval run.
 * Returns null if no retry should be scheduled.
 */
export function getRetryRunTime(schedule, intervalMinutes, retryCount, maxRetries, now = new Date(), nextRegularRun = null) {
  if (retryCount >= maxRetries) {
    return null;
  }

  const maxAllowedBackoffMs = Math.min(
    60 * 1000, // Never delay more than 60s for a retry
    Math.floor((intervalMinutes * 60 * 1000) / 2)
  );
  // 15s, 30s, 60s capped exponential backoff
  const rawBackoffMs = 15 * 1000 * Math.pow(2, retryCount);
  const backoffMs = Math.min(rawBackoffMs, maxAllowedBackoffMs);

  // If interval is too tight (< 10s half-window), skip retry
  if (backoffMs < 5000) {
    return null;
  }

  const retryAt = new Date(now.getTime() + backoffMs);

  if (!isWithinWindow(schedule, retryAt)) {
    return null;
  }

  if (nextRegularRun && retryAt.getTime() >= nextRegularRun.getTime()) {
    return null;
  }

  return retryAt;
}

/**
 * Compute initial nextPingAt / nextJobAt when creating, editing, or enabling a monitor.
 */
export function computeInitialSchedule(schedule, intervalMinutes, enabled, now = new Date()) {
  if (!enabled) {
    return null;
  }
  return getNextValidRunTime(schedule, intervalMinutes, now, { includeNow: true });
}
