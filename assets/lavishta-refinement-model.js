/** Strict calendar dates with explicit timezones; never restart an expired offer. */
export function campaignDeadline(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return null;
  const [,y,m,d,h,min,s,zone] = match;
  const year = Number(y), month = Number(m), day = Number(d);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > monthDays[month - 1] || Number(h) > 23 || Number(min) > 59 || Number(s) > 59) return null;
  if (zone !== 'Z' && (Number(zone.slice(1,3)) > 23 || Number(zone.slice(4)) > 59)) return null;
  const milliseconds = Date.parse(value);
  return Number.isFinite(milliseconds) ? milliseconds : null;
}
export function remainingUnits(end, now) {
  if (!Number.isFinite(end) || !Number.isFinite(now) || end <= now) return null;
  const seconds = Math.ceil((end - now) / 1000);
  return [Math.floor(seconds / 86400), Math.floor(seconds % 86400 / 3600), Math.floor(seconds % 3600 / 60), seconds % 60];
}

export function campaignActive(start, end, now) {
  if (!Number.isFinite(now)) return false;
  const starts = start ? campaignDeadline(start) : null;
  const ends = end ? campaignDeadline(end) : null;
  if ((start && starts === null) || (end && ends === null)) return false;
  if (starts !== null && ends !== null && ends <= starts) return false;
  return (starts === null || now >= starts) && (ends === null || now < ends);
}
export function campaignSeen(value, frequency, now) {
  if (frequency !== 'day') return value === 'seen';
  if (value === null || value === '') return false;
  const seenAt = Number(value);
  return Number.isFinite(seenAt) && seenAt > 0 && (now < seenAt || now - seenAt < 86400000);
}

/** Return the next actual eligibility transition, or null if no timer is needed.
 * Cap delays for the platform's signed 32-bit timeout range.
 */
export function nextCampaignDelay(windows, now) {
  if (!Number.isFinite(now)) return null;
  let next = Infinity;
  for (const { start, end } of windows) {
    const starts = start ? campaignDeadline(start) : null;
    const ends = end ? campaignDeadline(end) : null;
    if ((start && starts === null) || (end && ends === null) ||
        (starts !== null && ends !== null && ends <= starts)) continue;
    for (const boundary of [starts, ends]) {
      if (boundary !== null && boundary > now) next = Math.min(next, boundary);
    }
  }
  return Number.isFinite(next) ? Math.max(1, Math.min(2_147_483_647, next - now)) : null;
}
