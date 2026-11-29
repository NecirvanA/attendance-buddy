import { NextRequest, NextResponse } from "next/server";
import { setAccountUsername } from "@/lib/auth-db";
import { getCurrentUser, SESSION_COOKIE } from "@/lib/auth-session";

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser(
      request.cookies.get(SESSION_COOKIE)?.value
    );
    if (!user) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    }
    const username =
      body && typeof body === "object" && "username" in body &&
      typeof body.username === "string"
        ? body.username
        : "";

    const updatedUser = await setAccountUsername(user.userId, username);
    return NextResponse.json({ user: updatedUser });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.startsWith("Username must")) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    if (message.includes("already taken") || message.includes("already set")) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    console.error("POST /api/auth/username failed:", error);
    return NextResponse.json(
      { error: "Could not save your username." },
      { status: 500 }
    );
  }
}
