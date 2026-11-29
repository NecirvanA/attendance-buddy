"use client";

import {
  CheckCircle2,
  Compass,
  Loader2,
  MapPin,
  Navigation,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { isWithinAttendanceWindow } from "@/lib/campus-geofence";
import { formatLondonTime } from "@/lib/warwick-calendar";
import type {
  AttendanceRecord,
  CampusPing,
  GeofenceMode,
  LectureSession,
} from "@/types/attendance";

export type GeoCheckPhase =
  | "idle"
  | "checking"
  | "on_campus"
  | "off_campus"
  | "error";

interface CampusCheckInCardProps {
  phase: GeoCheckPhase;
  statusMessage: string | null;
  lastPing: CampusPing | null;
  geofenceMode: GeofenceMode;
  sessions: LectureSession[];
  records: Record<string, AttendanceRecord>;
  nowMs: number;
  isDemoMode: boolean;
  lastVerifiedCount: number;
  onVerifyCampus: () => void;
  onSimulateCampusPing: () => void;
}

export function CampusCheckInCard({
  phase,
  statusMessage,
  lastPing,
  geofenceMode,
  sessions,
  records,
  nowMs,
  isDemoMode,
  lastVerifiedCount,
  onVerifyCampus,
  onSimulateCampusPing,
}: CampusCheckInCardProps) {
  const activeWindowSessions = sessions.filter((s) =>
    isWithinAttendanceWindow(nowMs, s.startMs, s.endMs)
  );
  const unverifiedInWindow = activeWindowSessions.filter(
    (s) => records[s.id]?.status !== "attended" && records[s.id]?.status !== "cancelled"
  );

  const nextWindowSession = sessions.find(
    (s) =>
      s.startMs > nowMs &&
      !isWithinAttendanceWindow(nowMs, s.startMs, s.endMs) &&
      records[s.id]?.status !== "cancelled"
  );

  const nextWindowOpensInMin = nextWindowSession
    ? Math.max(1, Math.ceil((nextWindowSession.startMs - 2 * 60 * 60 * 1000 - nowMs) / 60000))
    : null;

  const isOnCampus = phase === "on_campus" || (phase === "idle" && lastPing?.isOnCampus);

  return (
    <section className="relative overflow-hidden rounded-3xl border border-violet-500/25 bg-gradient-to-br from-[#1b132b] via-[#13111f] to-[#0f131b] p-4 shadow-lg shadow-violet-950/20">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border ${
              phase === "checking"
                ? "border-violet-400/40 bg-violet-500/15 text-violet-300"
                : isOnCampus
                ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                : phase === "off_campus" || phase === "error"
                ? "border-amber-400/35 bg-amber-500/15 text-amber-300"
                : "border-white/10 bg-white/5 text-zinc-300"
            }`}
          >
            {phase === "checking" ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : isOnCampus ? (
              <ShieldCheck className="h-5 w-5" />
            ) : phase === "error" ? (
              <TriangleAlert className="h-5 w-5" />
            ) : (
              <MapPin className="h-5 w-5" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-semibold text-white">
                Campus Check-In
              </h2>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                {geofenceMode === "teaching_core" ? "Teaching Core" : "Full Campus"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-zinc-300">
              {statusMessage ??
                (lastPing
                  ? lastPing.isOnCampus
                    ? `Verified at ${lastPing.zoneName} (${formatLondonTime(lastPing.timestampMs)})`
                    : `Last check: ${lastPing.distanceMeters ?? "?"}m outside campus`
                  : "Open on campus up to 2h before or during a lecture to auto-mark attended.")}
            </p>
          </div>
        </div>
      </div>

      {/* Attendance check-in window live banner */}
      <div className="mt-3 rounded-2xl border border-white/10 bg-black/25 px-3 py-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-medium text-violet-200">
            <Compass className="h-3.5 w-3.5 text-violet-400" />
            Attendance Check-In Window
          </span>
          {lastVerifiedCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />+{lastVerifiedCount} auto-marked
            </span>
          )}
        </div>

        {activeWindowSessions.length > 0 ? (
          <p className="mt-1 text-zinc-300">
            <span className="font-semibold text-emerald-300">
              {activeWindowSessions.length} lecture
              {activeWindowSessions.length > 1 ? "s" : ""}
            </span>{" "}
            currently in your attendance check-in window
            {unverifiedInWindow.length > 0
              ? ` (${unverifiedInWindow.length} waiting for campus check).`
              : " — all verified!"}
          </p>
        ) : nextWindowSession && nextWindowOpensInMin !== null ? (
          <p className="mt-1 text-zinc-400">
            Next window opens in{" "}
            <span className="font-medium text-zinc-200">
              {nextWindowOpensInMin >= 60
                ? `${Math.floor(nextWindowOpensInMin / 60)}h ${nextWindowOpensInMin % 60}m`
                : `${nextWindowOpensInMin}m`}
            </span>{" "}
            for <span className="font-medium text-zinc-200">{nextWindowSession.moduleCode}</span>{" "}
            ({formatLondonTime(nextWindowSession.startMs)}).
          </p>
        ) : (
          <p className="mt-1 text-zinc-400">
            No lectures are currently eligible for campus check-in.
          </p>
        )}
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={onVerifyCampus}
          disabled={phase === "checking"}
          className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-violet-900/40 transition active:scale-[0.98] hover:bg-violet-500 disabled:opacity-60"
        >
          {phase === "checking" ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Checking Warwick GPS...
            </>
          ) : (
            <>
              <Navigation className="h-4 w-4" />
              Verify On Campus Now
            </>
          )}
        </button>

        {isDemoMode && (
          <button
            type="button"
            onClick={onSimulateCampusPing}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl border border-emerald-500/35 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-semibold text-emerald-200 transition active:scale-[0.98] hover:bg-emerald-500/25"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Demo: Ping Campus
          </button>
        )}
      </div>
    </section>
  );
}
