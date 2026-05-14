/**
 * Shared completeness rule (frontend mirror of the backend rule in
 * artifacts/api-server/src/lib/isCampaignComplete.ts).
 *
 * A campaign mapping is complete only when all three required fields are
 * present and non-empty. Both the CSV and sync flows enforce this identical
 * rule so the visual status badges reflect exactly what the backend will write.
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
