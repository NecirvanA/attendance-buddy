"use client";

import { useState, type FormEvent } from "react";
import { CalendarDays, Mail } from "lucide-react";
import type { UserAccount } from "@/lib/auth-db";

interface AccountGateProps {
  onAuthenticated: (user: UserAccount) => Promise<void>;
}

export function AccountGate({ onAuthenticated }: AccountGateProps) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function requestCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not send code.");
      setSent(true);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not send code."
      );
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code }),
      });
      const result = (await response.json()) as {
        error?: string;
        user?: UserAccount;
      };
      if (!response.ok || !result.user) {
        throw new Error(result.error || "Could not verify the code.");
      }
      await onAuthenticated(result.user);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not verify the code."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#09080f] px-5 py-10">
      <section className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#13121b] p-6 shadow-2xl shadow-black/30">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-300">
          <CalendarDays className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-center text-xl font-bold text-white">
          Warwick Attendance Buddy
        </h1>
        <p className="mt-1 text-center text-sm text-zinc-400">
          Sign in or create your account with your email.
        </p>

        {!sent ? (
          <form onSubmit={requestCode} className="mt-6 space-y-3">
            <label htmlFor="account-email" className="block text-xs font-medium text-zinc-300">
              Email address
            </label>
            <input
              id="account-email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="min-h-12 w-full rounded-2xl border border-white/10 bg-black/30 px-4 text-sm text-white outline-none placeholder:text-zinc-600 focus:border-violet-400"
              placeholder="you@example.com"
            />
            <button
              type="submit"
              disabled={busy}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-violet-600 px-4 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:opacity-60"
            >
              <Mail className="h-4 w-4" />
              {busy ? "Sending code..." : "Email me a code"}
            </button>
          </form>
        ) : (
          <form onSubmit={verifyCode} className="mt-6 space-y-3">
            <p className="text-center text-sm text-zinc-300">
              Enter the 6-digit code sent to{" "}
              <span className="font-semibold text-white">{email}</span>.
            </p>
            <label htmlFor="verification-code" className="sr-only">
              Verification code
            </label>
            <input
              id="verification-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              className="min-h-12 w-full rounded-2xl border border-white/10 bg-black/30 px-4 text-center font-mono text-lg tracking-[0.4em] text-white outline-none focus:border-violet-400"
              placeholder="000000"
            />
            <button
              type="submit"
              disabled={busy || code.length !== 6}
              className="min-h-12 w-full rounded-2xl bg-violet-600 px-4 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:opacity-60"
            >
              {busy ? "Verifying..." : "Verify and continue"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setSent(false);
                setCode("");
                setError(null);
              }}
              className="min-h-10 w-full text-xs font-medium text-zinc-400 hover:text-white"
            >
              Request another code or edit email
            </button>
          </form>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </p>
        )}
        <p className="mt-5 text-center text-[11px] leading-relaxed text-zinc-500">
          Your account starts fresh. Attendance data from the old local-only app
          is not transferred.
        </p>
      </section>
    </main>
  );
}
