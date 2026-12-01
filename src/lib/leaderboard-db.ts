import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";
import { decryptJson, encryptJson, keyedDigest } from "@/lib/account-crypto";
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
    PRAGMA secure_delete = ON;
    DROP TABLE IF EXISTS leaderboard_members;
    CREATE TABLE IF NOT EXISTS leaderboard_members_v2 (
      group_digest TEXT NOT NULL,
      member_digest TEXT NOT NULL,
      encrypted_entry TEXT NOT NULL,
      PRIMARY KEY (group_digest, member_digest)
    );
    CREATE INDEX IF NOT EXISTS idx_leaderboard_group_v2
      ON leaderboard_members_v2 (group_digest);
  `);
  db.exec("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;");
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

function groupDigest(groupCode: string): string {
  return keyedDigest("leaderboard-group-v2", groupCode);
}

function globalGroupDigest(): string {
  return keyedDigest("global-leaderboard-v1", "all-users");
}

function memberDigest(groupHash: string, memberId: string): string {
  return keyedDigest(`leaderboard-member-v2:${groupHash}`, memberId);
}

function squadRedisKey(groupHash: string): string {
  return `wabuddy:v2:squad:${groupHash}`;
}

function entryAad(groupHash: string, memberHash: string): string {
  return `leaderboard:${groupHash}:${memberHash}`;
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
  missedCount?: number;
  totalEligible: number;
  attendancePct: number;
  effectivePct: number;
  currentStreak: number;
  daysAttended?: number;
  cancelledCount?: number;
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
  const missedCount =
    payload.missedCount == null
      ? estimateMissedCount(totalEligible, attendedCount, caughtUpCount)
      : Math.max(0, Math.floor(payload.missedCount));
  const attendancePct =
    totalEligible > 0
      ? Math.min(100, Math.max(0, Math.round(payload.attendancePct * 10) / 10))
      : 0;
  const effectivePct =
    totalEligible > 0
      ? Math.min(100, Math.max(0, Math.round(payload.effectivePct * 10) / 10))
      : 0;
  const currentStreak = Math.max(0, Math.floor(payload.currentStreak));
  const daysAttended = Math.max(0, Math.floor(payload.daysAttended ?? 0));
  const cancelledCount = Math.max(0, Math.floor(payload.cancelledCount ?? 0));

  return {
    memberId: safeMemberId,
    displayName: safeName,
    groupCode: safeCode,
    attendedCount,
    caughtUpCount,
    missedCount,
    totalEligible,
    attendancePct,
    effectivePct,
    currentStreak,
    daysAttended,
    cancelledCount,
    updatedAtMs: Date.now(),
  };
}

function estimateMissedCount(
  totalEligible: number,
  attendedCount: number,
  caughtUpCount: number
): number {
  return Math.max(0, totalEligible - attendedCount - caughtUpCount);
}

function withEstimatedMissedCount(entry: LeaderboardEntry): LeaderboardEntry {
  if (entry.missedCount != null) return entry;
  return {
    ...entry,
    missedCount: estimateMissedCount(
      entry.totalEligible,
      entry.attendedCount,
      entry.caughtUpCount
    ),
  };
}

export async function listSquadLeaderboard(
  groupCode: string,
  sortBy: LeaderboardSort = "most_attended"
): Promise<LeaderboardEntry[]> {
  const safeCode = sanitizeGroupCode(groupCode);
  return listByGroupDigest(groupDigest(safeCode), sortBy);
}

export async function listGlobalLeaderboard(
  sortBy: LeaderboardSort = "most_attended"
): Promise<LeaderboardEntry[]> {
  return listByGroupDigest(globalGroupDigest(), sortBy);
}

async function listByGroupDigest(
  groupHash: string,
  sortBy: LeaderboardSort
): Promise<LeaderboardEntry[]> {
  const upstash = getUpstashConfig();

  if (upstash) {
    const raw = await upstashCommand<string[] | Record<string, string> | null>(
      upstash,
      ["HGETALL", squadRedisKey(groupHash)]
    );
    const entries: LeaderboardEntry[] = [];
    if (Array.isArray(raw)) {
      for (let i = 1; i < raw.length; i += 2) {
        entries.push(
          withEstimatedMissedCount(
            decryptJson<LeaderboardEntry>(
              raw[i],
              entryAad(groupHash, raw[i - 1])
            )
          )
        );
      }
    } else if (raw && typeof raw === "object") {
      for (const [memberHash, value] of Object.entries(raw)) {
        entries.push(
          withEstimatedMissedCount(
            decryptJson<LeaderboardEntry>(
              value,
              entryAad(groupHash, memberHash)
            )
          )
        );
      }
    }
    return sortLeaderboardEntries(entries, sortBy);
  }

  const db = await getSqliteDb();
  const rows = db
    .prepare(
      `SELECT member_digest, encrypted_entry
       FROM leaderboard_members_v2
       WHERE group_digest = ?`
    )
    .all(groupHash) as Array<{
    member_digest: string;
    encrypted_entry: string;
  }>;

  return sortLeaderboardEntries(
    rows.map((row) =>
      withEstimatedMissedCount(
        decryptJson<LeaderboardEntry>(
          row.encrypted_entry,
          entryAad(groupHash, row.member_digest)
        )
      )
    ),
    sortBy
  );
}

export async function upsertLeaderboardMember(
  payload: UpsertLeaderboardPayload
): Promise<LeaderboardEntry> {
  const entry = normalizeEntry(payload);
  return upsertByGroupDigest(entry, groupDigest(entry.groupCode));
}

export async function upsertGlobalLeaderboardMember(
  payload: Omit<UpsertLeaderboardPayload, "groupCode">
): Promise<LeaderboardEntry> {
  const entry = normalizeEntry({ ...payload, groupCode: "GLOBAL" });
  return upsertByGroupDigest(entry, globalGroupDigest());
}

async function upsertByGroupDigest(
  entry: LeaderboardEntry,
  groupHash: string
): Promise<LeaderboardEntry> {
  const memberHash = memberDigest(groupHash, entry.memberId);
  const encryptedEntry = encryptJson(
    entry,
    entryAad(groupHash, memberHash)
  );
  const upstash = getUpstashConfig();

  if (upstash) {
    await upstashCommand(upstash, [
      "HSET",
      squadRedisKey(groupHash),
      memberHash,
      encryptedEntry,
    ]);
    return entry;
  }

  const db = await getSqliteDb();
  db.prepare(
    `INSERT INTO leaderboard_members_v2 (
       group_digest, member_digest, encrypted_entry
     ) VALUES (?, ?, ?)
     ON CONFLICT (group_digest, member_digest) DO UPDATE SET
       encrypted_entry = excluded.encrypted_entry`
  ).run(groupHash, memberHash, encryptedEntry);

  return entry;
}

export async function removeLeaderboardMember(
  groupCode: string,
  memberId: string
): Promise<boolean> {
  const safeCode = sanitizeGroupCode(groupCode);
  return removeByGroupDigest(groupDigest(safeCode), memberId);
}

export async function removeOtherSquadMembersWithDisplayName(
  groupCode: string,
  displayName: string,
  keepMemberId: string
): Promise<void> {
  const safeCode = sanitizeGroupCode(groupCode);
  const normalizedName = sanitizeDisplayName(displayName).toLowerCase();
  const duplicateMemberIds = (await listSquadLeaderboard(safeCode))
    .filter(
      (entry) =>
        entry.memberId !== keepMemberId &&
        sanitizeDisplayName(entry.displayName).toLowerCase() === normalizedName
    )
    .map((entry) => entry.memberId);

  await Promise.all(
    duplicateMemberIds.map((memberId) =>
      removeLeaderboardMember(safeCode, memberId)
    )
  );
}

export async function removeGlobalLeaderboardMember(
  memberId: string
): Promise<boolean> {
  return removeByGroupDigest(globalGroupDigest(), memberId);
}

export async function removeOtherGlobalMembersWithDisplayName(
  displayName: string,
  keepMemberId: string
): Promise<void> {
  const normalizedName = sanitizeDisplayName(displayName).toLowerCase();
  const duplicateMemberIds = (await listGlobalLeaderboard())
    .filter(
      (entry) =>
        entry.memberId !== keepMemberId &&
        sanitizeDisplayName(entry.displayName).toLowerCase() === normalizedName
    )
    .map((entry) => entry.memberId);

  await Promise.all(
    duplicateMemberIds.map((memberId) => removeGlobalLeaderboardMember(memberId))
  );
}

async function removeByGroupDigest(
  groupHash: string,
  memberId: string
): Promise<boolean> {
  const safeMemberId = memberId.trim().slice(0, 64);
  const memberHash = memberDigest(groupHash, safeMemberId);
  const upstash = getUpstashConfig();

  if (upstash) {
    const deleted = await upstashCommand<number>(upstash, [
      "HDEL",
      squadRedisKey(groupHash),
      memberHash,
    ]);
    return Number(deleted) > 0;
  }

  const db = await getSqliteDb();
  const result = db
    .prepare(
      `DELETE FROM leaderboard_members_v2
       WHERE group_digest = ? AND member_digest = ?`
    )
    .run(groupHash, memberHash);
  return result.changes > 0;
}
