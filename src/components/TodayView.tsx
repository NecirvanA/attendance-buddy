"use client";

import { useRef } from "react";
import { CalendarPlus, Sparkles, Upload } from "lucide-react";
import {
  CampusCheckInCard,
  type GeoCheckPhase,
} from "@/components/CampusCheckInCard";
import { SessionCard } from "@/components/SessionCard";
import { getEffectiveSessionStatus } from "@/lib/stats";
import { formatLondonDate, getLondonDayKey } from "@/lib/warwick-calendar";
import type {
  AttendanceRecord,
  AttendanceStatus,
  CampusPing,
  GeofenceMode,
  LectureSession,
} from "@/types/attendance";

interface TodayViewProps {
  sessions: LectureSession[];
  records: Record<string, AttendanceRecord>;
  nowMs: number;
  trackingStartMs: number;
  geoPhase: GeoCheckPhase;
  geoMessage: string | null;
  lastPing: CampusPing | null;
  geofenceMode: GeofenceMode;
  isDemoMode: boolean;
  lastVerifiedCount: number;
  icsError: string | null;
  onVerifyCampus: () => void;
  onSimulateCampusPing: () => void;
  onSetStatus: (sessionId: string, status: AttendanceStatus) => void;
  onUploadIcsFile: (file: File) => void;
  onLoadDemo: () => void;
}

export function TodayView({
  sessions,
  records,
  nowMs,
  trackingStartMs,
  geoPhase,
  geoMessage,
  lastPing,
  geofenceMode,
  isDemoMode,
  lastVerifiedCount,
  icsError,
  onVerifyCampus,
  onSimulateCampusPing,
  onSetStatus,
  onUploadIcsFile,
  onLoadDemo,
}: TodayViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const todayKey = getLondonDayKey(nowMs);
  const todaySessions = sessions.filter(
    (s) => getLondonDayKey(s.startMs) === todayKey
  );

  const upcomingSessions = sessions
    .filter((s) => s.startMs > nowMs && getLondonDayKey(s.startMs) !== todayKey)
    .slice(0, 3);

  const attendedToday = todaySessions.filter(
    (s) => getEffectiveSessionStatus(s, records, nowMs) === "attended"
  ).length;

  return (
    <div className="space-y-4">
      <CampusCheckInCard
        phase={geoPhase}
        statusMessage={geoMessage}
        lastPing={lastPing}
        geofenceMode={geofenceMode}
        sessions={sessions}
        records={records}
        nowMs={nowMs}
        isDemoMode={isDemoMode}
        lastVerifiedCount={lastVerifiedCount}
        onVerifyCampus={onVerifyCampus}
        onSimulateCampusPing={onSimulateCampusPing}
      />

      {sessions.length === 0 ? (
        <section className="rounded-3xl border border-dashed border-white/15 bg-[#13121b] p-5 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-300">
            <CalendarPlus className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-base font-semibold text-white">
            Import Your Warwick Timetable
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            Download your <code className="text-violet-300">.ics</code> file from{" "}
            <span className="font-medium text-zinc-200">tabula.warwick.ac.uk</span>{" "}
            (Timetable → Export as iCal) and upload it here. Everything stays on
            your phone.
          </p>

          {icsError && (
            <p className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {icsError}
            </p>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".ics,text/calendar"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadIcsFile(file);
              e.target.value = "";
            }}
          />

          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-sm font-semibold text-zinc-950 transition active:scale-[0.98] hover:bg-zinc-200"
            >
              <Upload className="h-4 w-4" />
              Upload Tabula .ics File
            </button>

            <button
              type="button"
              onClick={onLoadDemo}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-semibold text-zinc-200 transition active:scale-[0.98] hover:bg-white/10"
            >
              <Sparkles className="h-4 w-4 text-violet-300" />
              Try Demo Warwick Timetable
            </button>
          </div>
        </section>
      ) : (
        <>
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-1">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Today · {formatLondonDate(nowMs)}
                </h2>
                <p className="text-xs text-zinc-400">
                  {todaySessions.length === 0
                    ? "No classes scheduled today"
                    : `${attendedToday}/${todaySessions.filter((s) => records[s.id]?.status !== "cancelled").length} attended today`}
                </p>
              </div>
              {isDemoMode && (
                <span className="rounded-full border border-amber-400/30 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-200">
                  Demo Schedule
                </span>
              )}
            </div>

            {todaySessions.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#13121b] p-4 text-center text-xs text-zinc-400">
                Enjoy the free day — check the Timetable tab for the rest of the
                week.
              </div>
            ) : (
              <div className="space-y-2.5">
                {todaySessions.map((session) => (
                  <SessionCard
                    key={session.id}
                    session={session}
                    record={records[session.id]}
                    nowMs={nowMs}
                    trackingStartMs={trackingStartMs}
                    onSetStatus={onSetStatus}
                  />
                ))}
              </div>
            )}
          </section>

          {upcomingSessions.length > 0 && (
            <section className="space-y-2.5 pt-1">
              <div className="px-1">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Coming Up Next
                </h2>
              </div>
              <div className="space-y-2.5">
                {upcomingSessions.map((session) => (
                  <div key={session.id} className="space-y-1">
                    <p className="px-1 text-[11px] font-medium text-zinc-400">
                      {formatLondonDate(session.startMs)}
                    </p>
                    <SessionCard
                      session={session}
                      record={records[session.id]}
                      nowMs={nowMs}
                      trackingStartMs={trackingStartMs}
                      onSetStatus={onSetStatus}
                    />
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
