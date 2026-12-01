import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

import {
  applyCampusPingToSessions,
  evaluateWarwickCampusLocation,
  isWithinAttendanceWindow,
  isWithinTwoHoursBeforeLecture,
  TWO_HOURS_MS,
} from "@/lib/campus-geofence";
import {
  parseWarwickIcs,
} from "@/lib/ics-parser";
import {
  computeOverallAndModuleStats,
  getLeaderboardRanks,
  sortLeaderboardEntries,
} from "@/lib/stats";
import { createDefaultAppState, migrateRecordsToV2 } from "@/lib/storage";
import {
  deleteAccount,
  getAccountState,
  normalizeEmail,
  normalizeUsername,
  setAccountUsername,
  signIn,
  signUp,
  saveAccountState,
  validateSession,
} from "@/lib/auth-db";

describe("v1 -> v2 storage migration", () => {
  it("drops unverified manual attended marks and keeps everything else", () => {
    const records = {
      manual: { sessionId: "manual", status: "attended", updatedAtMs: 1 },
      verified: {
        sessionId: "verified",
        status: "attended",
        updatedAtMs: 2,
        verifiedCampus: {},
      },
      echo: { sessionId: "echo", status: "echo360", updatedAtMs: 3 },
      missed: { sessionId: "missed", status: "missed", updatedAtMs: 4 },
    } as unknown as Record<string, AttendanceRecord>;

    const migrated = migrateRecordsToV2(records);
    assert.deepEqual(Object.keys(migrated).sort(), ["echo", "missed", "verified"]);
  });

  describe("Email and password accounts", () => {
    it("stores encrypted records/state, authenticates, limits invalid login data, and deletes the account", async () => {
      const previousEnv = {
        databasePath: process.env.DATABASE_PATH,
        encryptionKey: process.env.ACCOUNT_ENCRYPTION_KEY,
        upstashUrl: process.env.UPSTASH_REDIS_REST_URL,
        upstashToken: process.env.UPSTASH_REDIS_REST_TOKEN,
        kvUrl: process.env.KV_REST_API_URL,
        kvToken: process.env.KV_REST_API_TOKEN,
        vercel: process.env.VERCEL,
      };
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "wabuddy-auth-"));
      process.env.DATABASE_PATH = path.join(tempDir, "local.db");
      process.env.ACCOUNT_ENCRYPTION_KEY = "a".repeat(64);
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
      delete process.env.KV_REST_API_URL;
      delete process.env.KV_REST_API_TOKEN;
      delete process.env.VERCEL;

      try {
        const { DatabaseSync } = await import("node:sqlite");
        const legacyDb = new DatabaseSync(path.join(tempDir, "auth.db"));
        legacyDb.exec(`
          CREATE TABLE users (username TEXT);
          CREATE TABLE sessions (token TEXT);
          CREATE TABLE member_links (member_id TEXT);
          CREATE TABLE account_states (user_id TEXT, state_json TEXT);
          CREATE TABLE accounts_v2 (
            user_id TEXT PRIMARY KEY,
            email_digest TEXT NOT NULL UNIQUE,
            encrypted_account TEXT NOT NULL
          );
          INSERT INTO users (username) VALUES ('old@example.com');
        `);
        legacyDb.close();

        assert.equal(normalizeEmail("  STUDENT@EXAMPLE.COM "), "student@example.com");
        assert.equal(normalizeUsername("  Student_1 "), "Student_1");
        const result = await signUp(
          "Student@Example.com",
          "Student_1",
          "correct-horse-battery-staple"
        );
        assert.equal(result.user.email, "student@example.com");
        assert.equal(result.user.username, "Student_1");
        assert.notEqual(result.user.memberId, "");
        assert.equal(
          (await signIn("student@example.com", "correct-horse-battery-staple"))
            .user.username,
          "Student_1"
        );
        assert.equal(
          (await signIn("student@example.com", "correct-horse-battery-staple"))
            .user.userId,
          result.user.userId
        );
        await assert.rejects(
          signIn("student@example.com", "wrong-password"),
          /Invalid email or password/
        );
        await assert.rejects(
          signUp(
            "STUDENT@example.com",
            "DifferentName",
            "another-correct-password"
          ),
          /already exists/
        );
        await assert.rejects(
          signUp(
            "another@example.com",
            "student_1",
            "another-correct-password"
          ),
          /already taken/
        );
        await assert.rejects(
          signUp("invalid@example.com", "bad name", "another-correct-password"),
          /Username must/
        );
        await assert.rejects(
          setAccountUsername(result.user.userId, "AnotherName"),
          /already set/
        );

        const { decryptJson, encryptJson } = await import("@/lib/account-crypto");
        const accountDb = new DatabaseSync(path.join(tempDir, "auth.db"));
        const encryptedLegacy = accountDb
          .prepare("SELECT encrypted_account FROM accounts_v2 WHERE user_id = ?")
          .get(result.user.userId) as { encrypted_account: string };
        const accountWithoutUsername = decryptJson<Record<string, unknown>>(
          encryptedLegacy.encrypted_account,
          `account:${result.user.userId}`
        );
        delete accountWithoutUsername.username;
        accountDb
          .prepare(
            "UPDATE accounts_v2 SET username_digest = NULL, encrypted_account = ? WHERE user_id = ?"
          )
          .run(
            encryptJson(
              accountWithoutUsername,
              `account:${result.user.userId}`
            ),
            result.user.userId
          );
        accountDb.close();
        assert.equal(
          (await signIn("student@example.com", "correct-horse-battery-staple"))
            .user.username,
          ""
        );
        assert.equal(
          (await setAccountUsername(result.user.userId, "Student_1")).username,
          "Student_1"
        );

        const state = createDefaultAppState(result.user.memberId, 1234);
        state.settings.displayName = "private display marker";
        await saveAccountState(result.user.userId, state);
        assert.deepEqual(await getAccountState(result.user.userId), state);
        assert.equal(
          (await validateSession(result.sessionToken))?.userId,
          result.user.userId
        );

        const db = new DatabaseSync(path.join(tempDir, "auth.db"));
        const accountRow = db
          .prepare("SELECT encrypted_account FROM accounts_v2 WHERE user_id = ?")
          .get(result.user.userId) as { encrypted_account: string };
        const stateRow = db
          .prepare("SELECT encrypted_state FROM account_states_v2 WHERE user_id = ?")
          .get(result.user.userId) as { encrypted_state: string };
        assert.equal(accountRow.encrypted_account.includes("student@example.com"), false);
        assert.equal(stateRow.encrypted_state.includes("private display marker"), false);
        assert.throws(() =>
          db.prepare("SELECT username FROM users").get()
        );
        db.close();

        await deleteAccount(result.user.userId);
        assert.equal(await validateSession(result.sessionToken), null);
        assert.equal(await getAccountState(result.user.userId), null);
      } finally {
        for (const [key, value] of [
          ["DATABASE_PATH", previousEnv.databasePath],
          ["ACCOUNT_ENCRYPTION_KEY", previousEnv.encryptionKey],
          ["UPSTASH_REDIS_REST_URL", previousEnv.upstashUrl],
          ["UPSTASH_REDIS_REST_TOKEN", previousEnv.upstashToken],
          ["KV_REST_API_URL", previousEnv.kvUrl],
          ["KV_REST_API_TOKEN", previousEnv.kvToken],
          ["VERCEL", previousEnv.vercel],
        ] as const) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });
});
import { getWarwickTermInfo } from "@/lib/warwick-calendar";
import type {
  AttendanceRecord,
  CampusPing,
  LeaderboardEntry,
} from "@/types/attendance";

describe("Warwick Calendar", () => {
  it("computes Term 1 Week 8 for late Nov 2026", () => {
    const info = getWarwickTermInfo(new Date("2026-11-29T12:00:00Z"));
    assert.equal(info.academicYear, "2026/27");
    assert.equal(info.termShort, "Term 1");
    assert.equal(info.weekNumber, 8);
    assert.equal(info.label, "Term 1 · Week 8");
  });

  it("identifies Christmas vacation cleanly", () => {
    const info = getWarwickTermInfo(new Date("2026-12-25T12:00:00Z"));
    assert.equal(info.isTeachingTerm, false);
    assert.equal(info.termName, "Vacation");
  });
});

describe("Tabula ICS Parser", () => {
  it("parses single, recurring, and cancelled events with Warwick codes", () => {
    const sampleIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//University of Warwick//Tabula//EN",
      "BEGIN:VEVENT",
      "UID:tabula-cs118-01",
      "DTSTART:20261130T100000Z",
      "DTEND:20261130T110000Z",
      "SUMMARY:CS118 Programming for Computer Scientists (Lecture)",
      "LOCATION:OC1.05 (Oculus)",
      "RRULE:FREQ=WEEKLY;COUNT=2",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:tabula-ma137-02",
      "DTSTART:20261130T140000Z",
      "DTEND:20261130T150000Z",
      "SUMMARY:MA137 Mathematical Analysis - Seminar",
      "LOCATION:MS.01",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:tabula-cancelled-03",
      "DTSTART:20261130T160000Z",
      "DTEND:20261130T170000Z",
      "SUMMARY:EC107 Economics Lecture",
      "STATUS:CANCELLED",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const anchor = new Date("2026-11-29T12:00:00Z").getTime();
    const sessions = parseWarwickIcs(sampleIcs, anchor);

    assert.equal(sessions.length, 3);
    assert.equal(sessions[0].moduleCode, "CS118");
    assert.equal(sessions[0].sessionType, "Lecture");
    assert.equal(sessions[0].location, "OC1.05 (Oculus)");
    assert.equal(sessions[1].moduleCode, "MA137");
    assert.equal(sessions[1].sessionType, "Seminar");
    assert.equal(sessions[2].moduleCode, "CS118");
  });

});

describe("Campus Geofence & Strict <=2h Before Lecture Rule", () => {
  it("recognizes Warwick Main, Gibbet Hill, and Westwood campuses", () => {
    const oculus = evaluateWarwickCampusLocation(52.3827, -1.5611, "full_campus");
    assert.equal(oculus.isOnCampus, true);
    assert.equal(oculus.zoneId, "main_campus");

    const wms = evaluateWarwickCampusLocation(52.3748, -1.5506, "full_campus");
    assert.equal(wms.isOnCampus, true);
    assert.equal(wms.zoneId, "gibbet_hill");

    const westwood = evaluateWarwickCampusLocation(52.3865, -1.565, "full_campus");
    assert.equal(westwood.isOnCampus, true);
    assert.equal(westwood.zoneId, "westwood");

    const leamington = evaluateWarwickCampusLocation(52.292, -1.537, "full_campus");
    assert.equal(leamington.isOnCampus, false);
  });

  it("excludes outer campus halls when teaching_core mode is selected", () => {
    // Westwood is outside central teaching core & Gibbet Hill core
    const res = evaluateWarwickCampusLocation(52.3865, -1.565, "teaching_core");
    assert.equal(res.isOnCampus, false);
  });

  it("strictly checks 0 <= lectureStart - pingTime <= 2 hours", () => {
    const lectureStart = new Date("2026-11-30T14:00:00Z").getTime();

    // Exactly 2 hours before -> valid
    assert.equal(
      isWithinTwoHoursBeforeLecture(lectureStart - TWO_HOURS_MS, lectureStart),
      true
    );
    // 45 minutes before -> valid
    assert.equal(
      isWithinTwoHoursBeforeLecture(lectureStart - 45 * 60_000, lectureStart),
      true
    );
    // Exact lecture start -> valid
    assert.equal(isWithinTwoHoursBeforeLecture(lectureStart, lectureStart), true);
    // 2 hours + 1 ms before -> invalid
    assert.equal(
      isWithinTwoHoursBeforeLecture(lectureStart - TWO_HOURS_MS - 1, lectureStart),
      false
    );
    // 1 minute AFTER lecture started -> invalid (strictly before lecture)
    assert.equal(
      isWithinTwoHoursBeforeLecture(lectureStart + 60_000, lectureStart),
      false
    );
  });

  it("allows on-campus check-in through the end of a lecture", () => {
    const start = new Date("2026-11-30T14:00:00Z").getTime();
    const end = start + 60 * 60_000;

    assert.equal(isWithinAttendanceWindow(start - TWO_HOURS_MS, start, end), true);
    assert.equal(isWithinAttendanceWindow(start, start, end), true);
    assert.equal(isWithinAttendanceWindow(start + 30 * 60_000, start, end), true);
    assert.equal(isWithinAttendanceWindow(end - 1, start, end), true);
    assert.equal(isWithinAttendanceWindow(end, start, end), false);
    assert.equal(isWithinAttendanceWindow(end + 1, start, end), false);
  });

  it("auto-marks on-campus sessions in the pre-lecture window and during lecture", () => {
    const base = new Date("2026-11-30T12:00:00Z").getTime();
    const sessions = [
      {
        id: "past",
        uid: "past",
        summary: "Past",
        moduleCode: "CS118",
        moduleName: "CS118",
        sessionType: "Lecture" as const,
        location: "OC1.05",
        description: "",
        startIso: new Date(base - 60 * 60_000).toISOString(),
        endIso: new Date(base).toISOString(),
        startMs: base - 60 * 60_000,
        endMs: base,
      },
      {
        id: "during",
        uid: "during",
        summary: "In progress",
        moduleCode: "CS119",
        moduleName: "CS119",
        sessionType: "Lecture" as const,
        location: "OC1.05",
        description: "",
        startIso: new Date(base - 30 * 60_000).toISOString(),
        endIso: new Date(base + 30 * 60_000).toISOString(),
        startMs: base - 30 * 60_000,
        endMs: base + 30 * 60_000,
      },
      {
        id: "in-window",
        uid: "in-window",
        summary: "Soon",
        moduleCode: "MA137",
        moduleName: "MA137",
        sessionType: "Lecture" as const,
        location: "MS.01",
        description: "",
        startIso: new Date(base + 90 * 60_000).toISOString(),
        endIso: new Date(base + 150 * 60_000).toISOString(),
        startMs: base + 90 * 60_000,
        endMs: base + 150 * 60_000,
      },
      {
        id: "too-far",
        uid: "too-far",
        summary: "Later",
        moduleCode: "ST115",
        moduleName: "ST115",
        sessionType: "Lecture" as const,
        location: "L3",
        description: "",
        startIso: new Date(base + 3 * 60 * 60_000).toISOString(),
        endIso: new Date(base + 4 * 60 * 60_000).toISOString(),
        startMs: base + 3 * 60 * 60_000,
        endMs: base + 4 * 60 * 60_000,
      },
    ];

    const ping: CampusPing = {
      id: "p1",
      timestampMs: base,
      lat: 52.3827,
      lng: -1.5611,
      accuracyMeters: 15,
      isOnCampus: true,
      zoneId: "main_campus",
      zoneName: "Main Campus",
      distanceMeters: 160,
    };

    const existing: Record<string, AttendanceRecord> = {};
    const { updatedRecords, newlyVerifiedSessionIds } =
      applyCampusPingToSessions(ping, sessions, existing);

    assert.deepEqual(newlyVerifiedSessionIds, ["during", "in-window"]);
    assert.equal(updatedRecords["during"]?.status, "attended");
    assert.equal(updatedRecords["in-window"]?.status, "attended");
    assert.equal(updatedRecords["past"], undefined);
    assert.equal(updatedRecords["too-far"], undefined);
  });
});

describe("Stats & Leaderboard Ranking", () => {
  it("computes percentages, safe skips, and sorts leaderboard modes accurately", () => {
    const entries: LeaderboardEntry[] = [
      {
        memberId: "a",
        displayName: "Alex",
        groupCode: "WARWICK",
        attendedCount: 24,
        caughtUpCount: 0,
        totalEligible: 30,
        attendancePct: 80,
        effectivePct: 80,
        currentStreak: 3,
        updatedAtMs: 1,
      },
      {
        memberId: "b",
        displayName: "Bella",
        groupCode: "WARWICK",
        attendedCount: 19,
        caughtUpCount: 1,
        totalEligible: 20,
        attendancePct: 95,
        effectivePct: 100,
        currentStreak: 8,
        updatedAtMs: 1,
      },
      {
        memberId: "c",
        displayName: "Zero",
        groupCode: "WARWICK",
        attendedCount: 0,
        caughtUpCount: 0,
        totalEligible: 0,
        attendancePct: 0,
        effectivePct: 0,
        currentStreak: 0,
        updatedAtMs: 1,
      },
    ];

    const byMostAttended = sortLeaderboardEntries(entries, "most_attended");
    assert.deepEqual(
      byMostAttended.map((e) => e.memberId),
      ["a", "b", "c"]
    );

    const byHighestPct = sortLeaderboardEntries(entries, "highest_pct");
    assert.deepEqual(
      byHighestPct.map((e) => e.memberId),
      ["b", "a", "c"]
    );
  });

  it("uses shared competition ranks after both leaderboard tie-breakers", () => {
    const makeEntry = (
      memberId: string,
      displayName: string,
      attendedCount: number,
      totalEligible: number,
      attendancePct: number,
      currentStreak: number
    ): LeaderboardEntry => ({
      memberId,
      displayName,
      groupCode: "WARWICK",
      attendedCount,
      caughtUpCount: 0,
      totalEligible,
      attendancePct,
      effectivePct: attendancePct,
      currentStreak,
      updatedAtMs: 1,
    });
    const tieEntries: LeaderboardEntry[] = [
      makeEntry("most-tied-a", "Alex", 20, 24, 90, 2),
      makeEntry("most-tied-b", "Bella", 20, 22, 90, 8),
      makeEntry("most-third", "Casey", 20, 25, 85, 0),
      makeEntry("pct-first", "Drew", 19, 19, 100, 0),
    ];

    const byMostAttended = sortLeaderboardEntries(tieEntries, "most_attended");
    const mostRanks = getLeaderboardRanks(byMostAttended, "most_attended");
    assert.deepEqual(
      byMostAttended.map((entry) => entry.memberId),
      ["most-tied-b", "most-tied-a", "most-third", "pct-first"]
    );
    assert.deepEqual(
      byMostAttended.map((entry) => mostRanks.get(entry.memberId)),
      [1, 1, 3, 4]
    );

    const byHighestPct = sortLeaderboardEntries(tieEntries, "highest_pct");
    const pctRanks = getLeaderboardRanks(byHighestPct, "highest_pct");
    assert.deepEqual(
      byHighestPct.map((entry) => entry.memberId),
      ["pct-first", "most-tied-b", "most-tied-a", "most-third"]
    );
    assert.deepEqual(
      byHighestPct.map((entry) => pctRanks.get(entry.memberId)),
      [1, 2, 2, 4]
    );
  });

  it("calculates safe skips and target progress", () => {
    const now = new Date("2026-11-30T18:00:00Z").getTime();
    const sessions = Array.from({ length: 5 }, (_, i) => ({
      id: `s-${i}`,
      uid: `s-${i}`,
      summary: `CS118 Lecture ${i}`,
      moduleCode: "CS118",
      moduleName: "Programming",
      sessionType: "Lecture" as const,
      location: "OC1.05",
      description: "",
      startIso: new Date(now - (5 - i) * 3_600_000).toISOString(),
      endIso: new Date(now - (4 - i) * 3_600_000).toISOString(),
      startMs: now - (5 - i) * 3_600_000,
      endMs: now - (4 - i) * 3_600_000,
    }));

    const records: Record<string, AttendanceRecord> = {};
    for (const s of sessions) {
      records[s.id] = { sessionId: s.id, status: "attended", updatedAtMs: now };
    }

    const { overall } = computeOverallAndModuleStats(sessions, records, 80, now);
    assert.equal(overall.attendedCount, 5);
    assert.equal(overall.totalEligible, 5);
    assert.equal(overall.attendancePct, 100);
    assert.equal(overall.currentStreak, 5);
    assert.equal(overall.safeSkipsLeft, 1); // 5 / 6 = 83.3% >= 80%
  });

  it("ignores unmarked lectures from before the user started tracking", () => {
    const now = new Date("2026-11-30T18:00:00Z").getTime();
    const makeSession = (id: string, startMs: number) => ({
      id,
      uid: id,
      summary: `CS118 ${id}`,
      moduleCode: "CS118",
      moduleName: "Programming",
      sessionType: "Lecture" as const,
      location: "OC1.05",
      description: "",
      startIso: new Date(startMs).toISOString(),
      endIso: new Date(startMs + 3_600_000).toISOString(),
      startMs,
      endMs: startMs + 3_600_000,
    });
    const trackingStartMs = now - 10 * 3_600_000;
    const sessions = [
      makeSession("old-unmarked", now - 48 * 3_600_000),
      makeSession("old-marked", now - 30 * 3_600_000),
      makeSession("new-missed", now - 5 * 3_600_000),
      makeSession("new-attended", now - 3 * 3_600_000),
    ];
    const records: Record<string, AttendanceRecord> = {
      "old-marked": { sessionId: "old-marked", status: "attended", updatedAtMs: now },
      "new-attended": { sessionId: "new-attended", status: "attended", updatedAtMs: now },
    };

    const { overall } = computeOverallAndModuleStats(
      sessions,
      records,
      80,
      now,
      trackingStartMs
    );
    assert.equal(overall.totalEligible, 3);
    assert.equal(overall.missedCount, 1);
    assert.equal(overall.attendedCount, 2);

    const fresh = computeOverallAndModuleStats(sessions, {}, 80, now, now);
    assert.equal(fresh.overall.totalEligible, 0);
    assert.equal(fresh.overall.attendancePct, null);
  });
});

describe("SQLite Leaderboard Persistence", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wabuddy-test-"));
  const dbPath = path.join(tmpDir, "leaderboard.db");
  const previousEncryptionKey = process.env.ACCOUNT_ENCRYPTION_KEY;
  process.env.ACCOUNT_ENCRYPTION_KEY = "b".repeat(64);
  process.env.DATABASE_PATH = dbPath;

  const {
    listGlobalLeaderboard,
    listSquadLeaderboard,
    removeGlobalLeaderboardMember,
    removeOtherGlobalMembersWithDisplayName,
    removeOtherSquadMembersWithDisplayName,
    removeLeaderboardMember,
    upsertGlobalLeaderboardMember,
    upsertLeaderboardMember,
  } = await import("@/lib/leaderboard-db");

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    if (previousEncryptionKey === undefined) {
      delete process.env.ACCOUNT_ENCRYPTION_KEY;
    } else {
      process.env.ACCOUNT_ENCRYPTION_KEY = previousEncryptionKey;
    }
  });

  it("upserts, sorts, and deletes squad members", async () => {
    await upsertLeaderboardMember({
      memberId: "m1",
      displayName: "Sam",
      groupCode: "CS2026",
      attendedCount: 15,
      caughtUpCount: 1,
      missedCount: 2,
      totalEligible: 16,
      attendancePct: 93.8,
      effectivePct: 100,
      currentStreak: 5,
    });
    await upsertLeaderboardMember({
      memberId: "m2",
      displayName: "Jordan",
      groupCode: "CS2026",
      attendedCount: 20,
      caughtUpCount: 0,
      missedCount: 5,
      totalEligible: 25,
      attendancePct: 80,
      effectivePct: 80,
      currentStreak: 2,
    });

    const most = await listSquadLeaderboard("CS2026", "most_attended");
    assert.deepEqual(
      most.map((e) => e.displayName),
      ["Jordan", "Sam"]
    );
    assert.deepEqual(
      most.map((e) => e.missedCount),
      [5, 2]
    );

    const pct = await listSquadLeaderboard("CS2026", "highest_pct");
    assert.deepEqual(
      pct.map((e) => e.displayName),
      ["Sam", "Jordan"]
    );
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(dbPath);
    const stored = db
      .prepare("SELECT encrypted_entry FROM leaderboard_members_v2 LIMIT 1")
      .get() as { encrypted_entry: string };
    assert.equal(stored.encrypted_entry.includes("Jordan"), false);
    assert.equal(stored.encrypted_entry.includes("CS2026"), false);
    db.close();

    const removed = await removeLeaderboardMember("CS2026", "m2");
    assert.equal(removed, true);
    assert.equal(
      (await listSquadLeaderboard("CS2026", "most_attended")).length,
      1
    );

    await upsertLeaderboardMember({
      memberId: "beta-necirvan",
      displayName: "Necirvan",
      groupCode: "BETA",
      attendedCount: 12,
      caughtUpCount: 0,
      totalEligible: 12,
      attendancePct: 100,
      effectivePct: 100,
      currentStreak: 4,
    });
    await upsertLeaderboardMember({
      memberId: "beta-necirvan-legacy",
      displayName: " necirvan ",
      groupCode: "BETA",
      attendedCount: 4,
      caughtUpCount: 0,
      totalEligible: 5,
      attendancePct: 80,
      effectivePct: 80,
      currentStreak: 1,
    });
    await upsertLeaderboardMember({
      memberId: "beta-friend",
      displayName: "Maya",
      groupCode: "BETA",
      attendedCount: 8,
      caughtUpCount: 0,
      totalEligible: 10,
      attendancePct: 80,
      effectivePct: 80,
      currentStreak: 2,
    });
    await removeOtherSquadMembersWithDisplayName(
      "BETA",
      "Necirvan",
      "beta-necirvan"
    );
    assert.deepEqual(
      (await listSquadLeaderboard("BETA")).map((entry) => entry.memberId).sort(),
      ["beta-friend", "beta-necirvan"]
    );

    await upsertGlobalLeaderboardMember({
      memberId: "global-member",
      displayName: "public_name",
      attendedCount: 18,
      caughtUpCount: 0,
      totalEligible: 20,
      attendancePct: 90,
      effectivePct: 90,
      currentStreak: 3,
      daysAttended: 8,
      cancelledCount: 2,
    });
    await upsertGlobalLeaderboardMember({
      memberId: "necirvan-account",
      displayName: "Necirvan",
      attendedCount: 12,
      caughtUpCount: 0,
      totalEligible: 12,
      attendancePct: 100,
      effectivePct: 100,
      currentStreak: 4,
    });
    await upsertGlobalLeaderboardMember({
      memberId: "necirvan-legacy",
      displayName: " necirvan ",
      attendedCount: 2,
      caughtUpCount: 0,
      totalEligible: 3,
      attendancePct: 66.7,
      effectivePct: 66.7,
      currentStreak: 1,
    });
    await upsertLeaderboardMember({
      memberId: "squad-only",
      displayName: "Squad Only",
      groupCode: "GLOBAL",
      attendedCount: 10,
      caughtUpCount: 0,
      totalEligible: 10,
      attendancePct: 100,
      effectivePct: 100,
      currentStreak: 2,
    });
    const global = await listGlobalLeaderboard();
    assert.deepEqual(
      global.map((entry) => entry.memberId).sort(),
      ["global-member", "necirvan-account", "necirvan-legacy"].sort()
    );
    assert.equal(global.find((entry) => entry.memberId === "global-member")?.daysAttended, 8);
    assert.equal(global.find((entry) => entry.memberId === "global-member")?.cancelledCount, 2);
    await removeOtherGlobalMembersWithDisplayName("Necirvan", "necirvan-account");
    const globalAfterCleanup = await listGlobalLeaderboard();
    assert.deepEqual(
      globalAfterCleanup.map((entry) => entry.memberId).sort(),
      ["global-member", "necirvan-account"].sort()
    );
    assert.deepEqual(
      (await listSquadLeaderboard("GLOBAL")).map((entry) => entry.memberId),
      ["squad-only"]
    );
    assert.equal(await removeGlobalLeaderboardMember("global-member"), true);
  });

  it("estimates missed counts for legacy entries and older clients", async () => {
    const { encryptJson, keyedDigest } = await import("@/lib/account-crypto");
    const groupHash = keyedDigest("leaderboard-group-v2", "LEGACY");
    const memberHash = keyedDigest(
      `leaderboard-member-v2:${groupHash}`,
      "legacy-member"
    );
    const legacyEntry = {
      memberId: "legacy-member",
      displayName: "Legacy",
      groupCode: "LEGACY",
      attendedCount: 8,
      caughtUpCount: 1,
      totalEligible: 12,
      attendancePct: 66.7,
      effectivePct: 75,
      currentStreak: 0,
      updatedAtMs: 1,
    };
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(dbPath);
    db.prepare(
      `INSERT INTO leaderboard_members_v2 (
         group_digest, member_digest, encrypted_entry
       ) VALUES (?, ?, ?)`
    ).run(
      groupHash,
      memberHash,
      encryptJson(
        legacyEntry,
        `leaderboard:${groupHash}:${memberHash}`
      )
    );
    db.close();

    const [legacy] = await listSquadLeaderboard("LEGACY");
    assert.equal(legacy.missedCount, 3);

    await upsertLeaderboardMember({
      memberId: "old-client",
      displayName: "Old Client",
      groupCode: "LEGACY",
      attendedCount: 5,
      caughtUpCount: 1,
      totalEligible: 10,
      attendancePct: 50,
      effectivePct: 60,
      currentStreak: 0,
    });
    const oldClient = (await listSquadLeaderboard("LEGACY")).find(
      (entry) => entry.memberId === "old-client"
    );
    assert.equal(oldClient?.missedCount, 4);
  });

  it("uses Upstash Redis REST API when UPSTASH env vars are set", async () => {
    const hashStore = new Map<string, string>();
    const originalFetch = globalThis.fetch;
    process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";

    globalThis.fetch = (async (_url, init) => {
      const cmd = JSON.parse(String(init?.body)) as unknown[];
      const op = String(cmd[0]);
      if (op === "HSET") {
        hashStore.set(String(cmd[2]), String(cmd[3]));
        return new Response(JSON.stringify({ result: 1 }), { status: 200 });
      }
      if (op === "HGETALL") {
        const flat: string[] = [];
        for (const [k, v] of hashStore.entries()) {
          flat.push(k, v);
        }
        return new Response(JSON.stringify({ result: flat }), { status: 200 });
      }
      if (op === "HDEL") {
        const existed = hashStore.delete(String(cmd[2])) ? 1 : 0;
        return new Response(JSON.stringify({ result: existed }), { status: 200 });
      }
      return new Response(JSON.stringify({ result: null }), { status: 200 });
    }) as typeof fetch;

    try {
      await upsertLeaderboardMember({
        memberId: "u1",
        displayName: "Maya",
        groupCode: "CLOUD",
        attendedCount: 11,
        caughtUpCount: 0,
        totalEligible: 12,
        attendancePct: 91.7,
        effectivePct: 91.7,
        currentStreak: 4,
      });

      const list = await listSquadLeaderboard("CLOUD", "highest_pct");
      assert.equal(list.length, 1);
      assert.equal(list[0].displayName, "Maya");
      assert.equal([...hashStore.values()][0].includes("Maya"), false);

      const del = await removeLeaderboardMember("CLOUD", "u1");
      assert.equal(del, true);
      assert.equal((await listSquadLeaderboard("CLOUD", "highest_pct")).length, 0);
    } finally {
      globalThis.fetch = originalFetch;
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
    }
  });
});
