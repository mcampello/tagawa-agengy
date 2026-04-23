import { PerformanceBundle, AlertInput } from "@workspace/api-client-react";
import { formatCurrency, formatPercent } from "./format";

const MIN_CONVERSIONS = 10;
const MIN_PREV_IMPRESSIONS = 1000;

export function computeDeterministicAlerts(bundle: PerformanceBundle): AlertInput[] {
  const alerts: AlertInput[] = [];

  // Total weekly spend swing >= 35% WoW (overall): warning
  const currentSpend = bundle.kpis.spend.current;
  const prevSpend = bundle.kpis.spend.previous ?? 0;
  if (prevSpend > 0) {
    const swing = Math.abs((currentSpend - prevSpend) / prevSpend);
    if (swing >= 0.35) {
      alerts.push({
        kind: "spend_swing",
        level: "warning",
        title: "Oscilação de Investimento",
        message: `Investimento total variou ${formatPercent(swing * 100)} em relação à semana anterior (${formatCurrency(prevSpend)} → ${formatCurrency(currentSpend)}).`,
      });
    }
  }

  // Missing-data alert: previous week present, current week reports zero spend
  if (prevSpend > 0 && currentSpend === 0) {
    alerts.push({
      kind: "missing_data",
      level: "warning",
      title: "Dados Ausentes",
      message: "A semana atual não possui investimento registrado, embora a semana anterior tenha tido veiculação.",
    });
  }

  for (const c of bundle.campaigns) {
    const status = (c.status ?? "").toLowerCase();
    if (
      status.includes("sem_veiculacao") ||
      status.includes("sem veiculação") ||
      status.includes("paused") ||
      status.includes("pausada") ||
      status.includes("learning limited") ||
      status.includes("aprendizado limitado")
    ) {
      continue;
    }

    const conv = c.conversions;
    const prevConv = c.prevConversions ?? 0;
    const cpa = c.cpa ?? 0;
    const prevCpa = c.prevCpa ?? 0;
    const ctr = c.ctr ?? 0;
    const prevCtr = c.prevCtr ?? 0;
    const prevImpr = c.prevImpressions ?? 0;
    const prevCampSpend = c.prevSpend ?? 0;

    // 1) CPA increase >= 30% WoW with both weeks >= 10 conversions
    if (conv >= MIN_CONVERSIONS && prevConv >= MIN_CONVERSIONS && prevCpa > 0 && cpa > 0) {
      const inc = (cpa - prevCpa) / prevCpa;
      if (inc >= 0.3) {
        alerts.push({
          kind: "cpa_increase",
          level: inc >= 0.5 ? "critical" : "warning",
          title: "Aumento de CPA",
          message: `Campanha "${c.campaignName}" — CPA subiu ${formatPercent(inc * 100)} (${formatCurrency(prevCpa)} → ${formatCurrency(cpa)}).`,
          campaignId: c.campaignId,
        });
      }
    }

    // 2) CTR drop >= 25% WoW with prev impressions >= 1000
    if (prevCtr > 0 && ctr > 0 && prevImpr >= MIN_PREV_IMPRESSIONS) {
      const drop = (prevCtr - ctr) / prevCtr;
      if (drop >= 0.25) {
        alerts.push({
          kind: "ctr_drop",
          level: "warning",
          title: "Queda de CTR",
          message: `Campanha "${c.campaignName}" — CTR caiu ${formatPercent(drop * 100)} (${formatPercent(prevCtr)} → ${formatPercent(ctr)}).`,
          campaignId: c.campaignId,
        });
      }
    }

    // 3) Spend +>=40% with conversions -<=10%: critical
    if (prevCampSpend > 0 && prevConv > 0) {
      const spendInc = (c.spend - prevCampSpend) / prevCampSpend;
      const convDrop = (prevConv - conv) / prevConv;
      if (spendInc >= 0.4 && convDrop >= 0.1) {
        alerts.push({
          kind: "spend_up_conv_down",
          level: "critical",
          title: "Eficiência em Queda",
          message: `Campanha "${c.campaignName}" — investimento +${formatPercent(spendInc * 100)} mas conversões −${formatPercent(convDrop * 100)}.`,
          campaignId: c.campaignId,
        });
      }
    }

    // 4) Campaign with prior spend that fell to zero (delivery interruption)
    if (prevCampSpend > 0 && c.spend === 0) {
      alerts.push({
        kind: "delivery_stopped",
        level: "warning",
        title: "Veiculação Interrompida",
        message: `Campanha "${c.campaignName}" deixou de veicular (havia ${formatCurrency(prevCampSpend)} na semana anterior).`,
        campaignId: c.campaignId,
      });
    }
  }

  return alerts;
}
