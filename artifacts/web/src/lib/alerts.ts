import { PerformanceBundle, AlertInput, CampaignRow } from "@workspace/api-client-react";
import { formatCurrency, formatPercent } from "./format";

const MIN_CONVERSIONS = 10;
const MIN_PREV_IMPRESSIONS = 1000;
const MIN_PREV_CLICKS = 50;
const ZOMBIE_DAYS_THRESHOLD = 14;

function isPaused(c: CampaignRow): boolean {
  const status = (c.status ?? "").toLowerCase();
  return (
    status.includes("pausada") ||
    status.includes("paused") ||
    status.includes("sem_veiculacao") ||
    status.includes("sem veiculação")
  );
}

export function computeDeterministicAlerts(bundle: PerformanceBundle): AlertInput[] {
  const alerts: AlertInput[] = [];

  const currentSpend = bundle.kpis.spend.current;
  const prevSpend = bundle.kpis.spend.previous ?? 0;

  // Total weekly spend swing >= 35% WoW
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

  // Missing-data: previous week had spend, current is zero
  if (prevSpend > 0 && currentSpend === 0) {
    alerts.push({
      kind: "missing_data",
      level: "warning",
      title: "Dados Ausentes",
      message: "A semana atual não possui investimento registrado, embora a semana anterior tenha tido veiculação.",
    });
  }

  // Missing-data: no campaigns at all
  if (bundle.campaigns.length === 0) {
    alerts.push({
      kind: "missing_data",
      level: "warning",
      title: "Sem Campanhas",
      message: "Nenhuma campanha foi encontrada para a semana selecionada. Verifique se o CSV foi importado.",
    });
  }

  // Per-campaign rules
  for (const c of bundle.campaigns) {
    if (isPaused(c)) continue;

    const conv = c.conversions;
    const prevConv = c.prevConversions ?? 0;
    const cpa = c.cpa ?? 0;
    const prevCpa = c.prevCpa ?? 0;
    const ctr = c.ctr ?? 0;
    const prevCtr = c.prevCtr ?? 0;
    const cpm = c.cpm ?? 0;
    const prevCpm = c.prevCpm ?? 0;
    const prevImpr = c.prevImpressions ?? 0;
    const prevClicks = c.prevClicks ?? 0;
    const prevCampSpend = c.prevSpend ?? 0;

    // 1) CPA increase >= 30% WoW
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

    // 2) CTR drop >= 25% WoW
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

    // 3) Spend +>=40% with conversions -<=10%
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

    // 4) Veiculação interrompida
    if (prevCampSpend > 0 && c.spend === 0) {
      alerts.push({
        kind: "delivery_stopped",
        level: "warning",
        title: "Veiculação Interrompida",
        message: `Campanha "${c.campaignName}" deixou de veicular (havia ${formatCurrency(prevCampSpend)} na semana anterior).`,
        campaignId: c.campaignId,
      });
    }

    // 5) Verba esgotada — campanha ativa com CPC e CTR mas zero novos cliques na semana
    if (c.spend > 0 && c.clicks === 0 && c.impressions > 0) {
      alerts.push({
        kind: "no_clicks",
        level: "warning",
        title: "Sem Cliques",
        message: `Campanha "${c.campaignName}" recebeu ${c.impressions.toLocaleString("pt-BR")} impressões mas zero cliques.`,
        campaignId: c.campaignId,
      });
    }

    // 6) Campanha zumbi — gastou >0 em cada uma das últimas duas semanas mas zero conversões em ambas
    if (c.spend > 0 && prevCampSpend > 0 && conv === 0 && prevConv === 0) {
      alerts.push({
        kind: "zombie_campaign",
        level: "warning",
        title: "Campanha Zumbi",
        message: `Campanha "${c.campaignName}" investiu ${formatCurrency(c.spend + prevCampSpend)} em duas semanas sem nenhuma conversão.`,
        campaignId: c.campaignId,
      });
    }

    // 7) CPM alto — CPM aumentou >= 40% WoW com base estatística
    if (prevCpm > 0 && cpm > 0 && prevImpr >= MIN_PREV_IMPRESSIONS) {
      const cpmInc = (cpm - prevCpm) / prevCpm;
      if (cpmInc >= 0.4) {
        alerts.push({
          kind: "cpm_high",
          level: "warning",
          title: "CPM Elevado",
          message: `Campanha "${c.campaignName}" — CPM subiu ${formatPercent(cpmInc * 100)} (${formatCurrency(prevCpm)} → ${formatCurrency(cpm)}).`,
          campaignId: c.campaignId,
        });
      }
    }

    // 8) Verba esgotada — gastou exatamente o mesmo budget e parou de entregar mid-week
    //    Heurística: prev CTR e prev conversões > base; semana atual com queda forte de impressões >= 60%
    if (prevImpr >= MIN_PREV_IMPRESSIONS && c.impressions > 0) {
      const imprDrop = (prevImpr - c.impressions) / prevImpr;
      if (imprDrop >= 0.6 && c.spend > 0) {
        alerts.push({
          kind: "budget_exhausted",
          level: "warning",
          title: "Verba Possivelmente Esgotada",
          message: `Campanha "${c.campaignName}" — impressões caíram ${formatPercent(imprDrop * 100)} mantendo investimento ativo. Verifique limite de orçamento.`,
          campaignId: c.campaignId,
        });
      }
    }

    // 9) Oportunidade de escala — CPA caiu >= 25% com volume de conversões >= 20 nas duas semanas
    if (prevConv >= 20 && conv >= 20 && prevCpa > 0 && cpa > 0) {
      const cpaDrop = (prevCpa - cpa) / prevCpa;
      if (cpaDrop >= 0.25) {
        alerts.push({
          kind: "scale_opportunity",
          level: "info",
          title: "Oportunidade de Escala",
          message: `Campanha "${c.campaignName}" — CPA caiu ${formatPercent(cpaDrop * 100)} mantendo volume. Considere aumentar verba.`,
          campaignId: c.campaignId,
        });
      }
    }

    // 10) Sem cliques recorrente combinado com volume de impressões mas sem clicks anteriores
    if (prevClicks >= MIN_PREV_CLICKS && c.clicks > 0) {
      const clicksDrop = (prevClicks - c.clicks) / prevClicks;
      if (clicksDrop >= 0.5) {
        alerts.push({
          kind: "clicks_drop",
          level: "warning",
          title: "Queda Acentuada de Cliques",
          message: `Campanha "${c.campaignName}" — cliques caíram ${formatPercent(clicksDrop * 100)} (${prevClicks.toLocaleString("pt-BR")} → ${c.clicks.toLocaleString("pt-BR")}).`,
          campaignId: c.campaignId,
        });
      }
    }
  }

  return alerts;
}
