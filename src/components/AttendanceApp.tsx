"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  Home,
  Settings,
  Trophy,
} from "lucide-react";
import type { GeoCheckPhase } from "@/components/CampusCheckInCard";
import { LeaderboardView } from "@/components/LeaderboardView";
import { SettingsView } from "@/components/SettingsView";
import { TimetableView } from "@/components/TimetableView";
import { TodayView } from "@/components/TodayView";
import {
  applyAllCampusPings,
  applyCampusPingToSessions,
  evaluateWarwickCampusLocation,
} from "@/lib/campus-geofence";
import { generateDemoWarwickTimetable, parseWarwickIcs } from "@/lib/ics-parser";
import {
  computeOverallAndModuleStats,
  isUntrackedSession,
} from "@/lib/stats";
import {
  createDefaultAppState,
  generateMemberId,
  loadAppState,
  saveAppState,
  type StoredAppState,
} from "@/lib/storage";
import { getWarwickTermInfo } from "@/lib/warwick-calendar";
import type {
  AttendanceStatus,
  CampusPing,
  LeaderboardEntry,
  LeaderboardSort,
  OverallStats,
  UserSettings,
} from "@/types/attendance";

type TabId = "today" | "timetable" | "leaderboard" | "settings";

function sanitizeCodeClient(raw: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 24);
  return cleaned || "WARWICK";
}

export function AttendanceApp() {
  const [hydrated, setHydrated] = useState(false);
  const [state, setState] = useState<StoredAppState>(() =>
    createDefaultAppState()
  );
  const [activeTab, setActiveTab] = useState<TabId>("today");
  const [nowMs, setNowMs] = useState<number>(0);

  const [geoPhase, setGeoPhase] = useState<GeoCheckPhase>("idle");
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [lastVerifiedCount, setLastVerifiedCount] = useState(0);
  const [icsError, setIcsError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [sortBy, setSortBy] = useState<LeaderboardSort>("most_attended");
  const [leaderboardEntries, setLeaderboardEntries] = useState<
    LeaderboardEntry[]
  >([]);
  const [isSyncingLeaderboard, setIsSyncingLeaderboard] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);

  const autoCheckTriggeredRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  // Load persisted state + URL ?join= / ?checkin= params on mount
  useEffect(() => {
    const timer = setTimeout(() => {
      const loaded = loadAppState();
      let updated = loaded;

      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        const joinCode = params.get("join");
        if (joinCode) {
          const cleanCode = sanitizeCodeClient(joinCode);
          updated = {
            ...loaded,
            settings: {
              ...loaded.settings,
              groupCode: cleanCode,
            },
          };
          saveAppState(updated);
          setActiveTab("leaderboard");
          showToast(`Joined squad ${cleanCode}`);
        }
      }

      setState(updated);
      setNowMs(Date.now());
      setHydrated(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [showToast]);

  // Persist every state change locally
  useEffect(() => {
    if (!hydrated) return;
    saveAppState(state);
  }, [state, hydrated]);

  // Keep clock ticking every 30s for live 2h window updates
  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => clearInterval(id);
  }, []);

  const stats = useMemo(
    () =>
      computeOverallAndModuleStats(
        state.sessions,
        state.records,
        state.settings.targetPct,
        nowMs,
        state.trackingStartMs
      ),
    [
      state.sessions,
      state.records,
      state.settings.targetPct,
      nowMs,
      state.trackingStartMs,
    ]
  );

  const trackedSessions = useMemo(
    () =>
      state.sessions.filter(
        (s) => !isUntrackedSession(s, state.records, state.trackingStartMs)
      ),
    [state.sessions, state.records, state.trackingStartMs]
  );

  const termInfo = useMemo(
    () => (hydrated ? getWarwickTermInfo(new Date(nowMs)) : null),
    [hydrated, nowMs]
  );

  const recordPing = useCallback(
    (
      lat: number,
      lng: number,
      accuracyMeters: number,
      simulated: boolean = false
    ) => {
      const pingTimeMs = Date.now();
      setNowMs(pingTimeMs);

      setState((prev) => {
        const check = evaluateWarwickCampusLocation(
          lat,
          lng,
          prev.settings.geofenceMode
        );
        const ping: CampusPing = {
          id: `ping-${pingTimeMs}`,
          timestampMs: pingTimeMs,
          lat,
          lng,
          accuracyMeters: Math.round(accuracyMeters),
          isOnCampus: check.isOnCampus,
          zoneId: check.zoneId,
          zoneName: check.zoneName,
          distanceMeters: check.distanceMeters,
          simulated,
        };

        if (!check.isOnCampus) {
          setGeoPhase("off_campus");
          setGeoMessage(
            `Off campus (${check.distanceMeters.toLocaleString()}m from ${check.nearestZoneName}).`
          );
          setLastVerifiedCount(0);
          return {
            ...prev,
            pings: [...prev.pings.slice(-149), ping],
          };
        }

        const { updatedRecords, newlyVerifiedSessionIds } =
          applyCampusPingToSessions(ping, prev.sessions, prev.records);

        setGeoPhase("on_campus");
        setLastVerifiedCount(newlyVerifiedSessionIds.length);
        setGeoMessage(
          newlyVerifiedSessionIds.length > 0
            ? `On ${check.zoneName} (${check.distanceMeters}m) — marked ${newlyVerifiedSessionIds.length} lecture${newlyVerifiedSessionIds.length > 1 ? "s" : ""} attended!`
            : `On ${check.zoneName} (${check.distanceMeters}m from centre).`
        );

        if (newlyVerifiedSessionIds.length > 0) {
          showToast(
            `Verified on ${check.zoneName}: +${newlyVerifiedSessionIds.length} attended`
          );
        }

        return {
          ...prev,
          records: updatedRecords,
          pings: [...prev.pings.slice(-149), ping],
        };
      });
    },
    [showToast]
  );

  const verifyCampusLocation = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoPhase("error");
      setGeoMessage("Geolocation is not supported in this browser.");
      return;
    }

    setGeoPhase("checking");
    setGeoMessage("Checking your location against Warwick campus...");

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        recordPing(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
          false
        );
      },
      (err) => {
        setGeoPhase("error");
        if (err.code === err.PERMISSION_DENIED) {
          setGeoMessage(
            "Location permission denied. Enable location access to auto-verify lectures on campus."
          );
        } else if (err.code === err.TIMEOUT) {
          setGeoMessage("GPS timed out — tap Verify On Campus Now to retry.");
        } else {
          setGeoMessage("Could not read GPS location right now.");
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 10_000,
        maximumAge: 60_000,
      }
    );
  }, [recordPing]);

  const simulateDemoCampusPing = useCallback(() => {
    // Central Oculus / Piazza coordinates on Warwick Main Campus
    recordPing(52.3827, -1.5611, 18, true);
  }, [recordPing]);

  // Auto-check campus on open when enabled and user has a timetable (or ?checkin=1)
  useEffect(() => {
    if (!hydrated || autoCheckTriggeredRef.current) return;
    const params =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search)
        : null;
    const forcedShortcut = params?.get("checkin") === "1";

    if (
      forcedShortcut ||
      (state.settings.autoCheckOnOpen && state.sessions.length > 0)
    ) {
      autoCheckTriggeredRef.current = true;
      const timer = setTimeout(() => {
        verifyCampusLocation();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [
    hydrated,
    state.settings.autoCheckOnOpen,
    state.sessions.length,
    verifyCampusLocation,
  ]);

  // Sync current stats to squad leaderboard API
  const syncAndFetchLeaderboard = useCallback(
    async (
      currentSettings: UserSettings,
      currentOverall: OverallStats,
      currentSort: LeaderboardSort,
      shouldPost: boolean
    ) => {
      setIsSyncingLeaderboard(true);
      setLeaderboardError(null);
      try {
        if (shouldPost) {
          const res = await fetch("/api/leaderboard", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              memberId: currentSettings.memberId,
              displayName: currentSettings.displayName || "You",
              groupCode: currentSettings.groupCode,
              attendedCount: currentOverall.attendedCount,
              caughtUpCount: currentOverall.caughtUpCount,
              totalEligible: currentOverall.totalEligible,
              attendancePct: currentOverall.attendancePct ?? 0,
              effectivePct: currentOverall.effectivePct ?? 0,
              currentStreak: currentOverall.currentStreak,
              isDemo: currentSettings.isDemoMode,
              sort: currentSort,
            }),
          });
          if (!res.ok) throw new Error("Sync failed");
          const data = (await res.json()) as { entries: LeaderboardEntry[] };
          setLeaderboardEntries(data.entries);
        } else {
          const res = await fetch(
            `/api/leaderboard?groupCode=${encodeURIComponent(
              currentSettings.groupCode
            )}&sort=${encodeURIComponent(currentSort)}`
          );
          if (!res.ok) throw new Error("Fetch failed");
          const data = (await res.json()) as { entries: LeaderboardEntry[] };
          setLeaderboardEntries(data.entries);
        }
      } catch {
        setLeaderboardError(
          "Offline or server unreachable — showing local ranking."
        );
      } finally {
        setIsSyncingLeaderboard(false);
      }
    },
    []
  );

  // Sync leaderboard automatically whenever stats/settings change (after hydration)
  useEffect(() => {
    if (!hydrated) return;
    if (state.sessions.length === 0 && state.settings.displayName === "You") {
      return;
    }
    const timer = setTimeout(() => {
      void syncAndFetchLeaderboard(state.settings, stats.overall, sortBy, true);
    }, 350);
    return () => clearTimeout(timer);
  }, [
    hydrated,
    state.settings,
    state.sessions.length,
    stats.overall,
    sortBy,
    syncAndFetchLeaderboard,
  ]);

  const handleSetStatus = useCallback(
    (sessionId: string, status: AttendanceStatus) => {
      const timestamp = Date.now();
      setState((prev) => {
        const nextRecords = { ...prev.records };
        if (status === "pending") {
          delete nextRecords[sessionId];
        } else {
          nextRecords[sessionId] = {
            sessionId,
            status,
            updatedAtMs: timestamp,
            verifiedCampus:
              status === "attended"
                ? prev.records[sessionId]?.verifiedCampus
                : undefined,
          };
        }
        return {
          ...prev,
          records: nextRecords,
        };
      });
    },
    []
  );

  const handleUploadIcsFile = useCallback(
    async (file: File) => {
      setIcsError(null);
      try {
        const text = await file.text();
        const parsedSessions = parseWarwickIcs(text, Date.now());
        setState((prev) => {
          const updatedRecords = applyAllCampusPings(
            prev.pings,
            parsedSessions,
            prev.records
          );
          return {
            ...prev,
            sessions: parsedSessions,
            records: updatedRecords,
            lastIcsFileName: file.name,
            lastIcsUploadedAtMs: Date.now(),
            settings: {
              ...prev.settings,
              isDemoMode: false,
            },
          };
        });
        showToast(`Imported ${parsedSessions.length} sessions from ${file.name}`);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Could not parse this .ics file.";
        setIcsError(message);
      }
    },
    [showToast]
  );

  const handleLoadDemo = useCallback(() => {
    const now = Date.now();
    const demoSessions = generateDemoWarwickTimetable(now);
    const demoRecords: StoredAppState["records"] = {};

    // Pre-mark a realistic week of past demo lectures so stats + leaderboard shine immediately
    for (const s of demoSessions) {
      if (s.endMs < now - 24 * 60 * 60 * 1000) {
        if (s.moduleCode === "ST115") {
          demoRecords[s.id] = {
            sessionId: s.id,
            status: "missed",
            updatedAtMs: s.endMs,
          };
        } else {
          demoRecords[s.id] = {
            sessionId: s.id,
            status: "attended",
            updatedAtMs: s.startMs - 20 * 60 * 1000,
            verifiedCampus: {
              zoneId: "main_campus",
              zoneName: "Main Campus",
              distanceMeters: 165,
              pingAtMs: s.startMs - 20 * 60 * 1000,
              simulated: true,
            },
          };
        }
      }
    }

    setIcsError(null);
    setState((prev) => ({
      ...prev,
      sessions: demoSessions,
      records: demoRecords,
      lastIcsFileName: "warwick-demo-timetable.ics",
      lastIcsUploadedAtMs: now,
      settings: {
        ...prev.settings,
        isDemoMode: true,
      },
    }));
    showToast("Loaded demo Warwick timetable (try Demo: Ping Campus!)");
  }, [showToast]);

  const handleUpdateSettings = useCallback(
    (partial: Partial<UserSettings>) => {
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          ...partial,
        },
      }));
    },
    []
  );

  const handleUpdateSquad = useCallback(
    (displayName: string, groupCode: string) => {
      const cleanName = displayName.trim().slice(0, 32) || "You";
      const cleanCode = sanitizeCodeClient(groupCode);
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          displayName: cleanName,
          groupCode: cleanCode,
        },
      }));
      showToast(`Squad updated to ${cleanCode}`);
    },
    [showToast]
  );

  const handleExportBackup = useCallback(() => {
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `warwick-attendance-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [state]);

  const handleImportBackup = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text) as Partial<StoredAppState>;
        if (!Array.isArray(parsed.sessions)) {
          throw new Error("Invalid backup file");
        }
        setState((prev) => ({
          ...prev,
          sessions: parsed.sessions ?? [],
          records: parsed.records ?? {},
          pings: parsed.pings ?? [],
          settings: {
            ...prev.settings,
            ...(parsed.settings ?? {}),
          },
          lastIcsFileName: parsed.lastIcsFileName,
          lastIcsUploadedAtMs: parsed.lastIcsUploadedAtMs,
        }));
        showToast("Backup restored");
      } catch {
        showToast("Invalid JSON backup file");
      }
    },
    [showToast]
  );

  const handleClearAll = useCallback(() => {
    const fresh = createDefaultAppState(generateMemberId());
    setState(fresh);
    setGeoPhase("idle");
    setGeoMessage(null);
    setLastVerifiedCount(0);
    showToast("Cleared local timetable & attendance data");
  }, [showToast]);

  const lastPing =
    state.pings.length > 0 ? state.pings[state.pings.length - 1] : null;

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-[#09080f]">
      {/* Sticky Mobile Top Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#09080f]/85 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-xl">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-indigo-700 font-bold text-white shadow shadow-violet-950/50">
              W
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-tight text-white">
                Warwick Attendance
              </h1>
              <p className="text-[11px] font-medium text-violet-300">
                {termInfo ? termInfo.label : "University of Warwick"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {stats.overall.totalEligible > 0 && (
              <div className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-right">
                <span
                  className={`text-xs font-bold ${
                    (stats.overall.attendancePct ?? 0) >= state.settings.targetPct
                      ? "text-emerald-300"
                      : "text-amber-300"
                  }`}
                >
                  {stats.overall.attendancePct}%
                </span>
                <span className="ml-1 text-[10px] text-zinc-400">
                  ({stats.overall.attendedCount}/{stats.overall.totalEligible})
                </span>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Toast notification */}
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 top-16 z-50 mx-auto flex max-w-md justify-center px-4">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-[#121c18]/95 px-3.5 py-2 text-xs font-semibold text-emerald-200 shadow-xl backdrop-blur">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            {toast}
          </div>
        </div>
      )}

      {/* Main Scrollable Content */}
      <main className="flex-1 px-4 pb-28 pt-4">
        {!hydrated ? (
          <div className="space-y-3">
            <div className="h-36 animate-pulse rounded-3xl bg-white/5" />
            <div className="h-28 animate-pulse rounded-2xl bg-white/5" />
          </div>
        ) : activeTab === "today" ? (
          <TodayView
            sessions={state.sessions}
            records={state.records}
            nowMs={nowMs}
            trackingStartMs={state.trackingStartMs}
            geoPhase={geoPhase}
            geoMessage={geoMessage}
            lastPing={lastPing}
            geofenceMode={state.settings.geofenceMode}
            isDemoMode={state.settings.isDemoMode}
            lastVerifiedCount={lastVerifiedCount}
            icsError={icsError}
            onVerifyCampus={verifyCampusLocation}
            onSimulateCampusPing={simulateDemoCampusPing}
            onSetStatus={handleSetStatus}
            onUploadIcsFile={handleUploadIcsFile}
            onLoadDemo={handleLoadDemo}
          />
        ) : activeTab === "timetable" ? (
          <TimetableView
            sessions={state.sessions}
            records={state.records}
            nowMs={nowMs}
            trackingStartMs={state.trackingStartMs}
            onSetStatus={handleSetStatus}
          />
        ) : activeTab === "leaderboard" ? (
          <LeaderboardView
            settings={state.settings}
            overall={stats.overall}
            modules={stats.modules}
            sessions={trackedSessions}
            records={state.records}
            nowMs={nowMs}
            entries={leaderboardEntries}
            sortBy={sortBy}
            isSyncing={isSyncingLeaderboard}
            syncError={leaderboardError}
            onChangeSort={(newSort) => {
              setSortBy(newSort);
              void syncAndFetchLeaderboard(
                state.settings,
                stats.overall,
                newSort,
                false
              );
            }}
            onRefreshLeaderboard={() =>
              void syncAndFetchLeaderboard(
                state.settings,
                stats.overall,
                sortBy,
                true
              )
            }
            onUpdateSquad={handleUpdateSquad}
            onSetStatus={handleSetStatus}
          />
        ) : (
          <SettingsView
            settings={state.settings}
            sessionCount={state.sessions.length}
            lastIcsFileName={state.lastIcsFileName}
            lastIcsUploadedAtMs={state.lastIcsUploadedAtMs}
            pings={state.pings}
            icsError={icsError}
            onUpdateSettings={handleUpdateSettings}
            onUploadIcsFile={handleUploadIcsFile}
            onLoadDemo={handleLoadDemo}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
            onClearAllData={handleClearAll}
          />
        )}
      </main>

      {/* Fixed Bottom Mobile Tab Bar */}
      <nav
        aria-label="Primary navigation"
        className="fixed inset-x-0 bottom-0 z-40 mx-auto max-w-md border-t border-white/10 bg-[#0d0c14]/92 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-xl"
      >
        <div className="grid grid-cols-4 gap-1">
          {(
            [
              { id: "today", label: "Today", icon: Home },
              { id: "timetable", label: "Timetable", icon: CalendarDays },
              { id: "leaderboard", label: "Ranks", icon: Trophy },
              { id: "settings", label: "Settings", icon: Settings },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-semibold transition active:scale-95 ${
                  active
                    ? "bg-violet-500/18 text-violet-200"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon
                  className={`h-5 w-5 ${active ? "text-violet-300" : ""}`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
