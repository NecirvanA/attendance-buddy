"use client";

import { useState, type FormEvent } from "react";
import { CalendarDays } from "lucide-react";
import type { UserAccount } from "@/lib/auth-db";

interface AccountGateProps {
  onAuthenticated: (user: UserAccount) => Promise<void>;
}

export function AccountGate({ onAuthenticated }: AccountGateProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSignUp, setIsSignUp] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        isSignUp ? "/api/auth/signup" : "/api/auth/signin",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        }
      );
      const result = (await response.json()) as {
        error?: string;
        user?: UserAccount;
      };
      if (!response.ok || !result.user) {
        throw new Error(result.error || "Could not authenticate.");
      }
      await onAuthenticated(result.user);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not authenticate."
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
          {isSignUp ? "Create your account" : "Sign in to your account"}
        </p>

        <form onSubmit={submit} className="mt-6 space-y-3">
          <label
            htmlFor="account-email"
            className="block text-xs font-medium text-zinc-300"
          >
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
          <label
            htmlFor="account-password"
            className="block pt-1 text-xs font-medium text-zinc-300"
          >
            Password
          </label>
          <input
            id="account-password"
            type="password"
            autoComplete={isSignUp ? "new-password" : "current-password"}
            required
            minLength={isSignUp ? 12 : undefined}
            maxLength={128}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="min-h-12 w-full rounded-2xl border border-white/10 bg-black/30 px-4 text-sm text-white outline-none placeholder:text-zinc-600 focus:border-violet-400"
            placeholder={isSignUp ? "At least 12 characters" : "Your password"}
          />
          <button
            type="submit"
            disabled={busy}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-violet-600 px-4 text-sm font-semibold text-white transition hover:bg-violet-500 disabled:opacity-60"
          >
            {busy
              ? isSignUp
                ? "Creating account..."
                : "Signing in..."
              : isSignUp
                ? "Create account"
                : "Sign in"}
          </button>
        </form>

        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setIsSignUp((current) => !current);
            setPassword("");
            setError(null);
          }}
          className="mt-3 min-h-10 w-full text-xs font-medium text-zinc-400 hover:text-white"
        >
          {isSignUp
            ? "Already have an account? Sign in"
            : "New here? Create an account"}
        </button>

        {error && (
          <p
            role="alert"
            className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
          >
            {error}
          </p>
        )}
        {isSignUp && (
          <p className="mt-4 text-center text-[11px] leading-relaxed text-zinc-500">
            Email is only a login name and is not verified; anyone could
            register an address they do not own. There is no password reset.
            Old local-only attendance data is not transferred.
          </p>
        )}
      </section>
    </main>
  );
}
