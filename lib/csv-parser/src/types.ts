export type Platform = "meta" | "google" | "tiktok";

export interface ParsedRecord {
  platformCampaignId: string | null;
  campaignNameRaw: string;
  status: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  ctr: number | null;
  cpm: number | null;
  cpc: number | null;
  conversions: number;
  costPerConversion: number | null;
  reach: number | null;
  budget: number | null;
}

export interface ParseResult {
  platform: Platform;
  periodStart: string | null;
  periodEnd: string | null;
  isoWeek: number | null;
  year: number | null;
  weekStart: string | null;
  weekEnd: string | null;
  records: ParsedRecord[];
  uniqueCampaigns: string[];
  warnings: string[];
}
