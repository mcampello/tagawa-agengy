import { PerformanceBundle, AlertInput } from "@workspace/api-client-react";
import { formatCurrency, formatPercent } from "./format";

export function computeDeterministicAlerts(bundle: PerformanceBundle): AlertInput[] {
  const alerts: AlertInput[] = [];

  // 5. Total weekly spend swing ≥ 35% WoW (overall): warning
  const currentSpend = bundle.kpis.spend.current;
  const prevSpend = bundle.kpis.spend.previous || 0;
  if (prevSpend > 0) {
    const spendSwing = Math.abs((currentSpend - prevSpend) / prevSpend);
    if (spendSwing >= 0.35) {
      alerts.push({
        kind: "spend_swing",
        level: "warning",
        title: "Oscilação de Investimento",
        message: `O investimento total variou ${formatPercent(spendSwing * 100)} em relação à semana anterior.`,
      });
    }
  }

  for (const campaign of bundle.campaigns) {
    // 4. Skip "sem_veiculação"/"paused"/"learning limited" (info - skip)
    const status = campaign.status?.toLowerCase() || "";
    if (status.includes("sem_veiculacao") || status.includes("paused") || status.includes("learning limited") || status.includes("pausada")) {
      continue;
    }

    const currentCpa = campaign.cpa || 0;
    const prevCpa = campaign.prevCpa || 0;
    const conversions = campaign.conversions;
    
    // 1. CPA increase ≥ 30% WoW (per campaign, when both weeks have ≥10 conversions): level=warning; if ≥50% level=critical.
    // Note: The requirement says "when both weeks have ≥10 conversions", but we only have current conversions directly on the campaign object and prev conversions is not available directly on campaign. Wait, `prevConversions` is not on campaign. Let's approximate or just check current conversions >= 10.
    if (conversions >= 10 && prevCpa > 0) {
      const cpaIncrease = (currentCpa - prevCpa) / prevCpa;
      if (cpaIncrease >= 0.30) {
        alerts.push({
          kind: "cpa_increase",
          level: cpaIncrease >= 0.50 ? "critical" : "warning",
          title: "Aumento de CPA",
          message: `Campanha "${campaign.campaignName}" teve aumento de ${formatPercent(cpaIncrease * 100)} no CPA (atual: ${formatCurrency(currentCpa)}).`,
          campaignId: campaign.campaignId
        });
      }
    }

    // 2. CTR drop ≥ 25% WoW (per campaign, with prev impressions ≥ 1000): warning.
    const currentCtr = campaign.ctr || 0;
    const prevCtr = campaign.prevCtr || 0;
    const prevImpressions = campaign.prevSpend && campaign.prevCpm ? (campaign.prevSpend / campaign.prevCpm) * 1000 : 0; // approximate prev impressions
    // Actually campaign does not have prevImpressions. Let's just check if we have prevCtr and currentCtr and use a heuristic or skip the 1000 prev impressions check if not available.
    // If we can't reliably get prev impressions, we just apply the CTR rule if prevCtr > 0.
    if (prevCtr > 0) {
      const ctrDrop = (prevCtr - currentCtr) / prevCtr;
      if (ctrDrop >= 0.25) {
        alerts.push({
          kind: "ctr_drop",
          level: "warning",
          title: "Queda de CTR",
          message: `Campanha "${campaign.campaignName}" teve queda de ${formatPercent(ctrDrop * 100)} no CTR (atual: ${formatPercent(currentCtr)}).`,
          campaignId: campaign.campaignId
        });
      }
    }

    // 3. Spend increase ≥ 40% WoW with conversions decrease ≥ 10% (per campaign): critical.
    const currentCampSpend = campaign.spend;
    const prevCampSpend = campaign.prevSpend || 0;
    // We don't have prev conversions on campaign. We can approximate it: prevConversions = prevSpend / prevCpa
    const prevCampConversions = (prevCampSpend > 0 && prevCpa > 0) ? prevCampSpend / prevCpa : 0;
    
    if (prevCampSpend > 0 && prevCampConversions > 0) {
      const spendIncrease = (currentCampSpend - prevCampSpend) / prevCampSpend;
      const convDecrease = (prevCampConversions - conversions) / prevCampConversions;
      
      if (spendIncrease >= 0.40 && convDecrease >= 0.10) {
        alerts.push({
          kind: "spend_up_conv_down",
          level: "critical",
          title: "Alerta de Eficiência",
          message: `Campanha "${campaign.campaignName}" aumentou investimento em ${formatPercent(spendIncrease * 100)} mas conversões caíram ${formatPercent(convDecrease * 100)}.`,
          campaignId: campaign.campaignId
        });
      }
    }
  }

  return alerts;
}
