import type {
  AttendanceRecord,
  CampusPing,
  GeofenceMode,
  LectureSession,
} from "@/types/attendance";

export const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

export interface CampusZone {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
}

export const FULL_CAMPUS_ZONES: CampusZone[] = [
  {
    id: "main_campus",
    name: "Main Campus",
    lat: 52.3812,
    lng: -1.5615,
    radiusMeters: 950,
  },
  {
    id: "gibbet_hill",
    name: "Gibbet Hill Campus",
    lat: 52.3748,
    lng: -1.5506,
    radiusMeters: 550,
  },
  {
    id: "westwood",
    name: "Westwood Campus",
    lat: 52.3865,
    lng: -1.565,
    radiusMeters: 450,
  },
];

export const TEACHING_CORE_ZONES: CampusZone[] = [
  {
    id: "central_teaching_core",
    name: "Central Teaching Core",
    lat: 52.3834,
    lng: -1.5608,
    radiusMeters: 420,
  },
  {
    id: "gibbet_hill_core",
    name: "Gibbet Hill Teaching Core",
    lat: 52.3748,
    lng: -1.5506,
    radiusMeters: 350,
  },
];

export function getZonesForMode(mode: GeofenceMode): CampusZone[] {
  return mode === "teaching_core" ? TEACHING_CORE_ZONES : FULL_CAMPUS_ZONES;
}

export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export interface CampusCheckResult {
  isOnCampus: boolean;
  zoneId?: string;
  zoneName?: string;
  distanceMeters: number;
  nearestZoneName: string;
}

export function evaluateWarwickCampusLocation(
  lat: number,
  lng: number,
  mode: GeofenceMode = "full_campus"
): CampusCheckResult {
  const zones = getZonesForMode(mode);
  let bestMatch: { zone: CampusZone; dist: number } | null = null;
  let nearest: { zone: CampusZone; dist: number } | null = null;

  for (const zone of zones) {
    const dist = calculateDistanceMeters(lat, lng, zone.lat, zone.lng);
    if (!nearest || dist < nearest.dist) {
      nearest = { zone, dist };
    }
    if (dist <= zone.radiusMeters) {
      if (!bestMatch || dist < bestMatch.dist) {
        bestMatch = { zone, dist };
      }
    }
  }

  if (bestMatch) {
    return {
      isOnCampus: true,
      zoneId: bestMatch.zone.id,
      zoneName: bestMatch.zone.name,
      distanceMeters: bestMatch.dist,
      nearestZoneName: bestMatch.zone.name,
    };
  }

  return {
    isOnCampus: false,
    distanceMeters: nearest ? nearest.dist : 0,
    nearestZoneName: nearest ? nearest.zone.name : "Main Campus",
  };
}

/**
 * Strict check: a campus ping qualifies ONLY if it happened at or before
 * lecture start and strictly within 2 hours (<= 7,200,000 ms) before lecture start.
 */
export function isWithinTwoHoursBeforeLecture(
  pingTimeMs: number,
  lectureStartMs: number
): boolean {
  const leadMs = lectureStartMs - pingTimeMs;
  return leadMs >= 0 && leadMs <= TWO_HOURS_MS;
}

export function isWithinAttendanceWindow(
  pingTimeMs: number,
  lectureStartMs: number,
  lectureEndMs: number
): boolean {
  return (
    isWithinTwoHoursBeforeLecture(pingTimeMs, lectureStartMs) ||
    (pingTimeMs >= lectureStartMs && pingTimeMs < lectureEndMs)
  );
}

export function applyCampusPingToSessions(
  ping: CampusPing,
  sessions: LectureSession[],
  existingRecords: Record<string, AttendanceRecord>
): {
  updatedRecords: Record<string, AttendanceRecord>;
  newlyVerifiedSessionIds: string[];
} {
  if (!ping.isOnCampus) {
    return {
      updatedRecords: existingRecords,
      newlyVerifiedSessionIds: [],
    };
  }

  const nextRecords: Record<string, AttendanceRecord> = { ...existingRecords };
  const newlyVerifiedSessionIds: string[] = [];

  for (const session of sessions) {
    if (
      !isWithinAttendanceWindow(
        ping.timestampMs,
        session.startMs,
        session.endMs
      )
    ) {
      continue;
    }

    const existing = nextRecords[session.id];
    if (existing?.status === "cancelled") {
      continue;
    }

    // Do not overwrite an already verified attendance record unless it lacks campus proof
    if (existing?.status === "attended" && existing.verifiedCampus) {
      continue;
    }

    nextRecords[session.id] = {
      sessionId: session.id,
      status: "attended",
      updatedAtMs: ping.timestampMs,
      verifiedCampus: {
        zoneId: ping.zoneId ?? "main_campus",
        zoneName: ping.zoneName ?? "Main Campus",
        pingAtMs: ping.timestampMs,
        simulated: ping.simulated,
      },
    };
    newlyVerifiedSessionIds.push(session.id);
  }

  return {
    updatedRecords: nextRecords,
    newlyVerifiedSessionIds,
  };
}

export function applyAllCampusPings(
  pings: CampusPing[],
  sessions: LectureSession[],
  existingRecords: Record<string, AttendanceRecord>
): Record<string, AttendanceRecord> {
  let records = { ...existingRecords };
  const sortedPings = [...pings]
    .filter((p) => p.isOnCampus)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  for (const ping of sortedPings) {
    const res = applyCampusPingToSessions(ping, sessions, records);
    records = res.updatedRecords;
  }
  return records;
}
