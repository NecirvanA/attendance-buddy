import type {
  AttendanceRecord,
  CampusPing,
  LectureSession,
  UserSettings,
} from "@/types/attendance";

export interface StoredAppState {
  version: 2;
  sessions: LectureSession[];
  records: Record<string, AttendanceRecord>;
  pings: CampusPing[];
  settings: UserSettings;
  /** When the user first opened the app; earlier lectures don't count. */
  trackingStartMs: number;
  lastIcsFileName?: string;
  lastIcsUploadedAtMs?: number;
}

const STORAGE_KEY = "warwick_attendance_buddy_v1";
const CURRENT_VERSION = 2;

export function clearLegacyAppState(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // The old local-only cache is not used by signed-in accounts.
  }
}

// v1 allowed marking "attended" manually; v2 only accepts campus-verified
// check-ins, so unverified "attended" marks from v1 are dropped.
export function migrateRecordsToV2(
  records: Record<string, AttendanceRecord>
): Record<string, AttendanceRecord> {
  return Object.fromEntries(
    Object.entries(records).filter(
      ([, record]) => record.status !== "attended" || record.verifiedCampus
    )
  );
}

export function generateMemberId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `w-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `w-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

export function createDefaultSettings(memberId: string = ""): UserSettings {
  return {
    displayName: "You",
    memberId,
    groupCode: "WARWICK",
    targetPct: 80,
    geofenceMode: "full_campus",
    autoCheckOnOpen: true,
  };
}

// trackingStartMs defaults to 0 so this can run during server prerender
// (Next.js forbids Date.now() there); client callers pass Date.now().
export function createDefaultAppState(
  memberId: string = "",
  trackingStartMs: number = 0
): StoredAppState {
  return {
    version: CURRENT_VERSION,
    sessions: [],
    records: {},
    pings: [],
    settings: createDefaultSettings(memberId),
    trackingStartMs,
  };
}

export function loadAppState(): StoredAppState {
  if (typeof window === "undefined") {
    return createDefaultAppState();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createDefaultAppState(generateMemberId(), Date.now());
      saveAppState(initial);
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<Omit<StoredAppState, "version">> & {
      version?: number;
    };
    const defaults = createDefaultSettings(generateMemberId());
    const rawRecords =
      parsed.records && typeof parsed.records === "object" ? parsed.records : {};
    const needsMigration = (parsed.version ?? 1) < CURRENT_VERSION;
    const state: StoredAppState = {
      version: CURRENT_VERSION,
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      records: needsMigration ? migrateRecordsToV2(rawRecords) : rawRecords,
      pings: Array.isArray(parsed.pings) ? parsed.pings.slice(-150) : [],
      settings: {
        ...defaults,
        ...(parsed.settings ?? {}),
        memberId: parsed.settings?.memberId || defaults.memberId,
        groupCode: parsed.settings?.groupCode || defaults.groupCode,
      },
      trackingStartMs:
        typeof parsed.trackingStartMs === "number"
          ? parsed.trackingStartMs
          : Date.now(),
      lastIcsFileName: parsed.lastIcsFileName,
      lastIcsUploadedAtMs: parsed.lastIcsUploadedAtMs,
    };
    if (needsMigration) saveAppState(state);
    return state;
  } catch {
    return createDefaultAppState(generateMemberId(), Date.now());
  }
}

export function saveAppState(state: StoredAppState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
