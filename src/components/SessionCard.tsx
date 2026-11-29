"use client";

import {
  Ban,
  CheckCircle2,
  Clock,
  MapPin,
  PlayCircle,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { isWithinTwoHoursBeforeLecture } from "@/lib/campus-geofence";
import { getEffectiveSessionStatus } from "@/lib/stats";
import { formatLondonTime } from "@/lib/warwick-calendar";
import type {
  AttendanceRecord,
  AttendanceStatus,
  LectureSession,
} from "@/types/attendance";

interface SessionCardProps {
  session: LectureSession;
  record?: AttendanceRecord;
  nowMs: number;
  trackingStartMs?: number;
  onSetStatus: (sessionId: string, status: AttendanceStatus) => void;
}

const UNTRACKED_BADGE = {
  label: "Not tracked",
  className: "border-white/10 bg-transparent text-zinc-500",
};

const STATUS_BADGE: Record<
  AttendanceStatus,
  { label: string; className: string }
> = {
  attended: {
    label: "Attended",
    className: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
  },
  caught_up: {
    label: "Echo360",
    className: "border-amber-500/30 bg-amber-500/15 text-amber-300",
  },
  missed: {
    label: "Missed",
    className: "border-rose-500/30 bg-rose-500/15 text-rose-300",
  },
  cancelled: {
    label: "Cancelled",
    className: "border-zinc-500/30 bg-zinc-500/15 text-zinc-400",
  },
  pending: {
    label: "Upcoming",
    className: "border-white/15 bg-white/5 text-zinc-300",
  },
};

export function SessionCard({
  session,
  record,
  nowMs,
  trackingStartMs = 0,
  onSetStatus,
}: SessionCardProps) {
  const isUntracked = !record && session.startMs < trackingStartMs;
  const effectiveStatus = getEffectiveSessionStatus(
    session,
    record ? { [session.id]: record } : {},
    nowMs
  );
  const inTwoHourWindow = isWithinTwoHoursBeforeLecture(nowMs, session.startMs);
  const minsUntilStart = Math.ceil((session.startMs - nowMs) / 60000);
  const isOngoing = nowMs >= session.startMs && nowMs < session.endMs;
  const badge = isUntracked ? UNTRACKED_BADGE : STATUS_BADGE[effectiveStatus];

  const handleTapStatus = (target: AttendanceStatus) => {
    // Tapping active manual status resets back to pending (auto)
    if (record?.status === target) {
      onSetStatus(session.id, "pending");
      return;
    }
    onSetStatus(session.id, target);
  };

  return (
    <article
      className={`rounded-2xl border p-3.5 transition ${
        effectiveStatus === "cancelled"
          ? "border-white/5 bg-white/[0.02] opacity-65"
          : inTwoHourWindow
          ? "border-violet-500/40 bg-[#181326]"
          : "border-white/10 bg-[#13121b]"
      }`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-lg bg-violet-500/20 px-2 py-0.5 font-mono text-xs font-semibold text-violet-200">
              {session.moduleCode}
            </span>
            <span className="rounded-lg bg-white/8 px-2 py-0.5 text-[11px] font-medium text-zinc-300">
              {session.sessionType}
            </span>
            {inTwoHourWindow && effectiveStatus !== "cancelled" && (
              <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/25 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                <Clock className="h-2.5 w-2.5" />
                {minsUntilStart <= 0 ? "Starting now" : `2h window · in ${minsUntilStart}m`}
              </span>
            )}
            {isOngoing && effectiveStatus !== "cancelled" && (
              <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                Live now
              </span>
            )}
          </div>

          <h3 className="mt-1.5 truncate text-sm font-semibold text-white">
            {session.moduleName}
          </h3>

          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1 font-medium text-zinc-300">
              <Clock className="h-3.5 w-3.5 text-zinc-500" />
              {formatLondonTime(session.startMs)} – {formatLondonTime(session.endMs)}
            </span>
            <span className="inline-flex items-center gap-1 truncate">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              <span className="truncate">{session.location}</span>
            </span>
          </div>

          {record?.verifiedCampus && effectiveStatus === "attended" && (
            <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300/90">
              <ShieldCheck className="h-3.5 w-3.5" />
              Verified at {record.verifiedCampus.zoneName} ·{" "}
              {formatLondonTime(record.verifiedCampus.pingAtMs)}
              {record.verifiedCampus.simulated ? " (Demo)" : ""}
            </p>
          )}
        </div>

        <span
          className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${badge.className}`}
        >
          {badge.label}
        </span>
      </div>

      {/* Quick status controls */}
      <div className="mt-3 grid grid-cols-4 gap-1.5">
        <button
          type="button"
          onClick={() => handleTapStatus("attended")}
          className={`flex min-h-[38px] items-center justify-center gap-1 rounded-xl border text-[11px] font-semibold transition active:scale-[0.97] ${
            effectiveStatus === "attended"
              ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
              : "border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>Attended</span>
        </button>

        <button
          type="button"
          onClick={() => handleTapStatus("caught_up")}
          className={`flex min-h-[38px] items-center justify-center gap-1 rounded-xl border text-[11px] font-semibold transition active:scale-[0.97] ${
            effectiveStatus === "caught_up"
              ? "border-amber-400/50 bg-amber-500/20 text-amber-200"
              : "border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
          }`}
        >
          <PlayCircle className="h-3.5 w-3.5" />
          <span>Echo360</span>
        </button>

        <button
          type="button"
          onClick={() => handleTapStatus("missed")}
          className={`flex min-h-[38px] items-center justify-center gap-1 rounded-xl border text-[11px] font-semibold transition active:scale-[0.97] ${
            effectiveStatus === "missed"
              ? "border-rose-400/50 bg-rose-500/20 text-rose-200"
              : "border-white/10 bg-white/[0.04] text-zinc-300 hover:bg-white/10"
          }`}
        >
          <XCircle className="h-3.5 w-3.5" />
          <span>Missed</span>
        </button>

        <button
          type="button"
          onClick={() => handleTapStatus("cancelled")}
          className={`flex min-h-[38px] items-center justify-center gap-1 rounded-xl border text-[11px] font-semibold transition active:scale-[0.97] ${
            effectiveStatus === "cancelled"
              ? "border-zinc-400/50 bg-zinc-500/25 text-zinc-200"
              : "border-white/10 bg-white/[0.04] text-zinc-400 hover:bg-white/10"
          }`}
        >
          <Ban className="h-3.5 w-3.5" />
          <span>Cancel</span>
        </button>
      </div>
    </article>
  );
}
