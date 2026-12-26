export type OvernightReportRow = { night: string; kind: string };

export declare function overnightReports<T extends OvernightReportRow>(
  reports: readonly T[] | null | undefined,
): { latestNight: string | null; tonight: T[] };

export declare function todaysCalendar<T>(
  reports: T[] | null | undefined,
  copenhagenDate: string,
): T | null;

export declare function calendarFetchTime(report: { created_at?: unknown } | null | undefined): string | null;

export type CalendarReportRow = { details?: { lines?: unknown } | null; summary?: unknown } | null | undefined;

export declare function calendarText(report: CalendarReportRow): string[];

export declare function calendarCellLabel(report: CalendarReportRow): string;

export declare function calendarTitleText(report: { title?: unknown } | null | undefined): string | null;
export type OvernightReportTextInput = { title?: unknown; summary?: unknown; details?: { lines?: unknown } | null; created_at?: unknown } | null | undefined;
export type OvernightReportText = { title: string; summary: string | null; lines: string[]; reportedAt: string | null };

export declare function overnightReportText(report: OvernightReportTextInput): OvernightReportText;


export declare function reportCountText(count: number): string;

export declare function nightLabel(night: string): string;