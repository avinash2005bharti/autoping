import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import {
  getActiveWindow,
  getNextValidRunTime,
  getRetryRunTime,
  isValidTimezone,
  isWithinWindow,
} from '../src/services/scheduler.service.js';

const kolkataSchedule = {
  startTime: '10:00',
  endTime: '17:00',
  timezone: 'Asia/Kolkata',
  activeDays: [1, 2, 3, 4, 5, 6], // Mon-Sat
};

describe('Scheduler Service - Time Windows & Timezones', () => {
  it('validates IANA timezones accurately', () => {
    assert.equal(isValidTimezone('Asia/Kolkata'), true);
    assert.equal(isValidTimezone('America/New_York'), true);
    assert.equal(isValidTimezone('UTC'), true);
    assert.equal(isValidTimezone('Invalid/Zone_Name'), false);
    assert.equal(isValidTimezone(''), false);
  });

  it('enforces start-inclusive and end-exclusive boundaries in Asia/Kolkata', () => {
    // Monday 2026-12-21
    const beforeStart = DateTime.fromISO('2026-12-21T09:59:59', { zone: 'Asia/Kolkata' }).toJSDate();
    const exactStart = DateTime.fromISO('2026-12-21T10:00:00', { zone: 'Asia/Kolkata' }).toJSDate();
    const midWindow = DateTime.fromISO('2026-12-21T13:30:00', { zone: 'Asia/Kolkata' }).toJSDate();
    const justBeforeEnd = DateTime.fromISO('2026-12-21T16:59:59', { zone: 'Asia/Kolkata' }).toJSDate();
    const exactEnd = DateTime.fromISO('2026-12-21T17:00:00', { zone: 'Asia/Kolkata' }).toJSDate();

    assert.equal(isWithinWindow(kolkataSchedule, beforeStart), false);
    assert.equal(isWithinWindow(kolkataSchedule, exactStart), true);
    assert.equal(isWithinWindow(kolkataSchedule, midWindow), true);
    assert.equal(isWithinWindow(kolkataSchedule, justBeforeEnd), true);
    assert.equal(isWithinWindow(kolkataSchedule, exactEnd), false);
  });

  it('respects inactive weekdays and jumps to the next active day start', () => {
    // Sunday 2026-12-20 12:00 IST (weekday 7, NOT in Mon-Sat)
    const sundayNoon = DateTime.fromISO('2026-12-20T12:00:00', { zone: 'Asia/Kolkata' }).toJSDate();
    assert.equal(isWithinWindow(kolkataSchedule, sundayNoon), false);

    const next = getNextValidRunTime(kolkataSchedule, 5, sundayNoon, { includeNow: true });
    const nextDt = DateTime.fromJSDate(next, { zone: 'Asia/Kolkata' });

    assert.equal(nextDt.weekday, 1); // Monday
    assert.equal(nextDt.day, 21);
    assert.equal(nextDt.hour, 10);
    assert.equal(nextDt.minute, 0);
  });

  it('never schedules a ping at or after endTime when advancing by interval', () => {
    // Monday 16:56 IST, interval 5 min => 17:01 is past endTime (17:00)
    const nearEnd = DateTime.fromISO('2026-12-21T16:56:00', { zone: 'Asia/Kolkata' }).toJSDate();
    const next = getNextValidRunTime(kolkataSchedule, 5, nearEnd, { includeNow: false });
    const nextDt = DateTime.fromJSDate(next, { zone: 'Asia/Kolkata' });

    assert.equal(nextDt.weekday, 2); // Tuesday
    assert.equal(nextDt.hour, 10);
    assert.equal(nextDt.minute, 0);

    // Exact boundary: 16:55 + 5 = 17:00 (end-exclusive) => must jump to Tuesday 10:00
    const exactFiveBefore = DateTime.fromISO('2026-12-21T16:55:00', { zone: 'Asia/Kolkata' }).toJSDate();
    const nextAfterExact = getNextValidRunTime(kolkataSchedule, 5, exactFiveBefore, { includeNow: false });
    const nextAfterExactDt = DateTime.fromJSDate(nextAfterExact, { zone: 'Asia/Kolkata' });
    assert.equal(nextAfterExactDt.weekday, 2);
    assert.equal(nextAfterExactDt.hour, 10);
    assert.equal(nextAfterExactDt.minute, 0);
  });

  it('handles different timezones independently (America/New_York vs Asia/Kolkata)', () => {
    // 2026-12-21T10:00:00Z => 15:30 IST (inside 10-17) and 05:00 EST (outside 10-17)
    const utcMoment = DateTime.fromISO('2026-12-21T10:00:00Z').toJSDate();
    const nySchedule = { ...kolkataSchedule, timezone: 'America/New_York' };

    assert.equal(isWithinWindow(kolkataSchedule, utcMoment), true);
    assert.equal(isWithinWindow(nySchedule, utcMoment), false);

    const nextNy = DateTime.fromJSDate(
      getNextValidRunTime(nySchedule, 5, utcMoment, { includeNow: true }),
      { zone: 'America/New_York' }
    );
    assert.equal(nextNy.hour, 10);
    assert.equal(nextNy.minute, 0);
  });

  it('supports overnight schedules crossing midnight and attributes shifts to start weekday', () => {
    // Active Fri (5) & Sat (6) from 22:00 to 06:00 next day
    const overnight = {
      startTime: '22:00',
      endTime: '06:00',
      timezone: 'UTC',
      activeDays: [5], // Only Friday night -> Saturday morning
    };

    const friEvening = DateTime.fromISO('2026-12-18T22:00:00Z').toJSDate(); // Fri 22:00
    const satEarly = DateTime.fromISO('2026-12-19T02:30:00Z').toJSDate();   // Sat 02:30 (part of Fri shift)
    const satEnd = DateTime.fromISO('2026-12-19T06:00:00Z').toJSDate();     // Sat 06:00 (exclusive)
    const satNight = DateTime.fromISO('2026-12-19T23:00:00Z').toJSDate();   // Sat 23:00 (inactive!)
    const sunEarly = DateTime.fromISO('2026-12-20T02:00:00Z').toJSDate();   // Sun 02:00 (inactive!)

    assert.equal(isWithinWindow(overnight, friEvening), true);
    assert.equal(isWithinWindow(overnight, satEarly), true);
    assert.equal(isWithinWindow(overnight, satEnd), false);
    assert.equal(isWithinWindow(overnight, satNight), false);
    assert.equal(isWithinWindow(overnight, sunEarly), false);

    // At 05:58 Saturday inside Friday shift with 5 min interval => jumps to next Friday 22:00
    const nearOvernightEnd = DateTime.fromISO('2026-12-19T05:58:00Z').toJSDate();
    const nextShift = DateTime.fromJSDate(
      getNextValidRunTime(overnight, 5, nearOvernightEnd, { includeNow: false }),
      { zone: 'UTC' }
    );
    assert.equal(nextShift.weekday, 5); // Next Friday
    assert.equal(nextShift.day, 25);
    assert.equal(nextShift.hour, 22);
  });

  it('supports full-day 00:00 to 00:00 schedules on active weekdays', () => {
    const fullDay = {
      startTime: '00:00',
      endTime: '00:00',
      timezone: 'UTC',
      activeDays: [1, 2, 3, 4, 5],
    };

    const wedLate = DateTime.fromISO('2026-12-23T23:59:00Z').toJSDate();
    const sunNoon = DateTime.fromISO('2026-12-27T12:00:00Z').toJSDate();
    assert.equal(isWithinWindow(fullDay, wedLate), true);
    assert.equal(isWithinWindow(fullDay, sunNoon), false);
    assert.ok(getActiveWindow(fullDay, wedLate) !== null);
  });

  it('handles DST transitions safely without invalid dates', () => {
    const nySchedule = {
      startTime: '01:00',
      endTime: '04:00',
      timezone: 'America/New_York',
      activeDays: [7], // Sunday
    };

    // US Spring Forward 2026-03-08 (02:00 -> 03:00)
    const beforeGap = DateTime.fromISO('2026-03-08T01:55:00', { zone: 'America/New_York' }).toJSDate();
    const nextAfterGap = getNextValidRunTime(nySchedule, 10, beforeGap, { includeNow: false });
    const dt = DateTime.fromJSDate(nextAfterGap, { zone: 'America/New_York' });
    assert.equal(dt.isValid, true);
    assert.equal(dt.toMillis() > beforeGap.getTime(), true);
  });

  it('bounds retry times strictly inside active window and before next regular run', () => {
    const inside = DateTime.fromISO('2026-12-21T12:00:00', { zone: 'Asia/Kolkata' }).toJSDate();
    const nextReg = DateTime.fromISO('2026-12-21T12:05:00', { zone: 'Asia/Kolkata' }).toJSDate();

    const retry1 = getRetryRunTime(kolkataSchedule, 5, 0, 2, inside, nextReg);
    assert.ok(retry1 !== null);
    assert.ok(retry1 > inside && retry1 < nextReg);

    // Exhausted retries => null
    const retryExhausted = getRetryRunTime(kolkataSchedule, 5, 2, 2, inside, nextReg);
    assert.equal(retryExhausted, null);

    // Near end of window (16:59:55) => retry at +15s would be 17:00:10 (outside window) => null
    const nearEnd = DateTime.fromISO('2026-12-21T16:59:55', { zone: 'Asia/Kolkata' }).toJSDate();
    const retryOutOfWindow = getRetryRunTime(kolkataSchedule, 5, 0, 2, nearEnd, null);
    assert.equal(retryOutOfWindow, null);
  });
});
