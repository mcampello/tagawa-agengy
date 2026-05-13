// Maps Meta campaign objectives to the conversion action_type to count toward
// "conversions" when a campaign-level breakdown is fetched. When unknown,
// fallthrough returns null and we count "actions" total.
// Each objective maps to an ordered list of acceptable Meta action_type
// values. The first match present in the row's actions array is counted.
// Sales/Conversions: the canonical website-pixel purchase event.
export const META_OBJECTIVE_TO_ACTION_TYPES: Record<string, readonly string[]> = {
  OUTCOME_LEADS: ["lead", "offsite_conversion.fb_pixel_lead", "onsite_conversion.lead_grouped"],
  LEAD_GENERATION: ["lead", "offsite_conversion.fb_pixel_lead", "onsite_conversion.lead_grouped"],
  OUTCOME_SALES: ["offsite_conversion.fb_pixel_purchase", "purchase", "onsite_web_purchase"],
  CONVERSIONS: ["offsite_conversion.fb_pixel_purchase", "purchase", "onsite_web_purchase"],
  OUTCOME_TRAFFIC: ["link_click"],
  LINK_CLICKS: ["link_click"],
  OUTCOME_ENGAGEMENT: ["post_engagement"],
  POST_ENGAGEMENT: ["post_engagement"],
  // Awareness/Reach objectives intentionally have NO conversion action:
  // reach is an audience-size metric, not a conversion. We keep the keys
  // present (so they are "known" and don't emit unknown-objective warnings)
  // but resolve to an empty list — conversions stay at 0 for these.
  OUTCOME_AWARENESS: [],
  BRAND_AWARENESS: [],
  REACH: [],
  OUTCOME_APP_PROMOTION: ["app_install", "mobile_app_install"],
  APP_INSTALLS: ["app_install", "mobile_app_install"],
  VIDEO_VIEWS: ["video_view"],
  MESSAGES: ["onsite_conversion.messaging_conversation_started_7d"],
};

export function actionTypesForObjective(objective: string | null | undefined): readonly string[] | null {
  if (!objective) return null;
  return META_OBJECTIVE_TO_ACTION_TYPES[objective.toUpperCase()] ?? null;
}

// Back-compat: returns the first preferred action type for an objective.
export function actionTypeForObjective(objective: string | null | undefined): string | null {
  const list = actionTypesForObjective(objective);
  return list && list.length > 0 ? list[0]! : null;
}

export function isKnownObjective(objective: string | null | undefined): boolean {
  if (!objective) return false;
  return objective.toUpperCase() in META_OBJECTIVE_TO_ACTION_TYPES;
}
