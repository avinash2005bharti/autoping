import { DateTime } from 'luxon';

export const WEEKDAYS = [
  { value: 1, short: 'Mon', label: 'Monday' },
  { value: 2, short: 'Tue', label: 'Tuesday' },
  { value: 3, short: 'Wed', label: 'Wednesday' },
  { value: 4, short: 'Thu', label: 'Thursday' },
  { value: 5, short: 'Fri', label: 'Friday' },
  { value: 6, short: 'Sat', label: 'Saturday' },
  { value: 7, short: 'Sun', label: 'Sunday' },
];

export const INTERVAL_PRESETS = [
  { value: 1, label: '1 min' },
  { value: 2, label: '2 min' },
  { value: 5, label: '5 min' },
  { value: 10, label: '10 min' },
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
];

export const TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Amsterdam',
  'Europe/Dublin',
  'Europe/Stockholm',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Asia/Shanghai',
  'Asia/Hong_Kong',
  'Asia/Bangkok',
  'Asia/Jakarta',
  'Australia/Sydney',
  'Australia/Melbourne',
  'Pacific/Auckland',
  'Africa/Johannesburg',
];

export function formatDateTime(value, timezone = null) {
  if (!value) return 'Never';
  const dt = timezone
    ? DateTime.fromISO(new Date(value).toISOString(), { zone: timezone })
    : DateTime.fromJSDate(new Date(value));
  if (!dt.isValid) return '—';
  return dt.toFormat('MMM d, yyyy · HH:mm:ss');
}

export function formatTimeShort(value, timezone = null) {
  if (!value) return '—';
  const dt = timezone
    ? DateTime.fromISO(new Date(value).toISOString(), { zone: timezone })
    : DateTime.fromJSDate(new Date(value));
  if (!dt.isValid) return '—';
  return dt.toFormat('HH:mm');
}

export function formatRelative(value) {
  if (!value) return 'Never';
  const dt = DateTime.fromJSDate(new Date(value));
  if (!dt.isValid) return '—';
  return dt.toRelative() || dt.toFormat('MMM d, HH:mm');
}

export function formatUptime(uptime) {
  if (uptime === null || uptime === undefined) return 'No data';
  return `${Number(uptime).toFixed(2)}%`;
}

export function formatLatency(ms) {
  if (ms === null || ms === undefined) return 'No data';
  return `${Math.round(ms)} ms`;
}

export function formatActiveDays(days) {
  if (!Array.isArray(days) || days.length === 0) return 'None';
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length === 7) return 'Every day';
  if (sorted.length === 5 && sorted.join(',') === '1,2,3,4,5') return 'Mon – Fri';
  if (sorted.length === 6 && sorted.join(',') === '1,2,3,4,5,6') return 'Mon – Sat';
  return sorted
    .map((d) => WEEKDAYS.find((w) => w.value === d)?.short || d)
    .join(', ');
}

export function formatScheduleWindow(schedule) {
  if (!schedule) return '—';
  if (schedule.startTime === schedule.endTime) {
    return `24 hours (${formatActiveDays(schedule.activeDays)})`;
  }
  return `${schedule.startTime} – ${schedule.endTime} · ${formatActiveDays(schedule.activeDays)}`;
}
