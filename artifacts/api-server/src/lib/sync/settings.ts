import { db, syncSettingsTable, type SyncSettings } from "@workspace/db";
import { eq } from "drizzle-orm";

/** Compute next run for a single client, applying its per-client overrides on top of user defaults. */
export function computeNextRunAtForClient(
  settings: SyncSettings,
  client: { syncOverrideDayOfWeek: number | null; syncOverrideHour: number | null; syncOverrideMinute: number | null; syncOverrideWindow: string | null },
  from: Date = new Date(),
): Date {
  const merged = {
    autoSyncDayOfWeek: client.syncOverrideDayOfWeek ?? settings.autoSyncDayOfWeek,
    autoSyncHour: client.syncOverrideHour ?? settings.autoSyncHour,
    autoSyncMinute: client.syncOverrideMinute ?? settings.autoSyncMinute,
    timezone: settings.timezone,
  };
  return computeNextRunAt(merged, from);
}

export function effectiveWindowForClient(
  settings: SyncSettings,
  client: { syncOverrideWindow: string | null },
): string {
  return client.syncOverrideWindow ?? settings.autoSyncWindow;
}

export const DEFAULT_SETTINGS = {
  autoSyncDayOfWeek: 1,
  autoSyncHour: 8,
  autoSyncMinute: 0,
  autoSyncWindow: "previous_week" as const,
  timezone: "America/Sao_Paulo",
  metaAllowCsvFallback: false,
};

export async function getOrCreateSettings(userId: string): Promise<SyncSettings> {
  const [existing] = await db
    .select()
    .from(syncSettingsTable)
    .where(eq(syncSettingsTable.userId, userId));
  if (existing) return existing;
  const [created] = await db
    .insert(syncSettingsTable)
    .values({ userId, ...DEFAULT_SETTINGS })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  // Race: re-read.
  const [row] = await db
    .select()
    .from(syncSettingsTable)
    .where(eq(syncSettingsTable.userId, userId));
  return row;
}

/** Compute the next scheduled run timestamp (UTC) given user-local schedule. */
export function computeNextRunAt(
  settings: Pick<SyncSettings, "autoSyncDayOfWeek" | "autoSyncHour" | "autoSyncMinute" | "timezone">,
  from: Date = new Date(),
): Date {
  // Convert "from" into a local date for the configured timezone, then find the
  // next matching weekday/hour/minute, then convert back to UTC.
  const tz = settings.timezone || "America/Sao_Paulo";
  // Get current local components in tz.
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, weekday: "short",
  });
  const parts = fmt.formatToParts(from);
  const part = (k: string) => parts.find((p) => p.type === k)?.value ?? "";
  const wkdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const curWk = wkdayMap[part("weekday")] ?? 0;
  const curH = Number(part("hour"));
  const curM = Number(part("minute"));

  let dayDelta = (settings.autoSyncDayOfWeek - curWk + 7) % 7;
  if (dayDelta === 0 && (curH > settings.autoSyncHour || (curH === settings.autoSyncHour && curM >= settings.autoSyncMinute))) {
    dayDelta = 7;
  }
  // Compose target ISO date string in tz, then resolve to UTC by binary-searching offset.
  const baseY = Number(part("year"));
  const baseMo = Number(part("month"));
  const baseD = Number(part("day"));
  const target = new Date(Date.UTC(baseY, baseMo - 1, baseD + dayDelta, settings.autoSyncHour, settings.autoSyncMinute, 0));
  // The above treats schedule fields as UTC; correct by tz offset measured at target.
  const tzOffsetMin = getTimezoneOffsetMinutes(tz, target);
  return new Date(target.getTime() + tzOffsetMin * 60_000);
}

function getTimezoneOffsetMinutes(tz: string, at: Date): number {
  const utc = new Date(at.toLocaleString("en-US", { timeZone: "UTC" }));
  const local = new Date(at.toLocaleString("en-US", { timeZone: tz }));
  return Math.round((utc.getTime() - local.getTime()) / 60_000);
}

export function rangeForWindow(
  window: string,
  now: Date = new Date(),
): { year: number; isoWeek: number }[] {
  const weeks: { year: number; isoWeek: number }[] = [];
  const cur = currentIsoWeek(now);
  if (window === "current_week") {
    weeks.push(cur);
  } else if (window === "last_two_weeks") {
    const prev = previousIsoWeek(cur);
    const prev2 = previousIsoWeek(prev);
    weeks.push(prev2, prev);
  } else {
    weeks.push(previousIsoWeek(cur));
  }
  return weeks;
}

export function currentIsoWeek(d: Date): { year: number; isoWeek: number } {
  const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { year: dt.getUTCFullYear(), isoWeek: week };
}

export function previousIsoWeek(w: { year: number; isoWeek: number }): { year: number; isoWeek: number } {
  if (w.isoWeek > 1) return { year: w.year, isoWeek: w.isoWeek - 1 };
  // Last ISO week of prior year (52 or 53). Compute by going back 7 days from week 1 Monday.
  const simple = new Date(Date.UTC(w.year, 0, 1));
  const back = new Date(simple);
  back.setUTCDate(simple.getUTCDate() - 7);
  return currentIsoWeek(back);
}
