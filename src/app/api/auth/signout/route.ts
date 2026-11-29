import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { destroySession } from "@/lib/auth-db";
import { SESSION_COOKIE } from "@/lib/auth-session";

export async function POST() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE)?.value;
    if (token) await destroySession(token);
    cookieStore.delete(SESSION_COOKIE);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("POST /api/auth/signout failed:", error);
    return NextResponse.json(
      { error: "Could not sign out. Please try again." },
      { status: 500 }
    );
  }
}
