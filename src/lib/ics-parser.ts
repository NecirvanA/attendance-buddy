import ICAL from "ical.js";
import type { LectureSession, SessionType } from "@/types/attendance";

const MODULE_CODE_REGEX = /\b([A-Z]{2,3}[0-9]{2,3}[A-Z0-9]?)\b/;

function inferSessionType(summary: string, description: string): SessionType {
  const haystack = `${summary} ${description}`.toLowerCase();
  if (/\b(lab|laboratory|practical)\b/.test(haystack)) return "Lab";
  if (/\bseminar\b/.test(haystack)) return "Seminar";
  if (/\btutorial\b/.test(haystack)) return "Tutorial";
  if (/\bworkshop\b/.test(haystack)) return "Workshop";
  if (/\blecture\b/.test(haystack)) return "Lecture";
  return "Lecture";
}

function cleanWarwickMetadata(
  summary: string,
  description: string
): {
  moduleCode: string;
  moduleName: string;
  sessionType: SessionType;
} {
  const sessionType = inferSessionType(summary, description);
  const codeMatch =
    summary.match(MODULE_CODE_REGEX) ?? description.match(MODULE_CODE_REGEX);
  const moduleCode = codeMatch ? codeMatch[1] : "OTHER";

  let cleaned = summary
    .replace(MODULE_CODE_REGEX, "")
    .replace(/\((lecture|seminar|lab|laboratory|practical|tutorial|workshop)\)/gi, "")
    .replace(/\[(lecture|seminar|lab|laboratory|practical|tutorial|workshop)\]/gi, "")
    .replace(/\b(lecture|seminar|lab|laboratory|practical|tutorial|workshop)\b/gi, "")
    .replace(/^[\s:\-|–—]+|[\s:\-|–—]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (!cleaned) {
    cleaned = moduleCode !== "OTHER" ? `${moduleCode} ${sessionType}` : summary.trim() || "Timetable Session";
  }

  return {
    moduleCode,
    moduleName: cleaned,
    sessionType,
  };
}

export function parseWarwickIcs(
  icsContent: string,
  anchorNowMs: number = Date.now()
): LectureSession[] {
  const trimmed = icsContent.trim();
  if (!trimmed) {
    throw new Error("The uploaded .ics file is empty.");
  }

  const jcalData = ICAL.parse(trimmed);
  const comp = new ICAL.Component(jcalData);

  // Register embedded VTIMEZONE definitions so local/UK DST times resolve accurately
  const vtimezones = comp.getAllSubcomponents("vtimezone");
  for (const tzComp of vtimezones) {
    const tzid = tzComp.getFirstPropertyValue("tzid");
    if (typeof tzid === "string" && tzid) {
      const tz = new ICAL.Timezone({
        component: tzComp,
        tzid,
      });
      ICAL.TimezoneService.register(tz, tzid);
    }
  }

  const vevents = comp.getAllSubcomponents("vevent");
  if (vevents.length === 0) {
    throw new Error("No calendar events found in this .ics file.");
  }

  const minWindowMs = anchorNowMs - 240 * 24 * 60 * 60 * 1000;
  const maxWindowMs = anchorNowMs + 240 * 24 * 60 * 60 * 1000;

  // Map recurrence overrides by uid + recurrenceId timestamp
  const overrideKeys = new Set<string>();
  const parsedEvents: ICAL.Event[] = [];

  for (const vevent of vevents) {
    const event = new ICAL.Event(vevent);
    parsedEvents.push(event);
    if (event.isRecurrenceException()) {
      const recId = event.recurrenceId?.toJSDate().getTime();
      if (recId) {
        overrideKeys.add(`${event.uid}__${recId}`);
      }
    }
  }

  const sessionsById = new Map<string, LectureSession>();

  for (const event of parsedEvents) {
    const statusProp = event.component.getFirstPropertyValue("status");
    if (typeof statusProp === "string" && statusProp.toUpperCase() === "CANCELLED") {
      continue;
    }

    const summary = (event.summary || "Lecture").trim();
    const description = (event.description || "").trim();
    const location = (event.location || "Campus TBA").trim();
    const uid = (event.uid || `${summary}-${event.startDate?.toString() ?? ""}`).trim();
    const meta = cleanWarwickMetadata(summary, description);

    if (event.isRecurring()) {
      const iterator = event.iterator();
      let nextTime = iterator.next();
      let safetyCount = 0;

      while (nextTime && safetyCount < 450) {
        safetyCount += 1;
        const details = event.getOccurrenceDetails(nextTime);
        const startMs = details.startDate.toJSDate().getTime();
        const endMs = details.endDate.toJSDate().getTime();

        if (startMs > maxWindowMs) {
          break;
        }

        const key = `${uid}__${startMs}`;
        if (startMs >= minWindowMs && !overrideKeys.has(key)) {
          sessionsById.set(key, {
            id: key,
            uid,
            summary,
            moduleCode: meta.moduleCode,
            moduleName: meta.moduleName,
            sessionType: meta.sessionType,
            location,
            description,
            startIso: new Date(startMs).toISOString(),
            endIso: new Date(endMs).toISOString(),
            startMs,
            endMs,
          });
        }

        nextTime = iterator.next();
      }
    } else if (event.startDate) {
      const startDate = event.startDate.toJSDate();
      const endDate = event.endDate
        ? event.endDate.toJSDate()
        : new Date(startDate.getTime() + 60 * 60 * 1000);

      const startMs = startDate.getTime();
      const endMs = Math.max(endDate.getTime(), startMs + 15 * 60 * 1000);
      const id = `${uid}__${startMs}`;

      sessionsById.set(id, {
        id,
        uid,
        summary,
        moduleCode: meta.moduleCode,
        moduleName: meta.moduleName,
        sessionType: meta.sessionType,
        location,
        description,
        startIso: new Date(startMs).toISOString(),
        endIso: new Date(endMs).toISOString(),
        startMs,
        endMs,
      });
    }
  }

  return Array.from(sessionsById.values()).sort((a, b) => a.startMs - b.startMs);
}

export function generateDemoWarwickTimetable(
  nowMs: number = Date.now()
): LectureSession[] {
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;

  // Round to nearest 5 minutes cleanly for realistic start times
  const base = new Date(nowMs);
  base.setSeconds(0, 0);
  const roundedNowMs = base.getTime();

  const makeSession = (
    idSuffix: string,
    moduleCode: string,
    moduleName: string,
    sessionType: SessionType,
    location: string,
    startMs: number,
    durationMins = 60
  ): LectureSession => {
    const endMs = startMs + durationMins * MINUTE;
    return {
      id: `demo-${idSuffix}__${startMs}`,
      uid: `demo-${idSuffix}`,
      summary: `${moduleCode} ${moduleName} (${sessionType})`,
      moduleCode,
      moduleName,
      sessionType,
      location,
      description: `University of Warwick ${sessionType} · ${moduleCode}`,
      startIso: new Date(startMs).toISOString(),
      endIso: new Date(endMs).toISOString(),
      startMs,
      endMs,
    };
  };

  // Start of today in local/London-like offset relative to now
  const startOfToday = new Date(roundedNowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const today0 = startOfToday.getTime();

  return [
    // Earlier this week (past sessions)
    makeSession(
      "cs118-mon",
      "CS118",
      "Programming for Computer Scientists",
      "Lecture",
      "OC1.05 (Oculus)",
      today0 - 3 * DAY + 10 * HOUR
    ),
    makeSession(
      "ma137-mon",
      "MA137",
      "Mathematical Analysis",
      "Lecture",
      "MS.01 (Zeeman)",
      today0 - 3 * DAY + 14 * HOUR
    ),
    makeSession(
      "cs126-tue",
      "CS126",
      "Design of Information Structures",
      "Lecture",
      "L3 (Science Concourse)",
      today0 - 2 * DAY + 11 * HOUR
    ),
    makeSession(
      "cs130-tue",
      "CS130",
      "Mathematics for Computer Scientists I",
      "Seminar",
      "CS0.03 (DCS)",
      today0 - 2 * DAY + 15 * HOUR
    ),
    makeSession(
      "cs118-wed",
      "CS118",
      "Programming for Computer Scientists",
      "Lab",
      "CS0.06 (DCS Lab)",
      today0 - 1 * DAY + 13 * HOUR,
      120
    ),
    makeSession(
      "st115-wed",
      "ST115",
      "Introduction to Probability",
      "Lecture",
      "PLT (Physics)",
      today0 - 1 * DAY + 16 * HOUR
    ),
    // Today: one past, one strictly within 2h window from NOW, one later (>2h from now)
    makeSession(
      "ma137-today-early",
      "MA137",
      "Mathematical Analysis",
      "Tutorial",
      "B3.02 (Zeeman)",
      roundedNowMs - 4 * HOUR
    ),
    makeSession(
      "cs118-today-window",
      "CS118",
      "Programming for Computer Scientists",
      "Lecture",
      "OC1.05 (Oculus)",
      roundedNowMs + 45 * MINUTE
    ),
    makeSession(
      "cs126-today-window2",
      "CS126",
      "Design of Information Structures",
      "Lecture",
      "MS.02 (Zeeman)",
      roundedNowMs + 105 * MINUTE
    ),
    makeSession(
      "st115-today-later",
      "ST115",
      "Introduction to Probability",
      "Lecture",
      "OC0.03 (Oculus)",
      roundedNowMs + 4 * HOUR
    ),
    // Tomorrow
    makeSession(
      "cs130-tmrw",
      "CS130",
      "Mathematics for Computer Scientists I",
      "Lecture",
      "L3 (Science Concourse)",
      today0 + 1 * DAY + 10 * HOUR
    ),
    makeSession(
      "ma137-tmrw",
      "MA137",
      "Mathematical Analysis",
      "Lecture",
      "MS.01 (Zeeman)",
      today0 + 1 * DAY + 12 * HOUR
    ),
  ].sort((a, b) => a.startMs - b.startMs);
}
