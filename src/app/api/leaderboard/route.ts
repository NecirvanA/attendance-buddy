import { NextRequest, NextResponse } from "next/server";
import {
  listSquadLeaderboard,
  removeLeaderboardMember,
  sanitizeGroupCode,
  upsertLeaderboardMember,
} from "@/lib/leaderboard-db";
import type { LeaderboardSort } from "@/types/attendance";

function parseSort(raw: string | null): LeaderboardSort {
  return raw === "highest_pct" ? "highest_pct" : "most_attended";
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const groupCode = sanitizeGroupCode(searchParams.get("groupCode"));
    const sort = parseSort(searchParams.get("sort"));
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
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const memberId = typeof body.memberId === "string" ? body.memberId : "";
    if (!memberId.trim()) {
      return NextResponse.json(
        { error: "memberId is required" },
        { status: 400 }
      );
    }

    const groupCode = sanitizeGroupCode(
      typeof body.groupCode === "string" ? body.groupCode : "WARWICK"
    );
    const sort = parseSort(typeof body.sort === "string" ? body.sort : null);

    const saved = await upsertLeaderboardMember({
      memberId,
      displayName:
        typeof body.displayName === "string"
          ? body.displayName
          : "Warwick Student",
      groupCode,
      attendedCount: Number(body.attendedCount ?? 0),
      caughtUpCount: Number(body.caughtUpCount ?? 0),
      totalEligible: Number(body.totalEligible ?? 0),
      attendancePct: Number(body.attendancePct ?? 0),
      effectivePct: Number(body.effectivePct ?? 0),
      currentStreak: Number(body.currentStreak ?? 0),
      daysAttended: Number(body.daysAttended ?? 0),
    });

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
