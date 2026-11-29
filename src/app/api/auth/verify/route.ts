import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { verifyEmailCode } from "@/lib/auth-db";
import { SESSION_COOKIE } from "@/lib/auth-session";

const COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const email =
    body && typeof body === "object" && "email" in body &&
    typeof body.email === "string"
      ? body.email
      : "";
  const code =
    body && typeof body === "object" && "code" in body &&
    typeof body.code === "string"
      ? body.code
      : "";

  try {
    const result = await verifyEmailCode(email, code);
    if (!result) {
      return NextResponse.json(
        { error: "That code is invalid or expired. Request a new one and try again." },
        { status: 401 }
      );
    }

    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE, result.sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: COOKIE_MAX_AGE,
    });
    return NextResponse.json({ user: result.user });
  } catch (error) {
    console.error("POST /api/auth/verify failed:", error);
    return NextResponse.json(
      { error: "Could not verify the code. Please try again." },
      { status: 500 }
    );
  }
}
