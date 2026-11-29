"use client";

import { useSyncExternalStore } from "react";
import { Home, Share } from "lucide-react";

type Device = "ios" | "android" | "other" | "installed";

function getDeviceSnapshot(): Device {
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (standalone) return "installed";

  const userAgent = navigator.userAgent;
  const isIOS =
    /iPad|iPhone|iPod/i.test(userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return isIOS ? "ios" : /Android/i.test(userAgent) ? "android" : "other";
}

function subscribeToDeviceChanges() {
  return () => {};
}

export function HomeScreenPrompt({ compact = false }: { compact?: boolean }) {
  const device = useSyncExternalStore(
    subscribeToDeviceChanges,
    getDeviceSnapshot,
    () => null
  );

  if (!device || device === "installed") return null;

  const installSteps =
    device === "ios"
      ? "In Safari, tap Share, then Add to Home Screen."
      : device === "android"
        ? "Open your browser menu, then choose Install app or Add to Home Screen."
        : "Open your browser menu and choose Install app or Add to Home Screen.";

  return (
    <aside
      className={`flex gap-3 rounded-2xl border border-violet-300/15 bg-violet-400/[0.07] ${
        compact ? "p-3" : "p-4"
      }`}
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-400/15 text-violet-200">
        {device === "ios" ? <Share className="h-5 w-5" /> : <Home className="h-5 w-5" />}
      </div>
      <div>
        <h2 className="text-sm font-semibold text-white">
          Add Attendance Buddy to your home screen
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-zinc-400">
          {installSteps} It opens like an app, right when you need it.
        </p>
      </div>
    </aside>
  );
}
