"use client";

import { useMemo, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { SessionCard } from "@/components/SessionCard";
import {
  formatLondonDate,
  getLondonDayKey,
  getMondayOfLondonWeek,
  getWarwickTermInfo,
} from "@/lib/warwick-calendar";
import type {
  AttendanceRecord,
  AttendanceStatus,
  LectureSession,
} from "@/types/attendance";

interface TimetableViewProps {
  sessions: LectureSession[];
  records: Record<string, AttendanceRecord>;
  nowMs: number;
  trackingStartMs: number;
  onSetStatus: (sessionId: string, status: AttendanceStatus) => void;
}

export function TimetableView({
  sessions,
  records,
  nowMs,
  trackingStartMs,
  onSetStatus,
}: TimetableViewProps) {
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedModule, setSelectedModule] = useState<string>("ALL");

  const moduleCodes = useMemo(() => {
    const set = new Set<string>();
    for (const s of sessions) set.add(s.moduleCode);
    return Array.from(set).sort();
  }, [sessions]);

  const weekStartMs = useMemo(() => {
    const mon = getMondayOfLondonWeek(nowMs);
    mon.setUTCDate(mon.getUTCDate() + weekOffset * 7);
    return mon.getTime();
  }, [nowMs, weekOffset]);

  const weekEndMs = weekStartMs + 7 * 24 * 60 * 60 * 1000;
  const termInfo = getWarwickTermInfo(new Date(weekStartMs + 12 * 60 * 60 * 1000));

  const weekSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (s.startMs < weekStartMs || s.startMs >= weekEndMs) return false;
      if (selectedModule !== "ALL" && s.moduleCode !== selectedModule) {
        return false;
      }
      return true;
    });
  }, [sessions, weekStartMs, weekEndMs, selectedModule]);

  const groupedDays = useMemo(() => {
    const map = new Map<string, LectureSession[]>();
    for (const s of weekSessions) {
      const key = getLondonDayKey(s.startMs);
      const list = map.get(key) ?? [];
      list.push(s);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [weekSessions]);

  if (sessions.length === 0) {
    return (
      <div className="rounded-3xl border border-white/10 bg-[#13121b] p-6 text-center">
        <Calendar className="mx-auto h-8 w-8 text-zinc-500" />
        <h2 className="mt-3 text-sm font-semibold text-white">
          No timetable loaded
        </h2>
        <p className="mt-1 text-xs text-zinc-400">
          Upload your Tabula <code className="text-violet-300">.ics</code> file in
          Today or Settings to browse your weekly schedule.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Week navigator */}
      <div className="rounded-3xl border border-white/10 bg-[#13121b] p-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            aria-label="Previous week"
            onClick={() => setWeekOffset((w) => w - 1)}
            className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-zinc-200 transition active:scale-95 hover:bg-white/10"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => setWeekOffset(0)}
            className="flex-1 text-center"
          >
            <p className="text-xs font-semibold text-violet-300">
              {termInfo.label}
            </p>
            <p className="text-sm font-semibold text-white">
              Week of {formatLondonDate(weekStartMs + 12 * 60 * 60 * 1000)}
            </p>
          </button>

          <button
            type="button"
            aria-label="Next week"
            onClick={() => setWeekOffset((w) => w + 1)}
            className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-zinc-200 transition active:scale-95 hover:bg-white/10"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        {weekOffset !== 0 && (
          <div className="mt-2 flex justify-center">
            <button
              type="button"
              onClick={() => setWeekOffset(0)}
              className="rounded-full bg-violet-500/20 px-3 py-1 text-[11px] font-semibold text-violet-200"
            >
              Jump to This Week
            </button>
          </div>
        )}
      </div>

      {/* Module filter chips */}
      {moduleCodes.length > 1 && (
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedModule("ALL")}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
              selectedModule === "ALL"
                ? "border-violet-400/50 bg-violet-600 text-white"
                : "border-white/10 bg-white/5 text-zinc-300"
            }`}
          >
            All Modules
          </button>
          {moduleCodes.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setSelectedModule(code)}
              className={`shrink-0 rounded-full border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                selectedModule === code
                  ? "border-violet-400/50 bg-violet-600 text-white"
                  : "border-white/10 bg-white/5 text-zinc-300"
              }`}
            >
              {code}
            </button>
          ))}
        </div>
      )}

      {/* Day groups */}
      {groupedDays.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#13121b] p-5 text-center text-xs text-zinc-400">
          No classes scheduled in this week
          {selectedModule !== "ALL" ? ` for ${selectedModule}` : ""}.
        </div>
      ) : (
        <div className="space-y-4">
          {groupedDays.map(([dayKey, daySessions]) => (
            <section key={dayKey} className="space-y-2">
              <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                {formatLondonDate(daySessions[0].startMs)}
              </h3>
              <div className="space-y-2.5">
                {daySessions.map((session) => (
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
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
