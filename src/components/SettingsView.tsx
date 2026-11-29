"use client";

import { useRef, useState } from "react";
import {
  Download,
  FileUp,
  MapPin,
  LogOut,
  Shield,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { formatLondonDate, formatLondonTime } from "@/lib/warwick-calendar";
import type {
  CampusPing,
  GeofenceMode,
  UserSettings,
} from "@/types/attendance";

interface SettingsViewProps {
  settings: UserSettings;
  sessionCount: number;
  lastIcsFileName?: string;
  lastIcsUploadedAtMs?: number;
  pings: CampusPing[];
  icsError: string | null;
  accountEmail: string;
  isImportingCalendar: boolean;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
  onUploadIcsFile: (file: File) => void;
  onImportIcsUrl: (url: string) => void;
  onSignOut: () => void;
  onDeleteAccount: () => void;
  onLoadDemo: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onClearAllData: () => void;
}

export function SettingsView({
  settings,
  sessionCount,
  lastIcsFileName,
  lastIcsUploadedAtMs,
  pings,
  icsError,
  accountEmail,
  isImportingCalendar,
  onUpdateSettings,
  onUploadIcsFile,
  onImportIcsUrl,
  onSignOut,
  onDeleteAccount,
  onLoadDemo,
  onExportBackup,
  onImportBackup,
  onClearAllData,
}: SettingsViewProps) {
  const icsInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [calendarUrl, setCalendarUrl] = useState("");

  const recentPings = [...pings].reverse().slice(0, 6);

  return (
    <div className="space-y-4">
      <section className="flex items-center justify-between gap-3 rounded-3xl border border-white/10 bg-[#13121b] p-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white">Account</h2>
          <p className="mt-0.5 truncate text-xs text-zinc-400">{accountEmail}</p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-zinc-200 hover:bg-white/10"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </section>
      <section className="rounded-3xl border border-white/10 bg-[#13121b] p-4">
        <h2 className="text-sm font-semibold text-white">Privacy</h2>
        <p className="mt-1 text-xs leading-relaxed text-zinc-400">
          Account details and synced attendance are encrypted before they are
          saved on Vercel/Upstash. Raw GPS coordinates are used briefly for
          campus checks and are not retained. Your username and attendance
          totals are shown on the global leaderboard; your chosen display name
          and attendance totals are also shared with the squad shown in Ranks.
          Account data is kept until you delete your account.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-zinc-500">
          Email addresses are not verified. There is no password reset, so
          losing your password means you cannot recover that account.
        </p>
        {!confirmDeleteAccount ? (
          <button
            type="button"
            onClick={() => setConfirmDeleteAccount(true)}
            className="mt-3 min-h-[40px] w-full rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
          >
            Delete account and all account data
          </button>
        ) : (
          <div className="mt-3 space-y-2">
            <p className="text-xs text-rose-200">
              This permanently removes your account, timetable, attendance
              history, and global and squad leaderboard entries.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onDeleteAccount}
                className="min-h-[40px] flex-1 rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-500"
              >
                Permanently delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteAccount(false)}
                className="min-h-[40px] rounded-xl border border-white/15 px-3 text-xs font-semibold text-zinc-300"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Tabula ICS Section */}
      <section className="rounded-3xl border border-white/10 bg-[#13121b] p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Tabula Timetable (.ics)
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              {sessionCount > 0
                ? `${sessionCount} sessions loaded${lastIcsFileName ? ` from ${lastIcsFileName}` : ""}`
                : "No timetable uploaded yet."}
            </p>
            {lastIcsUploadedAtMs && (
              <p className="text-[11px] text-zinc-500">
                Updated {formatLondonDate(lastIcsUploadedAtMs)} at{" "}
                {formatLondonTime(lastIcsUploadedAtMs)}
              </p>
            )}
          </div>
        </div>

        <ol className="space-y-1 rounded-2xl border border-white/8 bg-black/25 p-3 text-xs text-zinc-300">
          <li>1. Log in to <span className="font-mono text-violet-300">tabula.warwick.ac.uk</span></li>
          <li>2. Go to <strong>Timetable</strong> → <strong>Export as iCal</strong></li>
          <li>3. Copy the iCal subscription link and paste it below. The link is fetched once and not stored; re-importing preserves attendance history.</li>
        </ol>

        {icsError && (
          <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {icsError}
          </p>
        )}

        <input
          ref={icsInputRef}
          type="file"
          accept=".ics,text/calendar"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUploadIcsFile(file);
            e.target.value = "";
          }}
        />

        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            onImportIcsUrl(calendarUrl);
          }}
        >
          <input
            type="url"
            required
            value={calendarUrl}
            onChange={(event) => setCalendarUrl(event.target.value)}
            placeholder="https://tabula.warwick.ac.uk/..."
            aria-label="Tabula iCal URL"
            className="min-h-[44px] w-full rounded-2xl border border-white/10 bg-black/30 px-4 text-xs text-white outline-none placeholder:text-zinc-600 focus:border-violet-400"
          />
          <button
            type="submit"
            disabled={isImportingCalendar}
            className="flex min-h-[44px] w-full items-center justify-center rounded-2xl bg-violet-600 px-4 text-xs font-semibold text-white transition active:scale-[0.98] hover:bg-violet-500 disabled:opacity-60"
          >
            {isImportingCalendar ? "Importing calendar..." : "Import from iCal link"}
          </button>
        </form>

        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => icsInputRef.current?.click()}
            className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl bg-violet-600 px-4 text-xs font-semibold text-white transition active:scale-[0.98] hover:bg-violet-500"
          >
            <Upload className="h-4 w-4" />
            {sessionCount > 0 ? "Upload Updated .ics" : "Upload Tabula .ics"}
          </button>

          <button
            type="button"
            onClick={onLoadDemo}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/5 px-3.5 text-xs font-semibold text-zinc-200 transition active:scale-[0.98] hover:bg-white/10"
          >
            <Sparkles className="h-3.5 w-3.5 text-violet-300" />
            Load Demo
          </button>
        </div>
      </section>

      {/* Campus Geofence & Rules */}
      <section className="rounded-3xl border border-white/10 bg-[#13121b] p-4 space-y-3.5">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-violet-300" />
          <h2 className="text-sm font-semibold text-white">
            Campus Geofence & Rules
          </h2>
        </div>

        <div className="rounded-2xl border border-white/10 bg-black/25 p-3 text-xs text-zinc-300">
          <strong className="text-white">Attendance rule:</strong> Opening the
          app while inside a Warwick campus zone marks any scheduled lecture
          starting within the next <strong>2 hours</strong> or currently in progress as{" "}
          <span className="text-emerald-300 font-semibold">Attended</span>.
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-zinc-300">Campus Zone Mode</p>
          <div className="grid grid-cols-1 gap-2">
            {(
              [
                {
                  id: "full_campus",
                  title: "Full Warwick Campus",
                  desc: "Main Campus (950m), Gibbet Hill (550m), Westwood (450m). Best for off-campus students.",
                },
                {
                  id: "teaching_core",
                  title: "Teaching Core Only",
                  desc: "Tighter radius around Oculus / Library / Zeeman / DCS / Gibbet Hill. Best if you live in campus halls.",
                },
              ] as Array<{ id: GeofenceMode; title: string; desc: string }>
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => onUpdateSettings({ geofenceMode: option.id })}
                className={`rounded-2xl border p-3 text-left transition ${
                  settings.geofenceMode === option.id
                    ? "border-violet-400/60 bg-violet-500/15"
                    : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">
                    {option.title}
                  </span>
                  {settings.geofenceMode === option.id && (
                    <span className="rounded-full bg-violet-500/30 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                      Active
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-zinc-400">{option.desc}</p>
              </button>
            ))}
          </div>
        </div>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
          <div>
            <p className="text-xs font-semibold text-white">
              Auto-check campus when opened
            </p>
            <p className="text-[11px] text-zinc-400">
              Automatically verify GPS whenever you open the app.
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.autoCheckOnOpen}
            onChange={(e) =>
              onUpdateSettings({ autoCheckOnOpen: e.target.checked })
            }
            className="h-5 w-5 rounded accent-violet-500"
          />
        </label>

        <div>
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-300">
              Target Attendance %
            </span>
            <span className="font-mono font-bold text-violet-300">
              {settings.targetPct}%
            </span>
          </div>
          <input
            type="range"
            min={50}
            max={100}
            step={5}
            value={settings.targetPct}
            onChange={(e) =>
              onUpdateSettings({ targetPct: Number(e.target.value) })
            }
            className="mt-2 w-full accent-violet-500"
          />
        </div>
      </section>

      {/* Recent Campus Pings */}
      {recentPings.length > 0 && (
        <section className="rounded-3xl border border-white/10 bg-[#13121b] p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-emerald-300" />
            <h2 className="text-sm font-semibold text-white">
              Recent GPS Checks
            </h2>
          </div>
          <div className="space-y-1.5">
            {recentPings.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-xl border border-white/8 bg-black/25 px-3 py-2 text-xs"
              >
                <div>
                  <span
                    className={`font-semibold ${
                      p.isOnCampus ? "text-emerald-300" : "text-zinc-400"
                    }`}
                  >
                    {p.isOnCampus
                      ? p.zoneName ?? "On Campus"
                      : `Off Campus (${p.distanceMeters ?? "?"}m)`}
                  </span>
                  {p.simulated && (
                    <span className="ml-1.5 text-[10px] text-amber-300">
                      (Demo)
                    </span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-zinc-500">
                  {formatLondonDate(p.timestampMs)} {formatLondonTime(p.timestampMs)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Backup & Reset */}
      <section className="rounded-3xl border border-white/10 bg-[#13121b] p-4 space-y-2.5">
        <h2 className="text-sm font-semibold text-white">Backup & Data</h2>
        <p className="text-[11px] leading-relaxed text-zinc-500">
          JSON backups are downloaded unencrypted. Keep the file somewhere
          private.
        </p>

        <input
          ref={backupInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportBackup(file);
            e.target.value = "";
          }}
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onExportBackup}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-zinc-200 transition hover:bg-white/10"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => backupInputRef.current?.click()}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-zinc-200 transition hover:bg-white/10"
          >
            <FileUp className="h-3.5 w-3.5" />
            Import JSON
          </button>
        </div>

        {!confirmClear ? (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-2xl border border-rose-500/25 bg-rose-500/10 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear Timetable & Attendance Data
          </button>
        ) : (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                onClearAllData();
                setConfirmClear(false);
              }}
              className="min-h-[42px] flex-1 rounded-2xl bg-rose-600 text-xs font-semibold text-white"
            >
              Confirm Clear Everything
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear(false)}
              className="min-h-[42px] rounded-2xl border border-white/15 px-4 text-xs font-semibold text-zinc-300"
            >
              Cancel
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
