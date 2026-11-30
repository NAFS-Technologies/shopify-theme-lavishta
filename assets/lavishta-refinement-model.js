/** Strict campaign deadlines. Never restart an expired offer or interpret a local timezone. */
export function campaignDeadline(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? milliseconds : null;
}
export function remainingUnits(end, now) {
  if (!Number.isFinite(end) || !Number.isFinite(now) || end <= now) return null;
  const seconds = Math.ceil((end - now) / 1000);
  return [Math.floor(seconds / 86400), Math.floor(seconds % 86400 / 3600), Math.floor(seconds % 3600 / 60), seconds % 60];
}
