import { NextRequest, NextResponse } from "next/server";
import { getAccountState, saveAccountState } from "@/lib/auth-db";
import { getCurrentUser, SESSION_COOKIE } from "@/lib/auth-session";
import { createDefaultAppState, type StoredAppState } from "@/lib/storage";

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
