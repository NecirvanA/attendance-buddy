import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { signIn } from "@/lib/auth-db";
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
  const password =
    body && typeof body === "object" && "password" in body &&
    typeof body.password === "string"
      ? body.password
      : "";

  try {
    const result = await signIn(email, password);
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
    const message = error instanceof Error ? error.message : "";
    if (message.startsWith("Enter a valid")) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    if (message.startsWith("Too many failed")) {
      return NextResponse.json({ error: message }, { status: 429 });
    }
    if (message === "Invalid email or password.") {
      return NextResponse.json({ error: message }, { status: 401 });
    }
    console.error("POST /api/auth/signin failed:", error);
    return NextResponse.json(
      { error: "Could not sign in. Please try again." },
      { status: 500 }
    );
  }
}
