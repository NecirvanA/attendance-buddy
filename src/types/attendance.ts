export type SessionType =
  | "Lecture"
  | "Seminar"
  | "Lab"
  | "Tutorial"
  | "Workshop"
  | "Other";

export type AttendanceStatus =
  | "pending"
  | "attended"
  | "caught_up"
  | "missed"
  | "cancelled";

export type GeofenceMode = "full_campus" | "teaching_core";

export interface LectureSession {
  id: string;
  uid: string;
  summary: string;
  moduleCode: string;
  moduleName: string;
  sessionType: SessionType;
  location: string;
  description: string;
  startIso: string;
  endIso: string;
  startMs: number;
  endMs: number;
}

export interface CampusVerificationMeta {
  zoneId: string;
  zoneName: string;
  distanceMeters?: number;
  pingAtMs: number;
  accuracyMeters?: number;
  simulated?: boolean;
}

export interface AttendanceRecord {
  sessionId: string;
  status: AttendanceStatus;
  updatedAtMs: number;
  verifiedCampus?: CampusVerificationMeta;
}

export interface CampusPing {
  id: string;
  timestampMs: number;
  isOnCampus: boolean;
  zoneId?: string;
  zoneName?: string;
  simulated?: boolean;
  /** Accepted only for older local backup files; never persisted to accounts. */
  lat?: number;
  lng?: number;
  accuracyMeters?: number;
  distanceMeters?: number;
}

export interface UserSettings {
  displayName: string;
  memberId: string;
  groupCode: string;
  targetPct: number;
  geofenceMode: GeofenceMode;
  autoCheckOnOpen: boolean;
  isDemoMode: boolean;
}

export type LeaderboardSort = "most_attended" | "highest_pct";

export interface LeaderboardEntry {
  memberId: string;
  displayName: string;
  groupCode: string;
  attendedCount: number;
  caughtUpCount: number;
  totalEligible: number;
  attendancePct: number;
  effectivePct: number;
  currentStreak: number;
  isDemo?: boolean;
  updatedAtMs: number;
}

export interface ModuleStats {
  moduleCode: string;
  moduleName: string;
  attendedCount: number;
  caughtUpCount: number;
  missedCount: number;
  pendingCount: number;
  cancelledCount: number;
  totalEligible: number;
  attendancePct: number | null;
  effectivePct: number | null;
  safeSkipsLeft: number;
  lecturesNeededForTarget: number;
}

export interface OverallStats {
  attendedCount: number;
  caughtUpCount: number;
  missedCount: number;
  pendingCount: number;
  cancelledCount: number;
  totalEligible: number;
  attendancePct: number | null;
  effectivePct: number | null;
  currentStreak: number;
  safeSkipsLeft: number;
  lecturesNeededForTarget: number;
}
