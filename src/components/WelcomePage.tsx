"use client";

import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  MapPin,
  Trophy,
} from "lucide-react";
import { HomeScreenPrompt } from "@/components/HomeScreenPrompt";

type AccountMode = "sign-up" | "sign-in";

export function WelcomePage({
  onContinue,
}: {
  onContinue: (mode: AccountMode) => void;
}) {
  return (
    <main className="min-h-dvh overflow-hidden bg-[#09080f] px-5 pb-10 pt-[max(1.25rem,env(safe-area-inset-top))]">
      <div className="mx-auto w-full max-w-5xl">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-700 font-bold text-white shadow-lg shadow-violet-950/40">
              W
            </div>
            <span className="text-sm font-semibold tracking-tight text-white">
              Attendance Buddy
            </span>
          </div>
          <button
            type="button"
            onClick={() => onContinue("sign-in")}
            className="min-h-10 rounded-full border border-white/10 px-4 text-xs font-semibold text-zinc-300 transition hover:border-white/20 hover:text-white"
          >
            Sign in
          </button>
        </header>

        <section className="grid items-center gap-10 pb-12 pt-14 md:grid-cols-[1.05fr_0.95fr] md:gap-16 md:pb-20 md:pt-20">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-violet-300/15 bg-violet-400/[0.07] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-violet-200">
              Made for Warwick students
            </p>
            <h1 className="mt-5 max-w-xl text-4xl font-bold leading-[1.08] tracking-tight text-white sm:text-5xl">
              Make every lecture count.
            </h1>
            <p className="mt-4 max-w-lg text-base leading-relaxed text-zinc-400">
              Keep your timetable close, check in when you&apos;re on campus, and
              see your attendance progress at a glance.
            </p>
            <button
              type="button"
              onClick={() => onContinue("sign-up")}
              className="mt-7 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-violet-500 px-5 text-sm font-semibold text-white shadow-lg shadow-violet-950/40 transition hover:bg-violet-400 sm:w-auto"
            >
              Create your free account
              <ArrowRight className="h-4 w-4" />
            </button>
            <p className="mt-3 text-xs text-zinc-500">
              Your timetable and attendance stay synced to your account.
            </p>
          </div>

          <div className="relative mx-auto w-full max-w-md">
            <div
              aria-hidden="true"
              className="absolute -inset-8 rounded-full bg-violet-600/10 blur-3xl"
            />
            <div className="relative rounded-[2rem] border border-white/10 bg-[#13121b] p-5 shadow-2xl shadow-black/30 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-violet-300">YOUR WEEK</p>
                  <h2 className="mt-1 text-lg font-bold text-white">
                    Stay in the rhythm
                  </h2>
                </div>
                <CalendarDays className="h-6 w-6 text-violet-300" />
              </div>
              <div className="mt-5 space-y-3">
                <div className="flex items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.035] p-3.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-400/10 text-indigo-300">
                    <CalendarDays className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white">
                      Your timetable, together
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      Bring in your schedule from Tabula
                    </p>
                  </div>
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
                </div>
                <div className="flex items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.035] p-3.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-400/10 text-emerald-300">
                    <MapPin className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white">
                      Check in on campus
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      Verify attendance at Warwick
                    </p>
                  </div>
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
                </div>
                <div className="flex items-center gap-3 rounded-2xl border border-white/5 bg-white/[0.035] p-3.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/10 text-amber-300">
                    <Trophy className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-white">
                      Find your people
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-500">
                      See your squad and campus leaderboards
                    </p>
                  </div>
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-2xl">
          <HomeScreenPrompt />
          <p className="mt-4 text-center text-xs text-zinc-600">
            Free to use · Built for the University of Warwick
          </p>
        </section>
      </div>
    </main>
  );
}
