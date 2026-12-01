import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, SESSION_COOKIE } from "@/lib/auth-session";
import {
  listGlobalLeaderboard,
  removeOtherGlobalMembersWithDisplayName,
  upsertGlobalLeaderboardMember,
} from "@/lib/leaderboard-db";
import type { LeaderboardSort } from "@/types/attendance";

function parseSort(raw: string | null): LeaderboardSort {
  return raw === "highest_pct" ? "highest_pct" : "most_attended";
}

function readCount(body: Record<string, unknown>, key: string): number {
  const value = Number(body[key] ?? 0);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid ${key}.`);
  }
  return value;
}

export async function GET(request: NextRequest) {
  try {
    const sort = parseSort(request.nextUrl.searchParams.get("sort"));
    const entries = await listGlobalLeaderboard(sort);
    return NextResponse.json({ sort, entries });
  } catch (error) {
    console.error("GET /api/leaderboard/global failed:", error);
    return NextResponse.json(
      { error: "Failed to load the global leaderboard." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  try {
    const user = await getCurrentUser(token);
    if (!user) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    }
    if (!user.username) {
      return NextResponse.json(
        { error: "Choose a username to join the global leaderboard." },
        { status: 409 }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }
    const data = body as Record<string, unknown>;
    const sort = parseSort(typeof data.sort === "string" ? data.sort : null);
    const saved = await upsertGlobalLeaderboardMember({
      memberId: user.memberId,
      displayName: user.username,
      attendedCount: readCount(data, "attendedCount"),
      caughtUpCount: readCount(data, "caughtUpCount"),
      missedCount:
        data.missedCount == null ? undefined : readCount(data, "missedCount"),
      totalEligible: readCount(data, "totalEligible"),
      attendancePct: readCount(data, "attendancePct"),
      effectivePct: readCount(data, "effectivePct"),
      currentStreak: readCount(data, "currentStreak"),
      daysAttended: readCount(data, "daysAttended"),
      cancelledCount: readCount(data, "cancelledCount"),
    });
    await removeOtherGlobalMembersWithDisplayName(user.username, user.memberId);
    const entries = await listGlobalLeaderboard(sort);
    return NextResponse.json({ saved, sort, entries });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.startsWith("Invalid ")) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    console.error("POST /api/leaderboard/global failed:", error);
    return NextResponse.json(
      { error: "Failed to sync the global leaderboard." },
      { status: 500 }
    );
  }
}
