// Pure date and time helpers. Values travel as ISO ("2027-01-15") and 24-hour "HH:MM"; people see and type
// DD-MMM-YYYY and hh:mm AM/PM.
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const pad = (n: number) => String(n).padStart(2, "0");

// 2027-01-15 -> 15-Jan-2027 ("" when not a valid ISO date)
export function isoToDisplay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m || !MONTHS[Number(m[2]) - 1]) return "";
  return `${m[3]}-${MONTHS[Number(m[2]) - 1]}-${m[1]}`;
}

// Accepts 15-Jan-2027, 15 jan 2027, 15/01/2027, 15-1-2027, 15.01.2027, 15-January-2027. Returns ISO or "" when invalid.
export function parseDate(text: string): string {
  const m = /^\s*(\d{1,2})[-/. ]+([A-Za-z]{3,9}|\d{1,2})[-/. ]+(\d{4})\s*$/.exec(text);
  if (!m) return "";
  const day = Number(m[1]);
  let month: number;
  if (/^\d+$/.test(m[2])) month = Number(m[2]);
  else {
    const i = MONTHS.findIndex((x) => x.toLowerCase() === m[2].slice(0, 3).toLowerCase());
    if (i < 0) return "";
    month = i + 1;
  }
  const year = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || year < 1900 || year > 2200) return "";
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return "";
  return `${year}-${pad(month)}-${pad(day)}`;
}

// 21:30 -> 09:30 PM ("" when invalid)
export function timeToDisplay(hhmm: string): string {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  if (!m) return "";
  const h = Number(m[1]);
  return `${pad(h % 12 === 0 ? 12 : h % 12)}:${m[2]} ${h >= 12 ? "PM" : "AM"}`;
}

// 9:30 pm, 09:30PM, 0930 pm, and 24-hour 21:30 all give "21:30". Returns "" when invalid.
export function parseTime(text: string): string {
  const m = /^\s*(\d{1,2})(?::?([0-5]\d))?\s*(am|pm)?\s*$/i.exec(text);
  if (!m) return "";
  let h = Number(m[1]);
  const min = Number(m[2] ?? "0");
  const ap = m[3]?.toLowerCase();
  if (ap) {
    if (h < 1 || h > 12) return "";
    h = ap === "pm" ? (h % 12) + 12 : h % 12;
  } else if (h > 23 || m[2] === undefined) return "";
  return `${pad(h)}:${pad(min)}`;
}

export function to12h(hhmm: string): { h: number; m: number; ap: "AM" | "PM" } {
  const ok = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  const h24 = ok ? Number(ok[1]) : 9;
  return { h: h24 % 12 === 0 ? 12 : h24 % 12, m: ok ? Number(ok[2]) : 0, ap: h24 >= 12 ? "PM" : "AM" };
}
export function from12h(h: number, m: number, ap: "AM" | "PM"): string {
  return `${pad(ap === "PM" ? (h % 12) + 12 : h % 12)}:${pad(m)}`;
}
