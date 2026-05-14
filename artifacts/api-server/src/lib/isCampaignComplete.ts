/**
 * Shared completeness rule: a campaign mapping is considered complete only when
 * all three required fields (productId, objectiveId, vehicleId) are present and
 * non-empty. Both the CSV confirm flow and the sync persist flow enforce this
 * identical rule so no partial data is ever written to the database.
 */
export function isCampaignComplete(fields: {
  productId?: string | null;
  objectiveId?: string | null;
  vehicleId?: string | null;
}): boolean {
  return !!(
    fields.productId && fields.productId.trim() &&
    fields.objectiveId && fields.objectiveId.trim() &&
    fields.vehicleId && fields.vehicleId.trim()
  );
}
