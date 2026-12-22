// Schedule rules. Must stay identical to inWorkHours() in the ESP32 sketch.
// Inside the work window the zone is DISARMED; outside it (or with no schedule) it is ARMED.

export const ZONE = "zone1";
export const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
export const DEFAULT_SCHEDULE = { enabled: false, days: [0, 1, 2, 3, 4], start: "08:00", end: "17:00" };

// The device clock is Cairo time, so the dashboard evaluates the schedule in Cairo time too,
// whatever the time zone of the browser is.
export const TZ = "Africa/Cairo";

const partsFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function cairoParts(date) {
  const p = {};
  for (const x of partsFmt.formatToParts(date)) p[x.type] = x.value;
  return { day: WD[p.weekday], minute: Number(p.hour) * 60 + Number(p.minute) };
}

export const normDays = (d) =>
  (Array.isArray(d) ? d : Object.values(d || {})).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6);

export function toMin(hhmm) {
  const [h, m] = String(hhmm || "").split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : NaN;
}

export function parseSchedule(raw) {
  const s = { ...DEFAULT_SCHEDULE, ...(raw || {}) };
  return { enabled: !!s.enabled, days: normDays(s.days), start: s.start || DEFAULT_SCHEDULE.start, end: s.end || DEFAULT_SCHEDULE.end };
}

const validWindow = (s) => {
  const a = toMin(s.start), b = toMin(s.end);
  return a >= 0 && b >= 0 && a !== b;
};

// Is the given Cairo day/minute inside a work window? An overnight window (start > end) spills into the next day.
export function isWorkAt(s, day, minute) {
  if (!s.enabled || !validWindow(s)) return false;
  const a = toMin(s.start), b = toMin(s.end);
  const on = (d) => s.days.includes(((d % 7) + 7) % 7);
  if (a < b) return on(day) && minute >= a && minute < b;
  return (on(day) && minute >= a) || (on(day + 6) && minute < b);
}

// Work segments [fromMinute, toMinute] to draw on a given day's row (the schedule is treated as enabled).
export function segmentsFor(s, day) {
  if (!validWindow(s)) return [];
  const a = toMin(s.start), b = toMin(s.end);
  const on = (d) => s.days.includes(((d % 7) + 7) % 7);
  if (a < b) return on(day) ? [[a, b]] : [];
  const out = [];
  if (on(day)) out.push([a, 1440]);
  if (on(day + 6)) out.push([0, b]);
  return out;
}

// The next moment the state flips (work -> armed or armed -> work), looking up to 8 days ahead.
export function nextChange(s, date) {
  if (!s.enabled || !s.days.length || !validWindow(s)) return null;
  const { day, minute } = cairoParts(date);
  const current = isWorkAt(s, day, minute);
  const base = Math.floor(date.getTime() / 60000) * 60000;
  for (let m = 1; m <= 8 * 1440; m++) {
    const t = minute + m;
    if (isWorkAt(s, (day + Math.floor(t / 1440)) % 7, t % 1440) !== current) {
      return { at: new Date(base + m * 60000), toWork: !current };
    }
  }
  return null;
}
