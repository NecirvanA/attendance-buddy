export interface WarwickTermInfo {
  academicYear: string;
  termName: string;
  termShort: string;
  weekNumber: number | null;
  isTeachingTerm: boolean;
  label: string;
}

interface TermWindow {
  academicYear: string;
  termName: string;
  termShort: string;
  startDate: string; // YYYY-MM-DD (Monday of Week 1)
  endDate: string;   // YYYY-MM-DD (Sunday/Saturday of Week 10)
  isTeachingTerm: boolean;
}

const WARWICK_TERM_WINDOWS: TermWindow[] = [
  // 2025/26 academic year
  {
    academicYear: "2025/26",
    termName: "Autumn Term",
    termShort: "Term 1",
    startDate: "2025-10-06",
    endDate: "2025-12-14",
    isTeachingTerm: true,
  },
  {
    academicYear: "2025/26",
    termName: "Spring Term",
    termShort: "Term 2",
    startDate: "2026-01-12",
    endDate: "2026-03-22",
    isTeachingTerm: true,
  },
  {
    academicYear: "2025/26",
    termName: "Summer Term",
    termShort: "Term 3",
    startDate: "2026-04-27",
    endDate: "2026-07-05",
    isTeachingTerm: true,
  },
  // 2026/27 academic year (official Warwick 10-week terms)
  {
    academicYear: "2026/27",
    termName: "Welcome Week",
    termShort: "Week 0",
    startDate: "2026-09-28",
    endDate: "2026-10-04",
    isTeachingTerm: false,
  },
  {
    academicYear: "2026/27",
    termName: "Autumn Term",
    termShort: "Term 1",
    startDate: "2026-10-05",
    endDate: "2026-12-13",
    isTeachingTerm: true,
  },
  {
    academicYear: "2026/27",
    termName: "Spring Term",
    termShort: "Term 2",
    startDate: "2027-01-11",
    endDate: "2027-03-21",
    isTeachingTerm: true,
  },
  {
    academicYear: "2026/27",
    termName: "Summer Term",
    termShort: "Term 3",
    startDate: "2027-04-26",
    endDate: "2027-07-04",
    isTeachingTerm: true,
  },
];

function toLondonYmd(date: Date): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(date);
}

function parseUtcYmdMs(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function getWarwickTermInfo(date: Date): WarwickTermInfo {
  const ymd = toLondonYmd(date);
  const dayMs = parseUtcYmdMs(ymd);

  for (const win of WARWICK_TERM_WINDOWS) {
    const startMs = parseUtcYmdMs(win.startDate);
    const endMs = parseUtcYmdMs(win.endDate);
    if (dayMs >= startMs && dayMs <= endMs) {
      if (!win.isTeachingTerm) {
        return {
          academicYear: win.academicYear,
          termName: win.termName,
          termShort: win.termShort,
          weekNumber: 0,
          isTeachingTerm: false,
          label: `${win.termName}`,
        };
      }
      const diffDays = Math.floor((dayMs - startMs) / (24 * 60 * 60 * 1000));
      const weekNumber = Math.floor(diffDays / 7) + 1;
      return {
        academicYear: win.academicYear,
        termName: win.termName,
        termShort: win.termShort,
        weekNumber,
        isTeachingTerm: true,
        label: `${win.termShort} · Week ${weekNumber}`,
      };
    }
  }

  // Vacation / inter-term period
  const month = Number(ymd.slice(5, 7));
  const year = Number(ymd.slice(0, 4));
  const academicYear = month >= 9 ? `${year}/${String((year + 1) % 100).padStart(2, "0")}` : `${year - 1}/${String(year % 100).padStart(2, "0")}`;

  return {
    academicYear,
    termName: "Vacation",
    termShort: "Break",
    weekNumber: null,
    isTeachingTerm: false,
    label: "Vacation / Non-Term",
  };
}

export function formatLondonDate(dateOrMs: Date | number): string {
  const date = typeof dateOrMs === "number" ? new Date(dateOrMs) : dateOrMs;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(date);
}

export function formatLondonTime(dateOrMs: Date | number): string {
  const date = typeof dateOrMs === "number" ? new Date(dateOrMs) : dateOrMs;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function getLondonDayKey(dateOrMs: Date | number): string {
  const date = typeof dateOrMs === "number" ? new Date(dateOrMs) : dateOrMs;
  return toLondonYmd(date);
}

export function getMondayOfLondonWeek(dateOrMs: Date | number): Date {
  const date = typeof dateOrMs === "number" ? new Date(dateOrMs) : dateOrMs;
  const ymd = toLondonYmd(date);
  const utcDate = new Date(parseUtcYmdMs(ymd));
  const day = utcDate.getUTCDay(); // 0=Sun, 1=Mon
  const diffToMonday = day === 0 ? -6 : 1 - day;
  utcDate.setUTCDate(utcDate.getUTCDate() + diffToMonday);
  return utcDate;
}
