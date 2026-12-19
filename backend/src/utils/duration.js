const UNIT_MS = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

export function parseDurationToMs(input, fallbackMs = 7 * 24 * 60 * 60 * 1000) {
  if (typeof input === 'number' && Number.isFinite(input) && input > 0) {
    return input;
  }
  if (typeof input !== 'string') return fallbackMs;

  const match = input.trim().match(/^(\d+)([smhd])$/i);
  if (!match) return fallbackMs;

  const value = Number.parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  return value * UNIT_MS[unit];
}
