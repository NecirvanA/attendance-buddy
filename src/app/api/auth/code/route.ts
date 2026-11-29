import { NextResponse } from "next/server";
import {
  clearVerificationCode,
  createVerificationCode,
} from "@/lib/auth-db";

export async function POST(request: Request) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.AUTH_FROM_EMAIL;
  if (!apiKey || !from) {
    return NextResponse.json(
      { error: "Email verification is not configured." },
      { status: 503 }
    );
  }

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

  try {
    const challenge = await createVerificationCode(email);
    if (!challenge) {
      return NextResponse.json(
        { error: "Wait a minute before requesting another code." },
        { status: 429 }
      );
    }

    let response: Response;
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [challenge.email],
          subject: "Your Warwick Attendance Buddy verification code",
          text: `Your verification code is ${challenge.code}.\n\nIt expires in 10 minutes. If you did not request this, you can ignore this email.`,
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      await clearVerificationCode(challenge.email);
      return NextResponse.json(
        { error: "Could not send the code. Please try again later." },
        { status: 502 }
      );
    }

    if (!response.ok) {
      await clearVerificationCode(challenge.email);
      console.error("Email provider rejected a verification message:", response.status);
      return NextResponse.json(
        { error: "Could not send the code. Please try again later." },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("POST /api/auth/code failed:", error);
    const message =
      error instanceof Error && error.message === "Enter a valid email address."
        ? error.message
        : "Could not send the code. Please try again later.";
    const status = message === "Enter a valid email address." ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
