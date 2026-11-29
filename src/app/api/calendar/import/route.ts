import { NextRequest, NextResponse } from "next/server";
import { parseWarwickIcs } from "@/lib/ics-parser";
import { getCurrentUser, SESSION_COOKIE } from "@/lib/auth-session";

const MAX_CALENDAR_BYTES = 2_000_000;

async function readCalendar(response: Response): Promise<string> {
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_CALENDAR_BYTES) {
    throw new Error("Calendar file is too large.");
  }
  if (!response.body) throw new Error("The calendar response was empty.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_CALENDAR_BYTES) {
      await reader.cancel();
      throw new Error("Calendar file is too large.");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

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
    const rawUrl =
      body && typeof body === "object" && "url" in body &&
      typeof body.url === "string"
        ? body.url.trim()
        : "";
    if (rawUrl.length > 2048) {
      return NextResponse.json({ error: "Calendar URL is too long." }, { status: 400 });
    }

    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return NextResponse.json({ error: "Enter a valid Tabula calendar URL." }, { status: 400 });
    }
    if (
      url.protocol !== "https:" ||
      url.hostname !== "tabula.warwick.ac.uk" ||
      url.port ||
      url.username ||
      url.password
    ) {
      return NextResponse.json(
        { error: "Use the HTTPS calendar URL from tabula.warwick.ac.uk." },
        { status: 400 }
      );
    }

    let remote: Response;
    try {
      remote = await fetch(url, {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(12_000),
        headers: { Accept: "text/calendar, text/plain;q=0.9, */*;q=0.1" },
      });
    } catch {
      return NextResponse.json(
        { error: "Could not reach that calendar. Check the URL and try again." },
        { status: 502 }
      );
    }
    if (!remote.ok) {
      return NextResponse.json(
        { error: "Tabula could not provide that calendar. Check the URL and try again." },
        { status: 502 }
      );
    }

    let calendar: string;
    try {
      calendar = await readCalendar(remote);
      const sessions = parseWarwickIcs(calendar);
      return NextResponse.json({ sessions });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "The calendar could not be read.";
      const status = message === "Calendar file is too large." ? 413 : 422;
      return NextResponse.json({ error: message }, { status });
    }
  } catch (error) {
    console.error("POST /api/calendar/import failed:", error);
    return NextResponse.json(
      { error: "Could not import the calendar." },
      { status: 500 }
    );
  }
}
