// Pure overnight-report shaping shared by the dashboard.
//
// overnightReports picks the latest night ignoring "packages" and
// "calendar" rows (both have their own panel and refresh cadence and are
// never listed under Overnight) and keeps only rows from that night.
// todaysCalendar returns the calendar row only when its night is today's
// Copenhagen date, so yesterday's events are never shown as today's.

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function validNight(value) {
  return typeof value === "string" && ISO_DAY.test(value);
}

export function overnightReports(reports) {
  const rows = (Array.isArray(reports) ? reports : []).filter(
    report => report && typeof report === "object" && validNight(report.night),
  );
  let latestNight = null;
  for (const report of rows) {
    if (report.kind === "packages" || report.kind === "calendar") continue;
    if (latestNight === null || report.night > latestNight) latestNight = report.night;
  }
  const tonight = latestNight === null ? [] : rows.filter(report => report.kind !== "packages" && report.kind !== "calendar" && report.night === latestNight);
  return { latestNight, tonight };
}

export function todaysCalendar(reports, copenhagenDate) {
  if (!validNight(copenhagenDate)) return null;
  const rows = (Array.isArray(reports) ? reports : []).filter(report => report && typeof report === "object");
  for (const report of rows) {
    if (report.kind === "calendar" && report.night === copenhagenDate) return report;
  }
  return null;
}

// The calendar fetch time is the row's own validated created_at:
// details.generatedAt proves nothing about when the row was fetched.
export function calendarFetchTime(report) {
  if (!report || typeof report !== "object" || typeof report.created_at !== "string") return null;
  const time = Date.parse(report.created_at);
  return Number.isFinite(time) ? report.created_at : null;
}

// The board cell counts lines, or repeats the row summary when it is the
// only text there is. The panel prints the summary only when it would not
// repeat the lines.
export function calendarCellLabel(report) {
  const lines = report?.details?.lines;
  if (Array.isArray(lines) && lines.length > 0) {
    return lines.length === 1 ? "1 event" : `${lines.length} events`;
  }
  const summary = report?.summary;
  return typeof summary === "string" && summary.length > 0 ? summary : "no lines";
}

// The panel title already says "Today's events" under the "Calendar" eyebrow,
// so the bare word "Calendar" in the row's own title adds nothing.
export function calendarTitleText(report) {
  const title = report?.title;
  if (typeof title !== "string") return null;
  return title.trim().toLowerCase() === "calendar" ? null : title;
}

// Count text shared by the Overnight board cell and panel meta, so a
// single report never reads "1 reports".
export function reportCountText(count) {
  const n = Number.isFinite(count) ? count : 0;
  return `${n} ${n === 1 ? "report" : "reports"}`;
}

// "Night of <day> <short month>" derived from the YYYY-MM-DD string, so no
// timezone can shift the day (2026-12-26 becomes "26 Dec").
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function nightLabel(night) {
  if (typeof night !== "string" || !ISO_DAY.test(night)) return "";
  const month = Number(night.slice(5, 7));
  const day = Number(night.slice(8, 10));
  if (month < 1 || month > 12) return "";
  return `${day} ${SHORT_MONTHS[month - 1]}`;
}
