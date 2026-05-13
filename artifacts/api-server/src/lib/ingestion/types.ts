import type { ParsedRecord } from "@workspace/csv-parser";

export interface IngestionFetchResult {
  records: ParsedRecord[];
  warnings: string[];
}

export interface IngestionTestResult {
  ok: boolean;
  accountName: string | null;
  accountId: string | null;
  currency: string | null;
  tokenStatus: "ok" | "expiring_soon" | "invalid" | "missing";
  message: string | null;
}

export interface FetchRange {
  year: number;
  isoWeek: number;
  weekStart: string;
  weekEnd: string;
}

export interface IngestionAdapter {
  readonly platform: "meta" | "google" | "tiktok";
  testConnection(adAccountId: string | null, userId?: string): Promise<IngestionTestResult>;
  // Returns campaign metadata + per-week aggregated insights together. The
  // Meta implementation issues both calls (campaigns, then insights) and
  // joins them. Kept as a single method to keep the adapter surface small.
  fetchCampaignsForRange(adAccountId: string, range: FetchRange, userId?: string): Promise<IngestionFetchResult>;
  // Alias for the insights-only portion of a range fetch. Default
  // implementations may simply forward to fetchCampaignsForRange (which
  // already returns merged campaign+insight rows). Provided so future
  // adapters / callers can request insights without campaign metadata.
  fetchInsightsForRange(adAccountId: string, range: FetchRange, userId?: string): Promise<IngestionFetchResult>;
}

export class TokenInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TokenInvalidError";
  }
}

export class AdapterRequestError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = "AdapterRequestError";
    this.status = status;
  }
}
