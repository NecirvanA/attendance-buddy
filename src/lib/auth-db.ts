import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";
import { decryptJson, encryptJson, keyedDigest } from "@/lib/account-crypto";
import type { StoredAppState } from "@/lib/storage";

export interface UserAccount {
  userId: string;
  email: string;
  username: string;
  memberId: string;
  createdAtMs: number;
}

export interface AuthResult {
  user: UserAccount;
  sessionToken: string;
  expiresAtMs: number;
}

interface StoredAccount extends UserAccount {
  passwordHash: string;
}

interface UpstashConfig {
  url: string;
  token: string;
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_TTL_SECONDS = SESSION_TTL_MS / 1000;
const LOGIN_ATTEMPT_TTL_SECONDS = 15 * 60;
const MAX_LOGIN_ATTEMPTS = 10;
const PASSWORD_ITERATIONS = 600_000;
const PASSWORD_BYTES = 32;

const CREATE_ACCOUNT_SCRIPT = `
if redis.call("EXISTS", KEYS[1]) == 1 then return 0 end
if redis.call("EXISTS", KEYS[2]) == 1 then return -1 end
redis.call("SET", KEYS[1], ARGV[1])
redis.call("SET", KEYS[2], ARGV[1])
redis.call("SET", KEYS[3], ARGV[2])
redis.call("SET", KEYS[4], ARGV[3], "EX", ARGV[4])
redis.call("SADD", KEYS[5], ARGV[5])
redis.call("EXPIRE", KEYS[5], ARGV[4])
return 1
`;

const SET_USERNAME_SCRIPT = `
if redis.call("EXISTS", KEYS[1]) == 1 then return 0 end
if redis.call("GET", KEYS[2]) ~= ARGV[3] then return -1 end
redis.call("SET", KEYS[1], ARGV[1])
redis.call("SET", KEYS[2], ARGV[2])
return 1
`;

const RECORD_FAILED_LOGIN_SCRIPT = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then redis.call("EXPIRE", KEYS[1], ARGV[1]) end
return count
`;

const SIGN_IN_SCRIPT = `
redis.call("SET", KEYS[1], ARGV[1], "EX", ARGV[2])
redis.call("SADD", KEYS[2], ARGV[3])
redis.call("EXPIRE", KEYS[2], ARGV[2])
redis.call("DEL", KEYS[3])
return 1
`;

let legacyCleanupPromise: Promise<void> | null = null;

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

async function cleanLegacyUpstashAuthData(config: UpstashConfig): Promise<void> {
  const marker = "wabuddy:v2:legacy-auth-cleaned";
  const lock = "wabuddy:v2:legacy-auth-cleanup-lock";
  const status = await upstashCommand<string | null>(config, [
    "GET",
    marker,
  ]);
  if (status === "done") return;
  const acquired = await upstashCommand<string | null>(config, [
    "SET",
    lock,
    "1",
    "EX",
    300,
    "NX",
  ]);
  if (acquired !== "OK") return;

  try {
    for (const pattern of [
      "wabuddy:user:*",
      "wabuddy:username:*",
      "wabuddy:session:*",
      "wabuddy:memberlink:*",
      "wabuddy:account:*",
      "wabuddy:account-email:*",
      "wabuddy:account-state:*",
      "wabuddy:verification:*",
      "wabuddy:verification-attempts:*",
      "wabuddy:verification-cooldown:*",
      "wabuddy:squad:*",
    ]) {
      let cursor = "0";
      do {
        const [nextCursor, keys] = await upstashCommand<[string, string[]]>(
          config,
          ["SCAN", cursor, "MATCH", pattern, "COUNT", 100]
        );
        if (keys.length > 0) {
          await upstashCommand(config, ["DEL", ...keys]);
        }
        cursor = nextCursor;
      } while (cursor !== "0");
    }
    await upstashCommand(config, ["SET", marker, "done"]);
  } finally {
    await upstashCommand(config, ["DEL", lock]);
  }
}

async function ensureLegacyDataRemoved(): Promise<void> {
  if (!legacyCleanupPromise) {
    legacyCleanupPromise = (async () => {
      const upstash = getUpstashConfig();
      if (upstash) {
        await cleanLegacyUpstashAuthData(upstash);
        return;
      }
      const db = await getSqliteDb();
      db.exec(`
        DROP TABLE IF EXISTS users;
        DROP TABLE IF EXISTS sessions;
        DROP TABLE IF EXISTS member_links;
        DROP TABLE IF EXISTS email_verification_codes;
        DROP TABLE IF EXISTS email_verification_cooldowns;
        DROP TABLE IF EXISTS account_states;
      `);
      db.exec("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;");
    })().catch((error: unknown) => {
      legacyCleanupPromise = null;
      throw error;
    });
  }
  await legacyCleanupPromise;
}

function emailDigest(email: string): string {
  return keyedDigest("account-email-v2", email);
}

function accountKey(userId: string): string {
  return `wabuddy:v2:account:${userId}`;
}

function emailIndexKey(digest: string): string {
  return `wabuddy:v2:email:${digest}`;
}

function usernameIndexKey(digest: string): string {
  return `wabuddy:v2:username:${digest}`;
}

function sessionKey(token: string): string {
  return `wabuddy:v2:session:${token}`;
}

function userSessionsKey(userId: string): string {
  return `wabuddy:v2:user-sessions:${userId}`;
}

function accountStateKey(userId: string): string {
  return `wabuddy:v2:account-state:${userId}`;
}

function loginAttemptsKey(digest: string): string {
  return `wabuddy:v2:login-attempts:${digest}`;
}

function newUser(
  email: string,
  username: string,
  passwordHash: string
): StoredAccount {
  return {
    userId: `u-${crypto.randomUUID()}`,
    email,
    username,
    memberId: `w-${crypto.randomUUID().slice(0, 12)}`,
    createdAtMs: Date.now(),
    passwordHash,
  };
}

function makeSessionToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

function resolveSqlitePath(): string {
  if (process.env.DATABASE_PATH) {
    return path.join(path.dirname(process.env.DATABASE_PATH), "auth.db");
  }
  const localDir = path.join(process.cwd(), ".data");
  fs.mkdirSync(localDir, { recursive: true });
  return path.join(localDir, "auth.db");
}

let sqliteDb: DatabaseSyncType | null = null;

async function getSqliteDb(): Promise<DatabaseSyncType> {
  if (sqliteDb) return sqliteDb;
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(resolveSqlitePath());
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA secure_delete = ON;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS accounts_v2 (
      user_id TEXT PRIMARY KEY,
      email_digest TEXT NOT NULL UNIQUE,
      username_digest TEXT UNIQUE,
      encrypted_account TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auth_sessions_v2 (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES accounts_v2(user_id) ON DELETE CASCADE,
      expires_at_ms INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_v2_user
      ON auth_sessions_v2 (user_id);
    CREATE TABLE IF NOT EXISTS account_states_v2 (
      user_id TEXT PRIMARY KEY REFERENCES accounts_v2(user_id) ON DELETE CASCADE,
      encrypted_state TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS login_attempts_v2 (
      email_digest TEXT PRIMARY KEY,
      failed_attempts INTEGER NOT NULL,
      window_start_ms INTEGER NOT NULL
    );
  `);
  const accountColumns = db
    .prepare("PRAGMA table_info(accounts_v2)")
    .all() as Array<{ name: string }>;
  if (!accountColumns.some((column) => column.name === "username_digest")) {
    db.exec("ALTER TABLE accounts_v2 ADD COLUMN username_digest TEXT");
  }
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_v2_username ON accounts_v2 (username_digest)"
  );
  sqliteDb = db;
  return db;
}

function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(
      password,
      salt,
      PASSWORD_ITERATIONS,
      PASSWORD_BYTES,
      "sha256",
      (error, derivedKey) => {
        if (error) reject(error);
        else resolve(derivedKey);
      }
    );
  });
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await derivePassword(password, salt);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

async function passwordMatches(
  password: string,
  storedHash: string | null
): Promise<boolean> {
  const [saltHex, hashHex] = storedHash?.split(":") ?? [];
  const validFormat =
    typeof saltHex === "string" &&
    /^[\da-f]{32}$/i.test(saltHex) &&
    typeof hashHex === "string" &&
    /^[\da-f]{64}$/i.test(hashHex);
  const salt = validFormat ? Buffer.from(saltHex, "hex") : Buffer.alloc(16, 0x7b);
  const expected = validFormat
    ? Buffer.from(hashHex, "hex")
    : Buffer.alloc(PASSWORD_BYTES, 0x45);
  const actual = await derivePassword(password, salt);
  return (
    validFormat &&
    actual.length === expected.length &&
    crypto.timingSafeEqual(actual, expected)
  );
}

export function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email address.");
  }
  return email;
}

export function normalizeUsername(value: string): string {
  const username = value.trim();
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
    throw new Error(
      "Username must be 3–20 characters using only letters, numbers, and underscores."
    );
  }
  return username;
}

function usernameDigest(username: string): string {
  return keyedDigest("account-username-v2", username.toLowerCase());
}

function validatePassword(password: string): void {
  if (password.length < 12) {
    throw new Error("Password must be at least 12 characters.");
  }
  if (password.length > 128) {
    throw new Error("Password must be 128 characters or fewer.");
  }
}

function serializeAccount(account: StoredAccount): string {
  return encryptJson(account, `account:${account.userId}`);
}

function parseAccount(encrypted: string, userId: string): StoredAccount {
  return decryptJson<StoredAccount>(encrypted, `account:${userId}`);
}

function publicUser(account: StoredAccount): UserAccount {
  return {
    userId: account.userId,
    email: account.email,
    username: account.username ?? "",
    memberId: account.memberId,
    createdAtMs: account.createdAtMs,
  };
}

async function createSession(
  userId: string,
  token: string,
  expiresAtMs: number,
  digest: string
): Promise<void> {
  const upstash = getUpstashConfig();
  if (upstash) {
    await upstashCommand(upstash, [
      "EVAL",
      SIGN_IN_SCRIPT,
      3,
      sessionKey(token),
      userSessionsKey(userId),
      loginAttemptsKey(digest),
      JSON.stringify({ userId, expiresAtMs }),
      SESSION_TTL_SECONDS,
      token,
    ]);
    return;
  }
  const db = await getSqliteDb();
  db.prepare(
    "INSERT INTO auth_sessions_v2 (token, user_id, expires_at_ms) VALUES (?, ?, ?)"
  ).run(token, userId, expiresAtMs);
}

export async function signUp(
  rawEmail: string,
  rawUsername: string,
  password: string
): Promise<AuthResult> {
  const email = normalizeEmail(rawEmail);
  const username = normalizeUsername(rawUsername);
  validatePassword(password);
  const digest = emailDigest(email);
  const nameDigest = usernameDigest(username);
  await ensureLegacyDataRemoved();
  const passwordHash = await hashPassword(password);
  const account = newUser(email, username, passwordHash);
  const encryptedAccount = serializeAccount(account);
  const token = makeSessionToken();
  const expiresAtMs = Date.now() + SESSION_TTL_MS;
  const session = JSON.stringify({ userId: account.userId, expiresAtMs });
  const upstash = getUpstashConfig();

  if (upstash) {
    const created = await upstashCommand<number>(upstash, [
      "EVAL",
      CREATE_ACCOUNT_SCRIPT,
      5,
      emailIndexKey(digest),
      usernameIndexKey(nameDigest),
      accountKey(account.userId),
      sessionKey(token),
      userSessionsKey(account.userId),
      account.userId,
      encryptedAccount,
      session,
      SESSION_TTL_SECONDS,
      token,
    ]);
    if (created === 0) {
      throw new Error("An account with this email already exists.");
    }
    if (created !== 1) {
      throw new Error("That username is already taken.");
    }
  } else {
    const db = await getSqliteDb();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(
        "INSERT INTO accounts_v2 (user_id, email_digest, username_digest, encrypted_account) VALUES (?, ?, ?, ?)"
      ).run(account.userId, digest, nameDigest, encryptedAccount);
      db.prepare(
        "INSERT INTO auth_sessions_v2 (token, user_id, expires_at_ms) VALUES (?, ?, ?)"
      ).run(token, account.userId, expiresAtMs);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      if (error instanceof Error && error.message.includes("UNIQUE")) {
        const existingEmail = await getAccountByDigest(digest);
        if (existingEmail) {
          throw new Error("An account with this email already exists.");
        }
        throw new Error("That username is already taken.");
      }
      throw error;
    }
  }

  return { user: publicUser(account), sessionToken: token, expiresAtMs };
}

export async function setAccountUsername(
  userId: string,
  rawUsername: string
): Promise<UserAccount> {
  const username = normalizeUsername(rawUsername);
  const nameDigest = usernameDigest(username);
  const upstash = getUpstashConfig();
  if (upstash) {
    const key = accountKey(userId);
    const existing = await upstashCommand<string | null>(upstash, [
      "GET",
      key,
    ]);
    if (!existing) throw new Error("Account not found.");
    const account = parseAccount(existing, userId);
    if (account.username) {
      if (account.username.toLowerCase() === username.toLowerCase()) {
        return publicUser(account);
      }
      throw new Error("Username is already set.");
    }
    const updatedAccount = { ...account, username };
    const result = await upstashCommand<number>(upstash, [
      "EVAL",
      SET_USERNAME_SCRIPT,
      2,
      usernameIndexKey(nameDigest),
      key,
      userId,
      serializeAccount(updatedAccount),
      existing,
    ]);
    if (result === 0) throw new Error("That username is already taken.");
    if (result !== 1) throw new Error("Username is already set.");
    return publicUser(updatedAccount);
  }

  const db = await getSqliteDb();
  const row = db
    .prepare(
      "SELECT encrypted_account, username_digest FROM accounts_v2 WHERE user_id = ?"
    )
    .get(userId) as
    | { encrypted_account: string; username_digest: string | null }
    | undefined;
  if (!row) throw new Error("Account not found.");
  const account = parseAccount(row.encrypted_account, userId);
  if (row.username_digest) {
    if (account.username?.toLowerCase() === username.toLowerCase()) {
      return publicUser(account);
    }
    throw new Error("Username is already set.");
  }
  const updatedAccount = { ...account, username };
  try {
    const result = db
      .prepare(
        `UPDATE accounts_v2
         SET username_digest = ?, encrypted_account = ?
         WHERE user_id = ? AND username_digest IS NULL`
      )
      .run(nameDigest, serializeAccount(updatedAccount), userId);
    if (result.changes !== 1) throw new Error("Username is already set.");
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE")) {
      throw new Error("That username is already taken.");
    }
    throw error;
  }
  return publicUser(updatedAccount);
}

async function getAccountByDigest(
  digest: string
): Promise<StoredAccount | null> {
  const upstash = getUpstashConfig();
  if (upstash) {
    const userId = await upstashCommand<string | null>(upstash, [
      "GET",
      emailIndexKey(digest),
    ]);
    if (!userId) return null;
    const encrypted = await upstashCommand<string | null>(upstash, [
      "GET",
      accountKey(userId),
    ]);
    if (!encrypted) return null;
    return parseAccount(encrypted, userId);
  }
  const db = await getSqliteDb();
  const row = db
    .prepare(
      "SELECT user_id, encrypted_account FROM accounts_v2 WHERE email_digest = ?"
    )
    .get(digest) as
    | { user_id: string; encrypted_account: string }
    | undefined;
  return row ? parseAccount(row.encrypted_account, row.user_id) : null;
}

async function loginIsLocked(digest: string): Promise<boolean> {
  const upstash = getUpstashConfig();
  if (upstash) {
    const attempts = await upstashCommand<string | null>(upstash, [
      "GET",
      loginAttemptsKey(digest),
    ]);
    return Number(attempts ?? 0) >= MAX_LOGIN_ATTEMPTS;
  }
  const db = await getSqliteDb();
  const row = db
    .prepare(
      "SELECT failed_attempts, window_start_ms FROM login_attempts_v2 WHERE email_digest = ?"
    )
    .get(digest) as
    | { failed_attempts: number; window_start_ms: number }
    | undefined;
  if (!row) return false;
  if (Date.now() - row.window_start_ms >= LOGIN_ATTEMPT_TTL_SECONDS * 1000) {
    db.prepare("DELETE FROM login_attempts_v2 WHERE email_digest = ?").run(digest);
    return false;
  }
  return row.failed_attempts >= MAX_LOGIN_ATTEMPTS;
}

async function recordFailedLogin(digest: string): Promise<void> {
  const upstash = getUpstashConfig();
  if (upstash) {
    await upstashCommand(upstash, [
      "EVAL",
      RECORD_FAILED_LOGIN_SCRIPT,
      1,
      loginAttemptsKey(digest),
      LOGIN_ATTEMPT_TTL_SECONDS,
    ]);
    return;
  }
  const db = await getSqliteDb();
  const now = Date.now();
  db.prepare(
    `INSERT INTO login_attempts_v2 (email_digest, failed_attempts, window_start_ms)
     VALUES (?, 1, ?)
     ON CONFLICT(email_digest) DO UPDATE SET
       failed_attempts = CASE
         WHEN ? - window_start_ms >= ? THEN 1
         ELSE failed_attempts + 1
       END,
       window_start_ms = CASE
         WHEN ? - window_start_ms >= ? THEN ?
         ELSE window_start_ms
       END`
  ).run(
    digest,
    now,
    now,
    LOGIN_ATTEMPT_TTL_SECONDS * 1000,
    now,
    LOGIN_ATTEMPT_TTL_SECONDS * 1000,
    now
  );
}

async function clearFailedLogins(digest: string): Promise<void> {
  const upstash = getUpstashConfig();
  if (upstash) {
    await upstashCommand(upstash, ["DEL", loginAttemptsKey(digest)]);
    return;
  }
  const db = await getSqliteDb();
  db.prepare("DELETE FROM login_attempts_v2 WHERE email_digest = ?").run(digest);
}

export async function signIn(
  rawEmail: string,
  password: string
): Promise<AuthResult> {
  const email = normalizeEmail(rawEmail);
  if (!password || password.length > 128) {
    throw new Error("Invalid email or password.");
  }
  const digest = emailDigest(email);
  await ensureLegacyDataRemoved();
  if (await loginIsLocked(digest)) {
    throw new Error("Too many failed sign-in attempts. Try again in 15 minutes.");
  }

  const account = await getAccountByDigest(digest);
  const matches = await passwordMatches(password, account?.passwordHash ?? null);
  if (!account || !matches) {
    await recordFailedLogin(digest);
    throw new Error("Invalid email or password.");
  }

  const token = makeSessionToken();
  const expiresAtMs = Date.now() + SESSION_TTL_MS;
  await createSession(account.userId, token, expiresAtMs, digest);
  await clearFailedLogins(digest);
  return { user: publicUser(account), sessionToken: token, expiresAtMs };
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
      await upstashCommand(upstash, [
        "DEL",
        sessionKey(token),
      ]);
      await upstashCommand(upstash, [
        "SREM",
        userSessionsKey(session.userId),
        token,
      ]);
      return null;
    }
    const encrypted = await upstashCommand<string | null>(upstash, [
      "GET",
      accountKey(session.userId),
    ]);
    if (!encrypted) return null;
    return publicUser(parseAccount(encrypted, session.userId));
  }

  const db = await getSqliteDb();
  const row = db
    .prepare(
      `SELECT s.user_id, a.encrypted_account
       FROM auth_sessions_v2 s
       JOIN accounts_v2 a ON a.user_id = s.user_id
       WHERE s.token = ? AND s.expires_at_ms >= ?`
    )
    .get(token, Date.now()) as
    | { user_id: string; encrypted_account: string }
    | undefined;
  if (!row) {
    db.prepare(
      "DELETE FROM auth_sessions_v2 WHERE token = ? AND expires_at_ms < ?"
    ).run(token, Date.now());
    return null;
  }
  return publicUser(parseAccount(row.encrypted_account, row.user_id));
}

export async function destroySession(token: string): Promise<void> {
  const upstash = getUpstashConfig();
  if (upstash) {
    const sessionJson = await upstashCommand<string | null>(upstash, [
      "GET",
      sessionKey(token),
    ]);
    if (sessionJson) {
      const session = JSON.parse(sessionJson) as { userId: string };
      await upstashCommand(upstash, [
        "SREM",
        userSessionsKey(session.userId),
        token,
      ]);
    }
    await upstashCommand(upstash, ["DEL", sessionKey(token)]);
    return;
  }
  const db = await getSqliteDb();
  db.prepare("DELETE FROM auth_sessions_v2 WHERE token = ?").run(token);
}

export async function getAccountState(
  userId: string
): Promise<StoredAppState | null> {
  const upstash = getUpstashConfig();
  if (upstash) {
    const encrypted = await upstashCommand<string | null>(upstash, [
      "GET",
      accountStateKey(userId),
    ]);
    return encrypted
      ? decryptJson<StoredAppState>(encrypted, `state:${userId}`)
      : null;
  }
  const db = await getSqliteDb();
  const row = db
    .prepare("SELECT encrypted_state FROM account_states_v2 WHERE user_id = ?")
    .get(userId) as { encrypted_state: string } | undefined;
  return row
    ? decryptJson<StoredAppState>(row.encrypted_state, `state:${userId}`)
    : null;
}

export async function saveAccountState(
  userId: string,
  state: StoredAppState
): Promise<void> {
  const encrypted = encryptJson(state, `state:${userId}`);
  const upstash = getUpstashConfig();
  if (upstash) {
    await upstashCommand(upstash, [
      "SET",
      accountStateKey(userId),
      encrypted,
    ]);
    return;
  }
  const db = await getSqliteDb();
  db.prepare(
    `INSERT INTO account_states_v2 (user_id, encrypted_state) VALUES (?, ?)
     ON CONFLICT(user_id) DO UPDATE SET encrypted_state = excluded.encrypted_state`
  ).run(userId, encrypted);
}

export async function deleteAccount(userId: string): Promise<void> {
  const upstash = getUpstashConfig();
  if (upstash) {
    const encrypted = await upstashCommand<string | null>(upstash, [
      "GET",
      accountKey(userId),
    ]);
    if (!encrypted) return;
    const account = parseAccount(encrypted, userId);
    const digest = emailDigest(account.email);
    const tokens = await upstashCommand<string[]>(upstash, [
      "SMEMBERS",
      userSessionsKey(userId),
    ]);
    await upstashCommand(upstash, [
      "DEL",
      emailIndexKey(digest),
      ...(account.username
        ? [usernameIndexKey(usernameDigest(account.username))]
        : []),
      accountKey(userId),
      accountStateKey(userId),
      userSessionsKey(userId),
      loginAttemptsKey(digest),
      ...tokens.map(sessionKey),
    ]);
    return;
  }
  const db = await getSqliteDb();
  db.prepare("DELETE FROM accounts_v2 WHERE user_id = ?").run(userId);
}
