import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";
import type { StoredAppState } from "@/lib/storage";

export interface UserAccount {
  userId: string;
  email: string;
  memberId: string;
  createdAtMs: number;
}

export interface AuthResult {
  user: UserAccount;
  sessionToken: string;
  expiresAtMs: number;
}

interface UpstashConfig {
  url: string;
  token: string;
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_TTL_SECONDS = SESSION_TTL_MS / 1000;
const VERIFICATION_TTL_SECONDS = 10 * 60;
const EMAIL_COOLDOWN_SECONDS = 60;
const MAX_VERIFICATION_ATTEMPTS = 5;

const VERIFY_CODE_SCRIPT = `
local expected = redis.call("GET", KEYS[1])
if not expected then return -1 end
if expected ~= ARGV[1] then
  local attempts = redis.call("INCR", KEYS[2])
  if attempts == 1 then redis.call("EXPIRE", KEYS[2], ${VERIFICATION_TTL_SECONDS}) end
  if attempts >= ${MAX_VERIFICATION_ATTEMPTS} then
    redis.call("DEL", KEYS[1], KEYS[2])
    return -2
  end
  return 0
end
redis.call("DEL", KEYS[1], KEYS[2])
redis.call("DEL", KEYS[3])
return 1
`;

function getUpstashConfig(): UpstashConfig | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
  if (Boolean(url) !== Boolean(token)) {
    throw new Error("Both Upstash Redis URL and token must be configured.");
  }
  if (url && token) return { url: url.replace(/\/+$/, ""), token };
  if (process.env.VERCEL) {
    throw new Error("Upstash Redis must be configured for account storage on Vercel.");
  }
  return null;
}

async function upstashCommand<T = unknown>(
  config: UpstashConfig,
  command: Array<string | number>
): Promise<T> {
  const response = await fetch(config.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Account storage HTTP ${response.status}`);
  const data = (await response.json()) as { result: T; error?: string };
  if (data.error) throw new Error(`Account storage error: ${data.error}`);
  return data.result;
}

function emailKey(email: string): string {
  return crypto.createHash("sha256").update(email).digest("hex");
}

function accountKey(userId: string): string {
  return `wabuddy:account:${userId}`;
}

function emailIndexKey(email: string): string {
  return `wabuddy:account-email:${emailKey(email)}`;
}

function sessionKey(token: string): string {
  return `wabuddy:session:${token}`;
}

function verificationKey(email: string): string {
  return `wabuddy:verification:${emailKey(email)}`;
}

function attemptsKey(email: string): string {
  return `wabuddy:verification-attempts:${emailKey(email)}`;
}

function rateLimitKey(email: string): string {
  return `wabuddy:verification-cooldown:${emailKey(email)}`;
}

function codeHash(email: string, code: string): string {
  const secret = process.env.AUTH_CODE_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_CODE_SECRET must be set to at least 32 characters.");
  }
  return crypto
    .createHmac("sha256", secret)
    .update(`${email}:${code}`)
    .digest("hex");
}

function hashesMatch(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, "hex");
  const rightBuffer = Buffer.from(right, "hex");
  return (
    leftBuffer.length === rightBuffer.length &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer)
  );
}

function newUser(email: string): UserAccount {
  return {
    userId: `u-${crypto.randomUUID()}`,
    email,
    memberId: `w-${crypto.randomUUID().slice(0, 12)}`,
    createdAtMs: Date.now(),
  };
}

let sqliteDb: DatabaseSyncType | null = null;

function resolveSqlitePath(): string {
  if (process.env.DATABASE_PATH) {
    return path.join(path.dirname(process.env.DATABASE_PATH), "auth.db");
  }
  const localDir = path.join(process.cwd(), ".data");
  fs.mkdirSync(localDir, { recursive: true });
  return path.join(localDir, "auth.db");
}

async function getSqliteDb(): Promise<DatabaseSyncType> {
  if (sqliteDb) return sqliteDb;
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(resolveSqlitePath());
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS accounts (
      user_id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      member_id TEXT NOT NULL UNIQUE,
      created_at_ms INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auth_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at_ms INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions (user_id);
    CREATE TABLE IF NOT EXISTS email_verification_codes (
      email TEXT PRIMARY KEY COLLATE NOCASE,
      code_hash TEXT NOT NULL,
      expires_at_ms INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS email_verification_cooldowns (
      email TEXT PRIMARY KEY COLLATE NOCASE,
      sent_at_ms INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS account_states (
      user_id TEXT PRIMARY KEY,
      state_json TEXT NOT NULL
    );
  `);
  sqliteDb = db;
  return db;
}

export function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw new Error("Enter a valid email address.");
  }
  return email;
}

export async function createVerificationCode(
  rawEmail: string
): Promise<{ email: string; code: string } | null> {
  const email = normalizeEmail(rawEmail);
  const code = crypto.randomInt(100_000, 1_000_000).toString();
  const hash = codeHash(email, code);
  const upstash = getUpstashConfig();

  if (upstash) {
    const limited = await upstashCommand<string | null>(upstash, [
      "SET",
      rateLimitKey(email),
      "1",
      "EX",
      EMAIL_COOLDOWN_SECONDS,
      "NX",
    ]);
    if (limited !== "OK") return null;
    await upstashCommand(upstash, [
      "SET",
      verificationKey(email),
      hash,
      "EX",
      VERIFICATION_TTL_SECONDS,
    ]);
    await upstashCommand(upstash, ["DEL", attemptsKey(email)]);
    return { email, code };
  }

  const db = await getSqliteDb();
  const now = Date.now();
  const cooldown = db
    .prepare("SELECT sent_at_ms FROM email_verification_cooldowns WHERE email = ?")
    .get(email) as { sent_at_ms: number } | undefined;
  if (cooldown && now - cooldown.sent_at_ms < EMAIL_COOLDOWN_SECONDS * 1000) {
    return null;
  }
  db.prepare(
    `INSERT INTO email_verification_cooldowns (email, sent_at_ms) VALUES (?, ?)
     ON CONFLICT(email) DO UPDATE SET sent_at_ms = excluded.sent_at_ms`
  ).run(email, now);
  db.prepare(
    `INSERT INTO email_verification_codes (email, code_hash, expires_at_ms, attempts)
     VALUES (?, ?, ?, 0)
     ON CONFLICT(email) DO UPDATE SET
       code_hash = excluded.code_hash,
       expires_at_ms = excluded.expires_at_ms,
       attempts = 0`
  ).run(email, hash, now + VERIFICATION_TTL_SECONDS * 1000);
  return { email, code };
}

export async function clearVerificationCode(email: string): Promise<void> {
  const upstash = getUpstashConfig();
  if (upstash) {
    await upstashCommand(upstash, [
      "DEL",
      verificationKey(email),
      attemptsKey(email),
      rateLimitKey(email),
    ]);
    return;
  }
  const db = await getSqliteDb();
  db.prepare("DELETE FROM email_verification_codes WHERE email = ?").run(email);
  db.prepare("DELETE FROM email_verification_cooldowns WHERE email = ?").run(email);
}

async function consumeVerificationCode(
  email: string,
  code: string
): Promise<boolean> {
  const submittedHash = codeHash(email, code);
  const upstash = getUpstashConfig();
  if (upstash) {
    const result = await upstashCommand<number>(upstash, [
      "EVAL",
      VERIFY_CODE_SCRIPT,
      3,
      verificationKey(email),
      attemptsKey(email),
      rateLimitKey(email),
      submittedHash,
    ]);
    return result === 1;
  }

  const db = await getSqliteDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const row = db
      .prepare(
        "SELECT code_hash, expires_at_ms, attempts FROM email_verification_codes WHERE email = ?"
      )
      .get(email) as
      | { code_hash: string; expires_at_ms: number; attempts: number }
      | undefined;
    if (!row || row.expires_at_ms < Date.now()) {
      db.prepare("DELETE FROM email_verification_codes WHERE email = ?").run(email);
      db.exec("COMMIT");
      return false;
    }
    if (!hashesMatch(row.code_hash, submittedHash)) {
      if (row.attempts + 1 >= MAX_VERIFICATION_ATTEMPTS) {
        db.prepare("DELETE FROM email_verification_codes WHERE email = ?").run(email);
      } else {
        db.prepare(
          "UPDATE email_verification_codes SET attempts = attempts + 1 WHERE email = ?"
        ).run(email);
      }
      db.exec("COMMIT");
      return false;
    }
    db.prepare("DELETE FROM email_verification_codes WHERE email = ?").run(email);
    db.prepare("DELETE FROM email_verification_cooldowns WHERE email = ?").run(email);
    db.exec("COMMIT");
    return true;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export async function verifyEmailCode(
  rawEmail: string,
  rawCode: string
): Promise<AuthResult | null> {
  const email = normalizeEmail(rawEmail);
  const code = rawCode.trim();
  if (!/^\d{6}$/.test(code)) return null;
  if (!(await consumeVerificationCode(email, code))) return null;

  const token = crypto.randomBytes(32).toString("hex");
  const expiresAtMs = Date.now() + SESSION_TTL_MS;
  const upstash = getUpstashConfig();
  let user: UserAccount;

  if (upstash) {
    const indexedUserId = await upstashCommand<string | null>(upstash, [
      "GET",
      emailIndexKey(email),
    ]);
    if (indexedUserId) {
      const storedUser = await upstashCommand<string | null>(upstash, [
        "GET",
        accountKey(indexedUserId),
      ]);
      if (!storedUser) throw new Error("Account record is missing.");
      user = JSON.parse(storedUser) as UserAccount;
    } else {
      user = newUser(email);
      await upstashCommand(upstash, [
        "SET",
        emailIndexKey(email),
        user.userId,
        "NX",
      ]);
      await upstashCommand(upstash, [
        "SET",
        accountKey(user.userId),
        JSON.stringify(user),
      ]);
    }
    await upstashCommand(upstash, [
      "SET",
      sessionKey(token),
      JSON.stringify({ userId: user.userId, expiresAtMs }),
      "EX",
      SESSION_TTL_SECONDS,
    ]);
  } else {
    const db = await getSqliteDb();
    const row = db
      .prepare("SELECT * FROM accounts WHERE email = ? COLLATE NOCASE")
      .get(email) as Record<string, unknown> | undefined;
    if (row) {
      user = {
        userId: String(row.user_id),
        email: String(row.email),
        memberId: String(row.member_id),
        createdAtMs: Number(row.created_at_ms),
      };
    } else {
      user = newUser(email);
      db.prepare(
        "INSERT INTO accounts (user_id, email, member_id, created_at_ms) VALUES (?, ?, ?, ?)"
      ).run(user.userId, user.email, user.memberId, user.createdAtMs);
    }
    db.prepare(
      "INSERT INTO auth_sessions (token, user_id, expires_at_ms) VALUES (?, ?, ?)"
    ).run(token, user.userId, expiresAtMs);
  }

  return { user, sessionToken: token, expiresAtMs };
}

export async function validateSession(token: string): Promise<UserAccount | null> {
  if (!token) return null;
  const upstash = getUpstashConfig();

  if (upstash) {
    const sessionJson = await upstashCommand<string | null>(upstash, [
      "GET",
      sessionKey(token),
    ]);
    if (!sessionJson) return null;
    const session = JSON.parse(sessionJson) as {
      userId: string;
      expiresAtMs: number;
    };
    if (session.expiresAtMs < Date.now()) {
      await upstashCommand(upstash, ["DEL", sessionKey(token)]);
      return null;
    }
    const userJson = await upstashCommand<string | null>(upstash, [
      "GET",
      accountKey(session.userId),
    ]);
    return userJson ? (JSON.parse(userJson) as UserAccount) : null;
  }

  const db = await getSqliteDb();
  const row = db
    .prepare(
      `SELECT a.user_id, a.email, a.member_id, a.created_at_ms
       FROM auth_sessions s JOIN accounts a ON a.user_id = s.user_id
       WHERE s.token = ? AND s.expires_at_ms >= ?`
    )
    .get(token, Date.now()) as Record<string, unknown> | undefined;
  if (!row) {
    db.prepare("DELETE FROM auth_sessions WHERE token = ? AND expires_at_ms < ?")
      .run(token, Date.now());
    return null;
  }
  return {
    userId: String(row.user_id),
    email: String(row.email),
    memberId: String(row.member_id),
    createdAtMs: Number(row.created_at_ms),
  };
}

export async function destroySession(token: string): Promise<void> {
  const upstash = getUpstashConfig();
  if (upstash) {
    await upstashCommand(upstash, ["DEL", sessionKey(token)]);
    return;
  }
  const db = await getSqliteDb();
  db.prepare("DELETE FROM auth_sessions WHERE token = ?").run(token);
}

export async function getAccountState(
  userId: string
): Promise<StoredAppState | null> {
  const upstash = getUpstashConfig();
  if (upstash) {
    const json = await upstashCommand<string | null>(upstash, [
      "GET",
      `wabuddy:account-state:${userId}`,
    ]);
    return json ? (JSON.parse(json) as StoredAppState) : null;
  }
  const db = await getSqliteDb();
  const row = db
    .prepare("SELECT state_json FROM account_states WHERE user_id = ?")
    .get(userId) as { state_json: string } | undefined;
  return row ? (JSON.parse(row.state_json) as StoredAppState) : null;
}

export async function saveAccountState(
  userId: string,
  state: StoredAppState
): Promise<void> {
  const json = JSON.stringify(state);
  const upstash = getUpstashConfig();
  if (upstash) {
    await upstashCommand(upstash, [
      "SET",
      `wabuddy:account-state:${userId}`,
      json,
    ]);
    return;
  }
  const db = await getSqliteDb();
  db.prepare(
    `INSERT INTO account_states (user_id, state_json) VALUES (?, ?)
     ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json`
  ).run(userId, json);
}
