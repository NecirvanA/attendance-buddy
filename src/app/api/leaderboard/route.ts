import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, SESSION_COOKIE } from "@/lib/auth-session";
import {
  listSquadLeaderboard,
  removeOtherSquadMembersWithDisplayName,
  removeLeaderboardMember,
  sanitizeGroupCode,
  upsertLeaderboardMember,
} from "@/lib/leaderboard-db";
import type { LeaderboardSort } from "@/types/attendance";

function parseSort(raw: string | null): LeaderboardSort {
  return raw === "highest_pct" ? "highest_pct" : "most_attended";
}

async function removeLegacyBetaNecirvan(
  email: string,
  memberId: string
): Promise<void> {
  if (email.trim().toLowerCase() !== "necirvansky@gmail.com") return;
  await removeOtherSquadMembersWithDisplayName("BETA", "Necirvan", memberId);
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const groupCode = sanitizeGroupCode(searchParams.get("groupCode"));
    const sort = parseSort(searchParams.get("sort"));
    const token = request.cookies.get(SESSION_COOKIE)?.value;
    const user = await getCurrentUser(token);
    if (user) {
      await removeLegacyBetaNecirvan(user.email, user.memberId);
    }
    const entries = await listSquadLeaderboard(groupCode, sort);
    return NextResponse.json({ groupCode, sort, entries });
  } catch (err) {
    console.error("GET /api/leaderboard failed:", err);
    return NextResponse.json(
      { error: "Failed to load leaderboard" },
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
        { error: "Choose a username to join the friend leaderboard." },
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

    const groupCode = sanitizeGroupCode(
      typeof data.groupCode === "string" ? data.groupCode : "WARWICK"
    );
    const sort = parseSort(typeof data.sort === "string" ? data.sort : null);

    const saved = await upsertLeaderboardMember({
      memberId: user.memberId,
      displayName: user.username,
      groupCode,
      attendedCount: Number(data.attendedCount ?? 0),
      caughtUpCount: Number(data.caughtUpCount ?? 0),
      missedCount:
        data.missedCount == null ? undefined : Number(data.missedCount),
      totalEligible: Number(data.totalEligible ?? 0),
      attendancePct: Number(data.attendancePct ?? 0),
      effectivePct: Number(data.effectivePct ?? 0),
      currentStreak: Number(data.currentStreak ?? 0),
      daysAttended: Number(data.daysAttended ?? 0),
      cancelledCount: Number(data.cancelledCount ?? 0),
    });

    await removeOtherSquadMembersWithDisplayName(
      groupCode,
      user.username,
      user.memberId
    );
    await removeLegacyBetaNecirvan(user.email, user.memberId);
    const entries = await listSquadLeaderboard(groupCode, sort);
    return NextResponse.json({ saved, groupCode, sort, entries });
  } catch (err) {
    console.error("POST /api/leaderboard failed:", err);
    return NextResponse.json(
      { error: "Failed to sync leaderboard entry" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const groupCode = sanitizeGroupCode(searchParams.get("groupCode"));
    const memberId = searchParams.get("memberId") ?? "";
    if (!memberId.trim()) {
      return NextResponse.json(
        { error: "memberId is required" },
        { status: 400 }
      );
    }
    const removed = await removeLeaderboardMember(groupCode, memberId);
    const entries = await listSquadLeaderboard(groupCode, "most_attended");
    return NextResponse.json({ removed, groupCode, entries });
  } catch (err) {
    console.error("DELETE /api/leaderboard failed:", err);
    return NextResponse.json(
      { error: "Failed to remove leaderboard entry" },
      { status: 500 }
    );
  }
}
