// Pure overnight-report shaping shared by the dashboard.
//
// overnightReports picks the latest night ignoring "packages" and
// "calendar" rows (both have their own panel and refresh cadence and are
// never listed under Overnight) and keeps only rows from that night.
// todaysCalendar returns the calendar row only when its night is today's
// Copenhagen date, so yesterday's events are never shown as today's.

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function validNight(value) {
  if (typeof value !== "string" || !ISO_DAY.test(value)) return false;
  // A real calendar date only: the round-trip through Date rejects
  // 2026-02-30 and 2026-12-32 while 2028-02-29 survives.
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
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
// The non-blank string lines of a calendar report, or the non-blank string
// summary when there are no lines to print. The summary never repeats the
// lines. Malformed details, summaries and reports never throw.
export function calendarText(report) {
  const details = report && typeof report === "object" && report.details !== null && typeof report.details === "object"
    ? report.details
    : null;
  const lines = Array.isArray(details?.lines) ? details.lines.filter((l) => typeof l === "string" && l.trim() !== "") : [];
  if (lines.length > 0) return lines;
  const summary = typeof report?.summary === "string" && report.summary.trim() !== "" ? report.summary : null;
  return summary ? [summary] : [];
}

// The board cell says the same thing the panel prints: "1 event" or
// "N events" counting exactly the lines calendarText returns, the summary
// text itself when the summary is the only text, otherwise "no lines".
export function calendarCellLabel(report) {
  const details = report && typeof report === "object" && report.details !== null && typeof report.details === "object"
    ? report.details
    : null;
  const lines = Array.isArray(details?.lines) ? details.lines.filter((l) => typeof l === "string" && l.trim() !== "") : [];
  if (lines.length > 0) return lines.length === 1 ? "1 event" : `${lines.length} events`;
  const summary = typeof report?.summary === "string" && report.summary.trim() !== "" ? report.summary : null;
  return summary ?? "no lines";
}

// The panel title already says "Today's events" under the "Calendar" eyebrow,
// so the bare word "Calendar" in the row's own title adds nothing.
export function calendarTitleText(report) {
  const title = report?.title;
  if (typeof title !== "string") return null;
  return title.trim().toLowerCase() === "calendar" ? null : title;
}

// A string is a real timestamp only when its own YYYY-MM-DD part names a
// real calendar date: Date.parse alone would accept 2026-02-30 by
// normalising it to 2026-03-02. validNight performs the same UTC
// round-trip check the nights use, on the literal date prefix.
function parsesToRealDate(value) {
  if (typeof value !== "string") return false;
  return validNight(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
}

// The text of one overnight row, shaped once so the panel renders only
// values: title falls back to "Untitled report", summary is null when blank,
// lines are the non-blank string lines capped at 12 after filtering, and
// reportedAt is the created_at string only when it parses to a real date.
// Malformed rows never throw.
export function overnightReportText(report) {
  const row = report && typeof report === "object" ? report : {};
  const title = typeof row.title === "string" && row.title.trim() !== "" ? row.title : "Untitled report";
  const summary = typeof row.summary === "string" && row.summary.trim() !== "" ? row.summary : null;
  const rawLines = row.details !== null && typeof row.details === "object" && Array.isArray(row.details.lines) ? row.details.lines : [];
  const lines = rawLines.filter(line => typeof line === "string" && line.trim() !== "").slice(0, 12);
  // Date.parse normalises some impossible calendar dates (2026-02-30 becomes
  // 2026-03-02), so parsesToRealDate checks the literal date prefix against
  // the same UTC round trip validNight uses before trusting the timestamp.
  const reportedAt = parsesToRealDate(row.created_at) ? row.created_at : null;
  return { title, summary, lines, reportedAt };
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
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  // An impossible day of that month is not a label: 2026-02-30 has none.
  const date = new Date(Date.UTC(Number(night.slice(0, 4)), month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return `${day} ${SHORT_MONTHS[month - 1]}`;
}
