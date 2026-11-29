import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";
import { sortLeaderboardEntries } from "@/lib/stats";
import type { LeaderboardEntry, LeaderboardSort } from "@/types/attendance";

let dbInstance: DatabaseSyncType | null = null;

interface UpstashConfig {
  url: string;
  token: string;
}

function getUpstashConfig(): UpstashConfig | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
  if (url && token) {
    return { url: url.replace(/\/+$/, ""), token };
  }
  return null;
}

function resolveDbPath(): string {
  if (process.env.DATABASE_PATH) {
    return process.env.DATABASE_PATH;
  }
  const localDir = path.join(process.cwd(), ".data");
  try {
    fs.mkdirSync(localDir, { recursive: true });
    fs.accessSync(localDir, fs.constants.W_OK);
    return path.join(localDir, "leaderboard.db");
  } catch {
    return path.join("/tmp", "attendance-buddy-leaderboard.db");
  }
}

async function getSqliteDb(): Promise<DatabaseSyncType> {
  if (dbInstance) return dbInstance;

  const { DatabaseSync } = await import("node:sqlite");
  const dbPath = resolveDbPath();
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS leaderboard_members (
      group_code TEXT NOT NULL,
      member_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      attended_count INTEGER NOT NULL DEFAULT 0,
      caught_up_count INTEGER NOT NULL DEFAULT 0,
      total_eligible INTEGER NOT NULL DEFAULT 0,
      attendance_pct REAL NOT NULL DEFAULT 0,
      effective_pct REAL NOT NULL DEFAULT 0,
      current_streak INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      updated_at_ms INTEGER NOT NULL,
      PRIMARY KEY (group_code, member_id)
    );
    CREATE INDEX IF NOT EXISTS idx_leaderboard_group
      ON leaderboard_members (group_code);
  `);
  dbInstance = db;
  return db;
}

export function sanitizeGroupCode(raw: string | null | undefined): string {
  const cleaned = (raw ?? "WARWICK")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 24);
  return cleaned || "WARWICK";
}

export function sanitizeDisplayName(raw: string | null | undefined): string {
  const cleaned = (raw ?? "").trim().replace(/\s+/g, " ").slice(0, 32);
  return cleaned || "Warwick Student";
}

function rowToEntry(row: Record<string, unknown>): LeaderboardEntry {
  return {
    memberId: String(row.member_id),
    displayName: String(row.display_name),
    groupCode: String(row.group_code),
    attendedCount: Number(row.attended_count ?? 0),
    caughtUpCount: Number(row.caught_up_count ?? 0),
    totalEligible: Number(row.total_eligible ?? 0),
    attendancePct: Number(row.attendance_pct ?? 0),
    effectivePct: Number(row.effective_pct ?? 0),
    currentStreak: Number(row.current_streak ?? 0),
    isDemo: Number(row.is_demo ?? 0) === 1,
    updatedAtMs: Number(row.updated_at_ms ?? 0),
  };
}

function squadRedisKey(groupCode: string): string {
  return `wabuddy:squad:${groupCode}`;
}

async function upstashCommand<T = unknown>(
  config: UpstashConfig,
  command: Array<string | number>
): Promise<T> {
  const res = await fetch(config.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Upstash HTTP ${res.status}`);
  }
  const data = (await res.json()) as { result: T; error?: string };
  if (data.error) {
    throw new Error(`Upstash error: ${data.error}`);
  }
  return data.result;
}

export interface UpsertLeaderboardPayload {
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
}

function normalizeEntry(payload: UpsertLeaderboardPayload): LeaderboardEntry {
  const safeCode = sanitizeGroupCode(payload.groupCode);
  const safeName = sanitizeDisplayName(payload.displayName);
  const safeMemberId = payload.memberId.trim().slice(0, 64);
  if (!safeMemberId) {
    throw new Error("memberId is required");
  }

  const totalEligible = Math.max(0, Math.floor(payload.totalEligible));
  const attendedCount = Math.min(
    Math.max(0, Math.floor(payload.attendedCount)),
    Math.max(totalEligible, Math.floor(payload.attendedCount))
  );
  const caughtUpCount = Math.max(0, Math.floor(payload.caughtUpCount));
  const attendancePct =
    totalEligible > 0
      ? Math.min(100, Math.max(0, Math.round(payload.attendancePct * 10) / 10))
      : 0;
  const effectivePct =
    totalEligible > 0
      ? Math.min(100, Math.max(0, Math.round(payload.effectivePct * 10) / 10))
      : 0;
  const currentStreak = Math.max(0, Math.floor(payload.currentStreak));

  return {
    memberId: safeMemberId,
    displayName: safeName,
    groupCode: safeCode,
    attendedCount,
    caughtUpCount,
    totalEligible,
    attendancePct,
    effectivePct,
    currentStreak,
    isDemo: Boolean(payload.isDemo),
    updatedAtMs: Date.now(),
  };
}

export async function listSquadLeaderboard(
  groupCode: string,
  sortBy: LeaderboardSort = "most_attended"
): Promise<LeaderboardEntry[]> {
  const safeCode = sanitizeGroupCode(groupCode);
  const upstash = getUpstashConfig();

  if (upstash) {
    const raw = await upstashCommand<string[] | Record<string, string> | null>(
      upstash,
      ["HGETALL", squadRedisKey(safeCode)]
    );
    const entries: LeaderboardEntry[] = [];
    if (Array.isArray(raw)) {
      for (let i = 1; i < raw.length; i += 2) {
        try {
          entries.push(JSON.parse(raw[i]) as LeaderboardEntry);
        } catch {
          // Ignore malformed entry
        }
      }
    } else if (raw && typeof raw === "object") {
      for (const value of Object.values(raw)) {
        try {
          entries.push(JSON.parse(value) as LeaderboardEntry);
        } catch {
          // Ignore malformed entry
        }
      }
    }
    return sortLeaderboardEntries(entries, sortBy);
  }

  const db = await getSqliteDb();
  const rows = db
    .prepare(
      `SELECT group_code, member_id, display_name, attended_count, caught_up_count,
              total_eligible, attendance_pct, effective_pct, current_streak, is_demo, updated_at_ms
       FROM leaderboard_members
       WHERE group_code = ?`
    )
    .all(safeCode);

  return sortLeaderboardEntries(rows.map(rowToEntry), sortBy);
}

export async function upsertLeaderboardMember(
  payload: UpsertLeaderboardPayload
): Promise<LeaderboardEntry> {
  const entry = normalizeEntry(payload);
  const upstash = getUpstashConfig();

  if (upstash) {
    await upstashCommand(upstash, [
      "HSET",
      squadRedisKey(entry.groupCode),
      entry.memberId,
      JSON.stringify(entry),
    ]);
    return entry;
  }

  const db = await getSqliteDb();
  db.prepare(
    `INSERT INTO leaderboard_members (
       group_code, member_id, display_name, attended_count, caught_up_count,
       total_eligible, attendance_pct, effective_pct, current_streak, is_demo, updated_at_ms
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (group_code, member_id) DO UPDATE SET
       display_name = excluded.display_name,
       attended_count = excluded.attended_count,
       caught_up_count = excluded.caught_up_count,
       total_eligible = excluded.total_eligible,
       attendance_pct = excluded.attendance_pct,
       effective_pct = excluded.effective_pct,
       current_streak = excluded.current_streak,
       is_demo = excluded.is_demo,
       updated_at_ms = excluded.updated_at_ms`
  ).run(
    entry.groupCode,
    entry.memberId,
    entry.displayName,
    entry.attendedCount,
    entry.caughtUpCount,
    entry.totalEligible,
    entry.attendancePct,
    entry.effectivePct,
    entry.currentStreak,
    entry.isDemo ? 1 : 0,
    entry.updatedAtMs
  );

  return entry;
}

export async function removeLeaderboardMember(
  groupCode: string,
  memberId: string
): Promise<boolean> {
  const safeCode = sanitizeGroupCode(groupCode);
  const safeMemberId = memberId.trim().slice(0, 64);
  const upstash = getUpstashConfig();

  if (upstash) {
    const deleted = await upstashCommand<number>(upstash, [
      "HDEL",
      squadRedisKey(safeCode),
      safeMemberId,
    ]);
    return Number(deleted) > 0;
  }

  const db = await getSqliteDb();
  const result = db
    .prepare(
      `DELETE FROM leaderboard_members WHERE group_code = ? AND member_id = ?`
    )
    .run(safeCode, safeMemberId);
  return result.changes > 0;
}
