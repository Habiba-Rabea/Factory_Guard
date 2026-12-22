import { TZ } from "./schedule";

const LOC = "ar-EG-u-nu-latn"; // Arabic text, Latin digits: easier to read on a schedule
const hm = new Intl.DateTimeFormat(LOC, { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const hms = new Intl.DateTimeFormat(LOC, { timeZone: TZ, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const longDate = new Intl.DateTimeFormat(LOC, { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
const keyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ });

export const fmtHM = (ts) => hm.format(new Date(ts));
export const fmtClock = (d) => hms.format(d);
export const fmtLongDate = (d) => longDate.format(d);
export const dayKey = (ts) => keyFmt.format(new Date(ts));

const dayDiff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);

export function dayLabel(key, nowTs) {
  const d = dayDiff(dayKey(nowTs), key);
  if (d === 0) return "اليوم";
  if (d === 1) return "أمس";
  return longDate.format(new Date(`${key}T12:00:00Z`));
}

// "today" / "tomorrow" / weekday name, for a future moment
export function dayWord(at, nowTs, names) {
  const d = dayDiff(dayKey(at.getTime()), dayKey(nowTs));
  if (d <= 0) return "اليوم";
  if (d === 1) return "غداً";
  return names[new Date(`${dayKey(at.getTime())}T12:00:00Z`).getUTCDay()];
}

export function relAgo(sec) {
  if (!Number.isFinite(sec)) return "—";
  if (sec < 5) return "الآن";
  if (sec < 60) return `قبل ${Math.floor(sec)} ث`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `قبل ${m} د`;
  const h = Math.floor(m / 60);
  if (h < 24) return `قبل ${h} س`;
  return `قبل ${Math.floor(h / 24)} يوم`;
}

// minutes -> "3 س 20 د"
export function fmtDur(totalMin) {
  const min = Math.max(1, Math.ceil(totalMin));
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  const parts = [];
  if (d) parts.push(`${d} يوم`);
  if (h) parts.push(`${h} س`);
  if (m && parts.length < 2) parts.push(`${m} د`);
  return parts.slice(0, 2).join(" ");
}
