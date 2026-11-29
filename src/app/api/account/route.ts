import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import {
  deleteAccount,
  getAccountState,
  saveAccountState,
} from "@/lib/auth-db";
import { getCurrentUser, SESSION_COOKIE } from "@/lib/auth-session";
import { createDefaultAppState, type StoredAppState } from "@/lib/storage";
import {
  removeGlobalLeaderboardMember,
  removeLeaderboardMember,
} from "@/lib/leaderboard-db";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isStoredAppState(value: unknown): value is StoredAppState {
  if (!isRecord(value) || !isRecord(value.settings)) return false;
  return (
    value.version === 2 &&
    Array.isArray(value.sessions) &&
    isRecord(value.records) &&
    Array.isArray(value.pings) &&
    typeof value.trackingStartMs === "number" &&
    Number.isFinite(value.trackingStartMs)
  );
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  try {
    const user = await getCurrentUser(token);
    if (!user) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    }
    const state =
      (await getAccountState(user.userId)) ??
      createDefaultAppState(user.memberId, Date.now());
    state.settings.memberId = user.memberId;
    return NextResponse.json({ state });
  } catch (error) {
    console.error("GET /api/account failed:", error);
    return NextResponse.json(
      { error: "Could not load your account data." },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  try {
    const user = await getCurrentUser(token);
    if (!user) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    }
    const raw = await request.text();
    if (raw.length > 2_000_000) {
      return NextResponse.json(
        { error: "Account data is too large." },
        { status: 413 }
      );
    }
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: "Invalid account data." }, { status: 400 });
    }
    const state = isRecord(body) ? body.state : undefined;
    if (!isStoredAppState(state)) {
      return NextResponse.json({ error: "Invalid account data." }, { status: 400 });
    }

    const safeState: StoredAppState = {
      ...state,
      pings: state.pings.map((ping) => ({
        id: ping.id,
        timestampMs: ping.timestampMs,
        isOnCampus: ping.isOnCampus,
        ...(ping.zoneId ? { zoneId: ping.zoneId } : {}),
        ...(ping.zoneName ? { zoneName: ping.zoneName } : {}),
        ...(typeof ping.simulated === "boolean"
          ? { simulated: ping.simulated }
          : {}),
      })),
      records: Object.fromEntries(
        Object.entries(state.records).map(([id, record]) => {
          const verifiedCampus = isRecord(record.verifiedCampus)
            ? {
                zoneId: record.verifiedCampus.zoneId,
                zoneName: record.verifiedCampus.zoneName,
                pingAtMs: record.verifiedCampus.pingAtMs,
                ...(typeof record.verifiedCampus.simulated === "boolean"
                  ? { simulated: record.verifiedCampus.simulated }
                  : {}),
              }
            : undefined;
          return [
            id,
            {
              ...record,
              ...(verifiedCampus ? { verifiedCampus } : {}),
            },
          ];
        })
      ),
      settings: {
        ...state.settings,
        memberId: user.memberId,
      },
    };
    await saveAccountState(user.userId, safeState);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("PUT /api/account failed:", error);
    return NextResponse.json(
      { error: "Could not save your account data." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  try {
    const user = await getCurrentUser(token);
    if (!user) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    }

    const state = await getAccountState(user.userId);
    if (state) {
      await removeLeaderboardMember(
        state.settings.groupCode,
        user.memberId
      );
    }
    await removeGlobalLeaderboardMember(user.memberId);
    await deleteAccount(user.userId);
    const cookieStore = await cookies();
    cookieStore.delete(SESSION_COOKIE);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/account failed:", error);
    return NextResponse.json(
      { error: "Could not delete the account. Please try again." },
      { status: 500 }
    );
  }
}
