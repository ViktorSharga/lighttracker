// Machine-readable outage windows for one group, with absolute timestamps.
// Built for consumers like Home Assistant that need "outage now / next outage".

const TIME_ZONE = 'Europe/Kyiv';
const MINUTE_MS = 60 * 1000;

// YYYY-MM-DD of `date` in Kyiv
function kyivDateKey(date) {
  return date.toLocaleDateString('en-CA', { timeZone: TIME_ZONE });
}

// Shift a YYYY-MM-DD key by whole days
function addDays(dateKey, days) {
  const d = new Date(`${dateKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Kyiv UTC offset in minutes at the given instant (+120 in winter, +180 in summer)
function kyivOffsetMinutes(date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TIME_ZONE,
      hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(date).map(p => [p.type, p.value])
  );
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / MINUTE_MS);
}

// Instant for a Kyiv wall-clock time "HH:MM" on dateKey. "24:00" rolls to the next midnight.
function kyivToDate(dateKey, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const [y, mo, d] = dateKey.split('-').map(Number);
  const wallAsUtc = Date.UTC(y, mo - 1, d, h, m);
  // Two passes settle the offset around DST changes
  let instant = wallAsUtc - kyivOffsetMinutes(new Date(wallAsUtc)) * MINUTE_MS;
  instant = wallAsUtc - kyivOffsetMinutes(new Date(instant)) * MINUTE_MS;
  return new Date(instant);
}

// ISO 8601 with the Kyiv offset, e.g. 2026-11-30T19:00:00+02:00
function toKyivIso(date) {
  const offset = kyivOffsetMinutes(date);
  const local = new Date(date.getTime() + offset * MINUTE_MS).toISOString().slice(0, 19);
  const sign = offset >= 0 ? '+' : '-';
  const abs = Math.abs(offset);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${local}${sign}${hh}:${mm}`;
}

function latestVersion(schedulesByDate, dateKey) {
  const versions = schedulesByDate[dateKey] || [];
  return versions[versions.length - 1] || null;
}

/**
 * Outage windows for `group` from yesterday through tomorrow (Kyiv dates),
 * using the latest schedule version of each day. Back-to-back windows
 * (e.g. 22:00-24:00 then 00:00-02:00) are merged into one.
 */
function buildGroupOutages(schedulesByDate, group, now = new Date()) {
  const today = kyivDateKey(now);
  const days = [addDays(today, -1), today, addDays(today, 1)];

  const windows = [];
  for (const dateKey of days) {
    const schedule = latestVersion(schedulesByDate, dateKey);
    const groupData = schedule && schedule.groups && schedule.groups[group];
    if (!groupData) continue;
    for (const interval of groupData.intervals || []) {
      const start = kyivToDate(dateKey, interval.start);
      const end = new Date(start.getTime() + interval.durationMinutes * MINUTE_MS);
      windows.push({ start, end });
    }
  }

  windows.sort((a, b) => a.start - b.start);
  const merged = [];
  for (const w of windows) {
    const last = merged[merged.length - 1];
    if (last && w.start <= last.end) {
      if (w.end > last.end) last.end = w.end;
    } else {
      merged.push({ ...w });
    }
  }

  const upcoming = merged.filter(w => w.end > now);
  const current = upcoming.find(w => w.start <= now) || null;
  const next = upcoming.find(w => w.start > now) || null;

  const format = w => w && {
    start: toKyivIso(w.start),
    end: toKyivIso(w.end),
    durationMinutes: Math.round((w.end - w.start) / MINUTE_MS)
  };

  const todaySchedule = latestVersion(schedulesByDate, today);
  const tomorrowSchedule = latestVersion(schedulesByDate, addDays(today, 1));

  return {
    group,
    now: toKyivIso(now),
    outageNow: current !== null,
    current: format(current),
    next: format(next),
    minutesUntilNext: next ? Math.ceil((next.start - now) / MINUTE_MS) : null,
    minutesUntilPowerBack: current ? Math.ceil((current.end - now) / MINUTE_MS) : null,
    todayKnown: Boolean(todaySchedule && todaySchedule.groups && todaySchedule.groups[group]),
    tomorrowKnown: Boolean(tomorrowSchedule && tomorrowSchedule.groups && tomorrowSchedule.groups[group]),
    scheduleUpdatedAt: todaySchedule ? todaySchedule.fetchedAt : null,
    outages: upcoming.map(format)
  };
}

module.exports = { buildGroupOutages, kyivToDate, toKyivIso };
