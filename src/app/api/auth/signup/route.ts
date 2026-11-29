import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { signUp } from "@/lib/auth-db";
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
  const username =
    body && typeof body === "object" && "username" in body &&
    typeof body.username === "string"
      ? body.username
      : "";

  try {
    const result = await signUp(email, username, password);
    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE, result.sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: COOKIE_MAX_AGE,
    });
    return NextResponse.json({ user: result.user }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create account.";
    const status =
      message.includes("already exists") || message.includes("already taken")
      ? 409
      : message.startsWith("Enter a valid") ||
          message.startsWith("Password must") ||
          message.startsWith("Username must")
        ? 400
        : 500;
    if (status === 500) console.error("POST /api/auth/signup failed:", error);
    return NextResponse.json(
      { error: status === 500 ? "Could not create account." : message },
      { status }
    );
  }
}
