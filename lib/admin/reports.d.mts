export type OvernightReportRow = { night: string; kind: string };

export declare function overnightReports<T extends OvernightReportRow>(
  reports: readonly T[] | null | undefined,
): { latestNight: string | null; tonight: T[] };

export declare function todaysCalendar<T>(
  reports: T[] | null | undefined,
  copenhagenDate: string,
): T | null;

export declare function calendarFetchTime(report: { created_at?: unknown } | null | undefined): string | null;

export declare function calendarCellLabel(report: { details?: { lines?: unknown }; summary?: unknown } | null | undefined): string;

export declare function calendarTitleText(report: { title?: unknown } | null | undefined): string | null;

export declare function reportCountText(count: number): string;

export declare function nightLabel(night: string): string;