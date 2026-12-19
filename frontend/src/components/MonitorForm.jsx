import { useState } from 'react';
import { CalendarClock, Globe, Info, ShieldCheck } from 'lucide-react';
import { INTERVAL_PRESETS, TIMEZONES, WEEKDAYS, formatActiveDays } from '../utils/format';

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(String(value).trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function MonitorForm({
  initialValues,
  submitLabel = 'Save Monitor',
  submitting = false,
  apiError = '',
  onSubmit,
  onCancel,
}) {
  const defaults = {
    name: '',
    baseUrl: '',
    targetUrl: '',
    method: 'GET',
    intervalMinutes: 5,
    schedule: {
      startTime: '10:00',
      endTime: '17:00',
      timezone: 'Asia/Kolkata',
      activeDays: [1, 2, 3, 4, 5, 6],
    },
    enabled: true,
    ...initialValues,
  };

  const [name, setName] = useState(defaults.name);
  const [baseUrl, setBaseUrl] = useState(defaults.baseUrl);
  const [targetUrl, setTargetUrl] = useState(defaults.targetUrl);
  const [method, setMethod] = useState(defaults.method);
  const [intervalMinutes, setIntervalMinutes] = useState(defaults.intervalMinutes);
  const [startTime, setStartTime] = useState(defaults.schedule.startTime);
  const [endTime, setEndTime] = useState(defaults.schedule.endTime);
  const [timezone, setTimezone] = useState(defaults.schedule.timezone);
  const [activeDays, setActiveDays] = useState(defaults.schedule.activeDays);
  const [enabled, setEnabled] = useState(defaults.enabled);
  const [errors, setErrors] = useState({});

  const toggleDay = (dayValue) => {
    setActiveDays((prev) =>
      prev.includes(dayValue)
        ? prev.filter((d) => d !== dayValue)
        : [...prev, dayValue].sort((a, b) => a - b)
    );
  };

  const selectPresetDays = (days) => {
    setActiveDays(days);
  };

  const handleBaseUrlBlur = () => {
    if (baseUrl.trim() && !targetUrl.trim() && isValidHttpUrl(baseUrl.trim())) {
      const cleaned = baseUrl.trim().replace(/\/+$/, '');
      setTargetUrl(`${cleaned}/api/health`);
    }
  };

  const validate = () => {
    const nextErrors = {};
    if (!name.trim()) {
      nextErrors.name = 'Website name is required';
    }
    if (!baseUrl.trim()) {
      nextErrors.baseUrl = 'Website base URL is required';
    } else if (!isValidHttpUrl(baseUrl)) {
      nextErrors.baseUrl = 'Enter a valid http:// or https:// URL';
    }
    if (!targetUrl.trim()) {
      nextErrors.targetUrl = 'Health-check endpoint URL is required';
    } else if (!isValidHttpUrl(targetUrl)) {
      nextErrors.targetUrl = 'Enter a valid http:// or https:// URL';
    }
    const parsedInterval = Number(intervalMinutes);
    if (!Number.isInteger(parsedInterval) || parsedInterval < 1 || parsedInterval > 1440) {
      nextErrors.intervalMinutes = 'Interval must be a whole number between 1 and 1440 minutes';
    }
    if (!/^\d{2}:\d{2}$/.test(startTime)) {
      nextErrors.startTime = 'Enter a valid start time';
    }
    if (!/^\d{2}:\d{2}$/.test(endTime)) {
      nextErrors.endTime = 'Enter a valid end time';
    }
    if (!timezone) {
      nextErrors.timezone = 'Select a timezone';
    }
    if (!activeDays.length) {
      nextErrors.activeDays = 'Select at least one active weekday';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!validate()) return;

    onSubmit({
      name: name.trim(),
      baseUrl: baseUrl.trim(),
      targetUrl: targetUrl.trim(),
      method,
      intervalMinutes: Number(intervalMinutes),
      schedule: {
        startTime,
        endTime,
        timezone,
        activeDays,
      },
      enabled,
    });
  };

  const isOvernight = startTime > endTime;
  const isFullDay = startTime === endTime;

  return (
    <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {apiError && (
        <div className="alert alert-error" role="alert">
          <span>{apiError}</span>
        </div>
      )}

      {/* Website Details */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Globe size={17} color="var(--primary)" />
              Endpoint Details
            </h2>
            <p className="card-subtitle">Specify the website and health-check URL AutoPing will monitor.</p>
          </div>
        </div>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="form-grid-2">
            <div className="form-group">
              <label htmlFor="monitor-name" className="form-label">Website Name</label>
              <input
                id="monitor-name"
                className={`input ${errors.name ? 'has-error' : ''}`}
                placeholder="e.g., Production API"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
              />
              {errors.name && <span className="form-error">{errors.name}</span>}
            </div>
            <div className="form-group">
              <label htmlFor="monitor-method" className="form-label">HTTP Method</label>
              <select
                id="monitor-method"
                className="select"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
              >
                <option value="GET">GET (Recommended)</option>
                <option value="HEAD">HEAD</option>
              </select>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="form-group">
              <label htmlFor="monitor-base-url" className="form-label">Website Base URL</label>
              <input
                id="monitor-base-url"
                type="url"
                className={`input ${errors.baseUrl ? 'has-error' : ''}`}
                placeholder="https://example.com"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                onBlur={handleBaseUrlBlur}
              />
              {errors.baseUrl && <span className="form-error">{errors.baseUrl}</span>}
            </div>
            <div className="form-group">
              <label htmlFor="monitor-target-url" className="form-label">Health-Check Endpoint</label>
              <input
                id="monitor-target-url"
                type="url"
                className={`input ${errors.targetUrl ? 'has-error' : ''}`}
                placeholder="https://example.com/api/health"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
              />
              {errors.targetUrl ? (
                <span className="form-error">{errors.targetUrl}</span>
              ) : (
                <span className="form-hint">Must return HTTP 2xx to be marked successful.</span>
              )}
            </div>
          </div>

          <div className="alert alert-info">
            <ShieldCheck size={17} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              For security, localhost, private IP ranges, cloud metadata addresses, and non-standard ports are blocked by our SSRF protection layer.
            </span>
          </div>
        </div>
      </div>

      {/* Schedule Settings */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CalendarClock size={17} color="var(--primary)" />
              Schedule & Time Window
            </h2>
            <p className="card-subtitle">
              Pings execute strictly within the start-inclusive, end-exclusive window on active weekdays.
            </p>
          </div>
        </div>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="form-group">
            <label htmlFor="monitor-interval" className="form-label">Ping Interval (minutes)</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div className="interval-presets">
                {INTERVAL_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    className={`preset-chip ${Number(intervalMinutes) === preset.value ? 'selected' : ''}`}
                    onClick={() => setIntervalMinutes(preset.value)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <input
                id="monitor-interval"
                type="number"
                min={1}
                max={1440}
                step={1}
                className={`input ${errors.intervalMinutes ? 'has-error' : ''}`}
                style={{ width: 120 }}
                value={intervalMinutes}
                onChange={(e) => setIntervalMinutes(e.target.value)}
                aria-label="Custom interval in minutes"
              />
            </div>
            {errors.intervalMinutes && <span className="form-error">{errors.intervalMinutes}</span>}
          </div>

          <div className="form-grid-3">
            <div className="form-group">
              <label htmlFor="monitor-start-time" className="form-label">Start Time (Inclusive)</label>
              <input
                id="monitor-start-time"
                type="time"
                className={`input ${errors.startTime ? 'has-error' : ''}`}
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
              {errors.startTime && <span className="form-error">{errors.startTime}</span>}
            </div>
            <div className="form-group">
              <label htmlFor="monitor-end-time" className="form-label">End Time (Exclusive)</label>
              <input
                id="monitor-end-time"
                type="time"
                className={`input ${errors.endTime ? 'has-error' : ''}`}
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
              {errors.endTime && <span className="form-error">{errors.endTime}</span>}
            </div>
            <div className="form-group">
              <label htmlFor="monitor-timezone" className="form-label">Timezone (IANA)</label>
              <select
                id="monitor-timezone"
                className={`select ${errors.timezone ? 'has-error' : ''}`}
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              >
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
              {errors.timezone && <span className="form-error">{errors.timezone}</span>}
            </div>
          </div>

          <div className="form-group">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <label className="form-label">Active Weekdays</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => selectPresetDays([1, 2, 3, 4, 5])}>
                  Mon–Fri
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => selectPresetDays([1, 2, 3, 4, 5, 6])}>
                  Mon–Sat
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => selectPresetDays([1, 2, 3, 4, 5, 6, 7])}>
                  Every day
                </button>
              </div>
            </div>
            <div className="weekday-grid">
              {WEEKDAYS.map((day) => {
                const selected = activeDays.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    className={`weekday-chip ${selected ? 'selected' : ''}`}
                    onClick={() => toggleDay(day.value)}
                    aria-pressed={selected}
                    title={day.label}
                  >
                    {day.short}
                  </button>
                );
              })}
            </div>
            {errors.activeDays && <span className="form-error">{errors.activeDays}</span>}
          </div>

          <div className="alert alert-info">
            <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              <strong>Schedule preview:</strong>{' '}
              Every <strong>{intervalMinutes || '—'} min</strong>,{' '}
              {isFullDay ? (
                <>24 hours a day</>
              ) : (
                <>
                  from <strong>{startTime}</strong> to <strong>{endTime}</strong>
                  {isOvernight ? ' (overnight, ending next day)' : ''}
                </>
              )}{' '}
              in <strong>{timezone}</strong> on <strong>{formatActiveDays(activeDays)}</strong>.
            </span>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span style={{ fontWeight: 500 }}>Enable monitoring immediately after saving</span>
          </label>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
        <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={submitting}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting && <span className="spinner spinner-white" style={{ width: 14, height: 14 }} />}
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
