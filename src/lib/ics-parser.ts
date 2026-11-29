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
