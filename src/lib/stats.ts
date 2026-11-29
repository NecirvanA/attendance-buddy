import type {
  AttendanceRecord,
  AttendanceStatus,
  LeaderboardEntry,
  LeaderboardSort,
  LectureSession,
  ModuleStats,
  OverallStats,
} from "@/types/attendance";

export function getEffectiveSessionStatus(
  session: LectureSession,
  records: Record<string, AttendanceRecord>,
  nowMs: number
): AttendanceStatus {
  const explicit = records[session.id]?.status;
  if (explicit) return explicit;
  // An on-campus check-in can still verify attendance until the lecture ends.
  // After that, an unverified lecture counts as missed.
  if (session.endMs <= nowMs) {
    return "missed";
  }
  return "pending";
}

// Lectures that began before the user first opened the app are ignored unless
// the user explicitly marked them, so attendance starts from a clean slate.
export function isUntrackedSession(
  session: LectureSession,
  records: Record<string, AttendanceRecord>,
  trackingStartMs: number
): boolean {
  return !records[session.id] && session.startMs < trackingStartMs;
}

export function isSessionEligible(
  session: LectureSession,
  records: Record<string, AttendanceRecord>,
  nowMs: number
): boolean {
  const status = getEffectiveSessionStatus(session, records, nowMs);
  if (status === "cancelled") return false;
  if (
    status === "attended" ||
    status === "caught_up" ||
    status === "missed"
  ) {
    return true;
  }
  // Pending sessions only count toward the denominator once they have begun
  return session.startMs <= nowMs;
}

function computeTargetHelpers(
  attendedCount: number,
  totalEligible: number,
  targetPct: number
): { safeSkipsLeft: number; lecturesNeededForTarget: number } {
  const ratio = Math.min(Math.max(targetPct, 1), 100) / 100;
  if (totalEligible === 0) {
    return { safeSkipsLeft: 0, lecturesNeededForTarget: 0 };
  }

  const currentRatio = attendedCount / totalEligible;
  if (currentRatio >= ratio) {
    // Max skips S such that attendedCount / (totalEligible + S) >= ratio
    const maxTotal = Math.floor(attendedCount / ratio);
    return {
      safeSkipsLeft: Math.max(0, maxTotal - totalEligible),
      lecturesNeededForTarget: 0,
    };
  }

  if (ratio >= 1) {
    return {
      safeSkipsLeft: 0,
      lecturesNeededForTarget: totalEligible - attendedCount,
    };
  }

  // Min N such that (attendedCount + N) / (totalEligible + N) >= ratio
  const needed = Math.ceil(
    (ratio * totalEligible - attendedCount) / (1 - ratio)
  );
  return {
    safeSkipsLeft: 0,
    lecturesNeededForTarget: Math.max(1, needed),
  };
}

function roundOneDecimal(val: number): number {
  return Math.round(val * 10) / 10;
}

export function computeOverallAndModuleStats(
  sessions: LectureSession[],
  records: Record<string, AttendanceRecord>,
  targetPct: number = 80,
  nowMs: number = Date.now(),
  trackingStartMs: number = 0
): { overall: OverallStats; modules: ModuleStats[] } {
  let attendedCount = 0;
  let caughtUpCount = 0;
  let missedCount = 0;
  let pendingCount = 0;
  let cancelledCount = 0;
  let totalEligible = 0;

  const byModule = new Map<
    string,
    {
      moduleName: string;
      attendedCount: number;
      caughtUpCount: number;
      missedCount: number;
      pendingCount: number;
      cancelledCount: number;
      totalEligible: number;
    }
  >();

  const eligibleTimeline: Array<{ startMs: number; status: AttendanceStatus }> = [];

  for (const session of sessions) {
    if (isUntrackedSession(session, records, trackingStartMs)) continue;
    const status = getEffectiveSessionStatus(session, records, nowMs);
    const eligible = isSessionEligible(session, records, nowMs);

    const existingMod = byModule.get(session.moduleCode) ?? {
      moduleName: session.moduleName,
      attendedCount: 0,
      caughtUpCount: 0,
      missedCount: 0,
      pendingCount: 0,
      cancelledCount: 0,
      totalEligible: 0,
    };

    if (status === "cancelled") {
      cancelledCount += 1;
      existingMod.cancelledCount += 1;
    } else {
      if (status === "attended") {
        attendedCount += 1;
        existingMod.attendedCount += 1;
      } else if (status === "caught_up") {
        caughtUpCount += 1;
        existingMod.caughtUpCount += 1;
      } else if (status === "missed") {
        missedCount += 1;
        existingMod.missedCount += 1;
      } else {
        pendingCount += 1;
        existingMod.pendingCount += 1;
      }

      if (eligible) {
        totalEligible += 1;
        existingMod.totalEligible += 1;
        eligibleTimeline.push({ startMs: session.startMs, status });
      }
    }

    byModule.set(session.moduleCode, existingMod);
  }

  // Compute current attendance streak from most recent eligible session backwards
  eligibleTimeline.sort((a, b) => b.startMs - a.startMs);
  let currentStreak = 0;
  for (const item of eligibleTimeline) {
    if (item.status === "attended") {
      currentStreak += 1;
    } else {
      break;
    }
  }

  const attendancePct =
    totalEligible > 0
      ? roundOneDecimal((attendedCount / totalEligible) * 100)
      : null;
  const effectivePct =
    totalEligible > 0
      ? roundOneDecimal(((attendedCount + caughtUpCount) / totalEligible) * 100)
      : null;

  const overallHelpers = computeTargetHelpers(
    attendedCount,
    totalEligible,
    targetPct
  );

  const modules: ModuleStats[] = Array.from(byModule.entries())
    .map(([moduleCode, m]) => {
      const pct =
        m.totalEligible > 0
          ? roundOneDecimal((m.attendedCount / m.totalEligible) * 100)
          : null;
      const eff =
        m.totalEligible > 0
          ? roundOneDecimal(
              ((m.attendedCount + m.caughtUpCount) / m.totalEligible) * 100
            )
          : null;
      const helpers = computeTargetHelpers(
        m.attendedCount,
        m.totalEligible,
        targetPct
      );
      return {
        moduleCode,
        moduleName: m.moduleName,
        attendedCount: m.attendedCount,
        caughtUpCount: m.caughtUpCount,
        missedCount: m.missedCount,
        pendingCount: m.pendingCount,
        cancelledCount: m.cancelledCount,
        totalEligible: m.totalEligible,
        attendancePct: pct,
        effectivePct: eff,
        safeSkipsLeft: helpers.safeSkipsLeft,
        lecturesNeededForTarget: helpers.lecturesNeededForTarget,
      };
    })
    .sort((a, b) => a.moduleCode.localeCompare(b.moduleCode));

  return {
    overall: {
      attendedCount,
      caughtUpCount,
      missedCount,
      pendingCount,
      cancelledCount,
      totalEligible,
      attendancePct,
      effectivePct,
      currentStreak,
      safeSkipsLeft: overallHelpers.safeSkipsLeft,
      lecturesNeededForTarget: overallHelpers.lecturesNeededForTarget,
    },
    modules,
  };
}

export function sortLeaderboardEntries(
  entries: LeaderboardEntry[],
  sortBy: LeaderboardSort
): LeaderboardEntry[] {
  return [...entries].sort((a, b) => {
    const scoreDifference = compareLeaderboardScore(a, b, sortBy);
    if (scoreDifference !== 0) return scoreDifference;
    if (b.currentStreak !== a.currentStreak) {
      return b.currentStreak - a.currentStreak;
    }
    return a.displayName.localeCompare(b.displayName);
  });
}

export function getLeaderboardRanks(
  sortedEntries: LeaderboardEntry[],
  sortBy: LeaderboardSort
): Map<string, number> {
  const ranks = new Map<string, number>();
  let currentRank = 0;

  sortedEntries.forEach((entry, index) => {
    if (
      index === 0 ||
      compareLeaderboardScore(sortedEntries[index - 1], entry, sortBy) !== 0
    ) {
      currentRank = index + 1;
    }
    ranks.set(entry.memberId, currentRank);
  });

  return ranks;
}

function compareLeaderboardScore(
  a: LeaderboardEntry,
  b: LeaderboardEntry,
  sortBy: LeaderboardSort
): number {
  if (sortBy === "most_attended") {
    return (
      b.attendedCount - a.attendedCount ||
      b.attendancePct - a.attendancePct
    );
  }

  // Members with eligible lectures rank ahead of 0/0 members.
  const aHasData = a.totalEligible > 0 ? 1 : 0;
  const bHasData = b.totalEligible > 0 ? 1 : 0;
  return (
    bHasData - aHasData ||
    b.attendancePct - a.attendancePct ||
    b.attendedCount - a.attendedCount
  );
}
