"use client";

import { useState } from "react";
import {
  Award,
  CalendarDays,
  Check,
  Copy,
  Flame,
  Globe2,
  PlayCircle,
  RefreshCw,
  Share2,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import {
  getEffectiveSessionStatus,
  getLeaderboardRanks,
  sortLeaderboardEntries,
} from "@/lib/stats";
import { formatLondonDate, formatLondonTime } from "@/lib/warwick-calendar";
import type {
  AttendanceRecord,
  AttendanceStatus,
  LeaderboardEntry,
  LeaderboardSort,
  LectureSession,
  ModuleStats,
  OverallStats,
  UserSettings,
} from "@/types/attendance";

interface LeaderboardViewProps {
  settings: UserSettings;
  isSpecialAccount: boolean;
  overall: OverallStats;
  modules: ModuleStats[];
  sessions: LectureSession[];
  records: Record<string, AttendanceRecord>;
  nowMs: number;
  entries: LeaderboardEntry[];
  globalEntries: LeaderboardEntry[];
  sortBy: LeaderboardSort;
  isSyncing: boolean;
  syncError: string | null;
  onChangeSort: (sort: LeaderboardSort) => void;
  onRefreshLeaderboard: () => void;
  onUpdateSquad: (displayName: string, groupCode: string) => void;
  onSetStatus: (sessionId: string, status: AttendanceStatus) => void;
}

export function LeaderboardView({
  settings,
  isSpecialAccount,
  overall,
  modules,
  sessions,
  records,
  nowMs,
  entries,
  globalEntries,
  sortBy,
  isSyncing,
  syncError,
  onChangeSort,
  onRefreshLeaderboard,
  onUpdateSquad,
  onSetStatus,
}: LeaderboardViewProps) {
  const [subTab, setSubTab] = useState<
    "leaderboard" | "global" | "modules"
  >("leaderboard");
  const [editingSquad, setEditingSquad] = useState(false);
  const [draftName, setDraftName] = useState(settings.displayName);
  const [draftGroup, setDraftGroup] = useState(settings.groupCode);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const missedQueue = sessions.filter(
    (s) => getEffectiveSessionStatus(s, records, nowMs) === "missed"
  );

  // Merge user's local live entry if offline or unsynced.
  const mergedEntries = (() => {
    const byId = new Map<string, LeaderboardEntry>();
    for (const e of entries) {
      byId.set(e.memberId, e);
    }

    // Ensure "You" are always visible cleanly with up-to-the-second local stats
    byId.set(settings.memberId, {
      memberId: settings.memberId,
      displayName: settings.displayName || "You",
      groupCode: settings.groupCode,
      attendedCount: overall.attendedCount,
      caughtUpCount: overall.caughtUpCount,
      totalEligible: overall.totalEligible,
      attendancePct: overall.attendancePct ?? 0,
      effectivePct: overall.effectivePct ?? 0,
      currentStreak: overall.currentStreak,
      updatedAtMs: nowMs,
    });

    return sortLeaderboardEntries(Array.from(byId.values()), sortBy);
  })();
  const mergedRanks = getLeaderboardRanks(mergedEntries, sortBy);
  const globalEntriesSorted = sortLeaderboardEntries(globalEntries, sortBy);
  const globalRanks = getLeaderboardRanks(globalEntriesSorted, sortBy);

  const myRank = mergedRanks.get(settings.memberId) ?? 0;
  const globalRank = globalRanks.get(settings.memberId) ?? 0;

  const handleCopyInvite = async () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/?join=${encodeURIComponent(
      settings.groupCode
    )}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      // Fallback: ignore if clipboard blocked
    }
  };

  const usernameColor = (
    entry: LeaderboardEntry,
    rank: number,
    isMe: boolean
  ) => {
    if (isMe && isSpecialAccount) return "text-fuchsia-300";
    if (rank === 1) return "text-amber-300";
    if (rank === 2) return "text-slate-200";
    if (rank === 3) return "text-orange-300";
    if (entry.currentStreak >= 7) return "text-orange-300";
    if ((entry.daysAttended ?? 0) >= 10) return "text-cyan-300";
    if (entry.attendedCount >= 25) return "text-emerald-300";
    return "text-white";
  };

  const achievements = (entry: LeaderboardEntry) => (
    <span className="inline-flex items-center gap-1.5">
      {entry.currentStreak >= 3 && (
        <span
          className={`inline-flex items-center gap-0.5 ${
            entry.currentStreak >= 7 ? "text-orange-300" : "text-amber-300"
          }`}
          title={`${entry.currentStreak} lecture streak`}
          aria-label={`${entry.currentStreak} lecture streak`}
        >
          <Flame className="h-3 w-3" />
          {entry.currentStreak}
        </span>
      )}
      <span
        className={`inline-flex items-center gap-0.5 ${
          (entry.daysAttended ?? 0) >= 10 ? "text-cyan-300" : "text-zinc-400"
        }`}
        title={`${entry.daysAttended ?? 0} days attended`}
        aria-label={`${entry.daysAttended ?? 0} days attended`}
      >
        <CalendarDays className="h-3 w-3" />
        {entry.daysAttended ?? 0}
      </span>
      {entry.attendedCount >= 25 && (
        <span
          className="inline-flex items-center text-emerald-300"
          title={`${entry.attendedCount} lectures attended`}
          aria-label={`${entry.attendedCount} lectures attended`}
        >
          <Award className="h-3 w-3" />
        </span>
      )}
    </span>
  );

  return (
    <div className="space-y-4">
      {/* Top Sub-Tab Switcher */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-white/10 bg-[#13121b] p-1">
        <button
          type="button"
          onClick={() => setSubTab("leaderboard")}
          className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition ${
            subTab === "leaderboard"
              ? "bg-violet-600 text-white shadow"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <Trophy className="h-3.5 w-3.5" />
          Friends
        </button>
        <button
          type="button"
          onClick={() => setSubTab("global")}
          className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition ${
            subTab === "global"
              ? "bg-violet-600 text-white shadow"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <Globe2 className="h-3.5 w-3.5" />
          Global
        </button>
        <button
          type="button"
          onClick={() => setSubTab("modules")}
          className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition ${
            subTab === "modules"
              ? "bg-violet-600 text-white shadow"
              : "text-zinc-400 hover:text-zinc-200"
          }`}
        >
          <Award className="h-3.5 w-3.5" />
          Modules ({modules.length})
        </button>
      </div>

      {subTab === "leaderboard" ? (
        <div className="space-y-3.5">
          {/* Squad Header Card */}
          <section className="rounded-3xl border border-white/10 bg-[#13121b] p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/20 px-2.5 py-0.5 font-mono text-xs font-semibold text-violet-200">
                    <Users className="h-3 w-3" />
                    {settings.groupCode}
                  </span>
                  {myRank > 0 && (
                    <span className="text-xs font-medium text-zinc-400">
                      Your rank:{" "}
                      <span className="font-semibold text-white">#{myRank}</span>
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-zinc-400">
                  Competing as{" "}
                  <span className="font-semibold text-zinc-200">
                    {settings.displayName}
                  </span>{" "}
                  · {overall.attendedCount}/{overall.totalEligible} lectures (
                  {overall.attendancePct ?? 0}%)
                </p>
              </div>

              <button
                type="button"
                onClick={onRefreshLeaderboard}
                disabled={isSyncing}
                aria-label="Refresh leaderboard"
                className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-zinc-200 transition active:scale-95 hover:bg-white/10 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${isSyncing ? "animate-spin" : ""}`}
                />
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopyInvite}
                className="flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-zinc-200 transition active:scale-[0.98] hover:bg-white/10"
              >
                {copiedInvite ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Invite Link Copied!
                  </>
                ) : (
                  <>
                    <Share2 className="h-3.5 w-3.5" />
                    Invite Friends
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setDraftName(settings.displayName);
                  setDraftGroup(settings.groupCode);
                  setEditingSquad((v) => !v);
                }}
                className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-zinc-200 transition active:scale-[0.98] hover:bg-white/10"
              >
                <Copy className="h-3.5 w-3.5" />
                {editingSquad ? "Close" : "Name / Squad"}
              </button>
            </div>

            {editingSquad && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onUpdateSquad(draftName, draftGroup);
                  setEditingSquad(false);
                }}
                className="mt-3 space-y-2 rounded-2xl border border-white/10 bg-black/25 p-3"
              >
                <div>
                  <label className="block text-[11px] font-medium text-zinc-400">
                    Your Display Name
                  </label>
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    maxLength={32}
                    placeholder="e.g. Alex"
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#0e0d15] px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-400">
                    Squad / Friend Group Code
                  </label>
                  <input
                    type="text"
                    value={draftGroup}
                    onChange={(e) => setDraftGroup(e.target.value.toUpperCase())}
                    maxLength={24}
                    placeholder="e.g. CS-SQUAD or WARWICK"
                    className="mt-1 w-full rounded-xl border border-white/15 bg-[#0e0d15] px-3 py-2 font-mono text-sm uppercase text-white outline-none focus:border-violet-400"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[40px] w-full rounded-xl bg-violet-600 text-xs font-semibold text-white transition hover:bg-violet-500"
                >
                  Save & Sync Squad
                </button>
              </form>
            )}

            {syncError && (
              <p className="mt-2 text-[11px] text-amber-300">{syncError}</p>
            )}
          </section>

          {/* Leaderboard Metric Switcher: Most Attended vs Highest % */}
          <div className="flex items-center justify-between gap-2">
            <div className="grid flex-1 grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-[#13121b] p-1">
              <button
                type="button"
                onClick={() => onChangeSort("most_attended")}
                className={`min-h-[38px] rounded-xl px-2 text-xs font-semibold transition ${
                  sortBy === "most_attended"
                    ? "bg-emerald-500/20 text-emerald-200 border border-emerald-500/35"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Most Lectures
              </button>
              <button
                type="button"
                onClick={() => onChangeSort("highest_pct")}
                className={`min-h-[38px] rounded-xl px-2 text-xs font-semibold transition ${
                  sortBy === "highest_pct"
                    ? "bg-emerald-500/20 text-emerald-200 border border-emerald-500/35"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Highest %
              </button>
            </div>
          </div>

          {/* Ranked List */}
          <div className="space-y-2">
            {mergedEntries.map((entry) => {
              const rank = mergedRanks.get(entry.memberId) ?? 0;
              const isMe = entry.memberId === settings.memberId;
              const medalStyle =
                rank === 1
                  ? "border-amber-400/50 bg-amber-500/20 text-amber-200"
                  : rank === 2
                  ? "border-zinc-300/40 bg-zinc-300/15 text-zinc-200"
                  : rank === 3
                  ? "border-orange-400/40 bg-orange-500/15 text-orange-200"
                  : "border-white/10 bg-white/5 text-zinc-400";

              return (
                <div
                  key={entry.memberId}
                  className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 ${
                    isMe
                      ? "border-violet-500/45 bg-violet-950/35"
                      : "border-white/10 bg-[#13121b]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border font-mono text-xs font-bold ${medalStyle}`}
                    >
                      #{rank}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p
                          className={`truncate text-sm font-semibold ${usernameColor(
                            entry,
                            rank,
                            isMe
                          )}`}
                        >
                          {entry.displayName}
                        </p>
                        {isMe && isSpecialAccount && (
                          <span
                            className="text-fuchsia-300"
                            aria-label="Special account"
                            title="Special account"
                          >
                            <Sparkles className="h-3.5 w-3.5 shrink-0" />
                          </span>
                        )}
                        {isMe && (
                          <span className="rounded-full bg-violet-500/30 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                            You
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-400">
                        <span>
                          {entry.attendedCount}/{entry.totalEligible} attended
                        </span>
                        {achievements(entry)}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    {sortBy === "most_attended" ? (
                      <>
                        <p className="text-base font-bold text-emerald-300">
                          {entry.attendedCount}
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          {entry.totalEligible > 0
                            ? `${entry.attendancePct.toFixed(1)}%`
                            : "0%"}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="text-base font-bold text-emerald-300">
                          {entry.totalEligible > 0
                            ? `${entry.attendancePct.toFixed(1)}%`
                            : "—"}
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          {entry.attendedCount} lectures
                        </p>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : subTab === "global" ? (
        <div className="space-y-3">
          <section className="rounded-3xl border border-white/10 bg-[#13121b] p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                  <Globe2 className="h-4 w-4 text-violet-300" />
                  Global Leaderboard
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Usernames and attendance stats are visible to everyone here.
                </p>
                <p className="mt-2 text-xs text-zinc-400">
                  {globalEntriesSorted.length} participant
                  {globalEntriesSorted.length === 1 ? "" : "s"}
                  {globalRank > 0 && ` · Your rank: #${globalRank}`}
                </p>
              </div>
              <button
                type="button"
                onClick={onRefreshLeaderboard}
                disabled={isSyncing}
                aria-label="Refresh global leaderboard"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-zinc-200 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${isSyncing ? "animate-spin" : ""}`}
                />
              </button>
            </div>
            {syncError && (
              <p className="mt-2 text-[11px] text-amber-300">{syncError}</p>
            )}
          </section>
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-[#13121b] p-1">
            <button
              type="button"
              onClick={() => onChangeSort("most_attended")}
              className={`min-h-[38px] rounded-xl text-xs font-semibold ${
                sortBy === "most_attended"
                  ? "bg-emerald-500/20 text-emerald-200"
                  : "text-zinc-400"
              }`}
            >
              Most Lectures
            </button>
            <button
              type="button"
              onClick={() => onChangeSort("highest_pct")}
              className={`min-h-[38px] rounded-xl text-xs font-semibold ${
                sortBy === "highest_pct"
                  ? "bg-emerald-500/20 text-emerald-200"
                  : "text-zinc-400"
              }`}
            >
              Highest %
            </button>
          </div>
          {globalEntriesSorted.length === 0 ? (
            <p className="rounded-2xl border border-white/10 bg-[#13121b] p-4 text-center text-xs text-zinc-400">
              Global rankings will appear once users have attendance data.
            </p>
          ) : (
            <div className="space-y-2">
              {globalEntriesSorted.map((entry) => {
                const rank = globalRanks.get(entry.memberId) ?? 0;
                const isMe = entry.memberId === settings.memberId;
                return (
                  <div
                    key={entry.memberId}
                    className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 ${
                      isMe && isSpecialAccount
                        ? "border-fuchsia-500/50 bg-fuchsia-950/30"
                        : isMe
                        ? "border-violet-500/45 bg-violet-950/35"
                        : "border-white/10 bg-[#13121b]"
                    }`}
                  >
                    <div className="min-w-0">
                      <p
                        className={`truncate text-sm font-semibold ${usernameColor(
                          entry,
                          rank,
                          isMe
                        )}`}
                      >
                        #{rank} @{entry.displayName}
                        {isMe && isSpecialAccount && (
                          <span
                            className="ml-1 inline-flex text-fuchsia-300"
                            aria-label="Special account"
                            title="Special account"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                          </span>
                        )}
                        {isMe && (
                          <span
                            className={`ml-1.5 text-[10px] ${
                              isSpecialAccount
                                ? "text-fuchsia-200"
                                : "text-violet-200"
                            }`}
                          >
                            You
                          </span>
                        )}
                      </p>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-400">
                        <span>
                          {entry.attendedCount}/{entry.totalEligible} attended
                        </span>
                        {achievements(entry)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-base font-bold text-emerald-300">
                        {sortBy === "most_attended"
                          ? entry.attendedCount
                          : entry.totalEligible > 0
                            ? `${entry.attendancePct.toFixed(1)}%`
                            : "—"}
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        {sortBy === "most_attended"
                          ? `${entry.attendancePct.toFixed(1)}%`
                          : `${entry.attendedCount} lectures`}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Overall Stats Card */}
          <section className="rounded-3xl border border-white/10 bg-[#13121b] p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-zinc-400">
                  Overall In-Person Attendance
                </p>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-3xl font-bold text-white">
                    {overall.attendancePct !== null
                      ? `${overall.attendancePct}%`
                      : "—"}
                  </span>
                  <span className="text-xs text-zinc-400">
                    ({overall.attendedCount}/{overall.totalEligible} lectures)
                  </span>
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-right">
                <p className="text-[10px] uppercase tracking-wide text-zinc-400">
                  Target
                </p>
                <p className="text-sm font-bold text-violet-300">
                  {settings.targetPct}%
                </p>
              </div>
            </div>

            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-all ${
                  (overall.attendancePct ?? 0) >= settings.targetPct
                    ? "bg-emerald-500"
                    : "bg-amber-500"
                }`}
                style={{
                  width: `${Math.min(100, overall.attendancePct ?? 0)}%`,
                }}
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-300">
              <span>
                With Echo360:{" "}
                <strong className="text-amber-300">
                  {overall.effectivePct !== null
                    ? `${overall.effectivePct}%`
                    : "—"}
                </strong>
              </span>
              {overall.totalEligible > 0 && (
                <span>
                  {overall.lecturesNeededForTarget > 0
                    ? `Attend next ${overall.lecturesNeededForTarget} to hit ${settings.targetPct}%`
                    : `${overall.safeSkipsLeft} safe skip${overall.safeSkipsLeft === 1 ? "" : "s"} buffer`}
                </span>
              )}
            </div>
          </section>

          {/* Per-module breakdown */}
          {modules.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#13121b] p-5 text-center text-xs text-zinc-400">
              Upload your timetable to track per-module attendance.
            </div>
          ) : (
            <div className="space-y-2.5">
              {modules.map((m) => (
                <div
                  key={m.moduleCode}
                  className="rounded-2xl border border-white/10 bg-[#13121b] p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="rounded-lg bg-violet-500/20 px-2 py-0.5 font-mono text-xs font-semibold text-violet-200">
                          {m.moduleCode}
                        </span>
                        <span className="text-xs text-zinc-400">
                          {m.attendedCount}/{m.totalEligible}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-sm font-medium text-white">
                        {m.moduleName}
                      </p>
                    </div>
                    <span
                      className={`text-sm font-bold ${
                        m.attendancePct === null
                          ? "text-zinc-400"
                          : m.attendancePct >= settings.targetPct
                          ? "text-emerald-300"
                          : "text-rose-300"
                      }`}
                    >
                      {m.attendancePct !== null ? `${m.attendancePct}%` : "—"}
                    </span>
                  </div>

                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full ${
                        (m.attendancePct ?? 0) >= settings.targetPct
                          ? "bg-emerald-500"
                          : "bg-rose-500"
                      }`}
                      style={{
                        width: `${Math.min(100, m.attendancePct ?? 0)}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Echo360 Catch-Up Queue */}
          {missedQueue.length > 0 && (
            <section className="space-y-2">
              <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-amber-300">
                Echo360 Catch-Up Queue ({missedQueue.length})
              </h3>
              <div className="space-y-2">
                {missedQueue.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-[#181520] p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-white">
                        <span className="font-mono text-violet-300">
                          {s.moduleCode}
                        </span>{" "}
                        · {s.moduleName}
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        {formatLondonDate(s.startMs)} ·{" "}
                        {formatLondonTime(s.startMs)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSetStatus(s.id, "caught_up")}
                      className="flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl border border-amber-400/40 bg-amber-500/20 px-3 text-xs font-semibold text-amber-200 transition active:scale-95"
                    >
                      <PlayCircle className="h-3.5 w-3.5" />
                      Watched
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
