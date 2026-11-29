"use client";

import {
  Loader2,
  MapPin,
  Navigation,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { formatLondonTime } from "@/lib/warwick-calendar";
import type { CampusPing, GeofenceMode } from "@/types/attendance";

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
  onVerifyCampus: () => void;
}

export function CampusCheckInCard({
  phase,
  statusMessage,
  lastPing,
  geofenceMode,
  onVerifyCampus,
}: CampusCheckInCardProps) {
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
                  : "Check your campus location.")}
            </p>
          </div>
        </div>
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
      </div>
    </section>
  );
}
