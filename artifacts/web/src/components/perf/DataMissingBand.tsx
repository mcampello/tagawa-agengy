import type { Week, Platform } from "@workspace/api-client-react";
import { AlertTriangle, AlertCircle, Info } from "lucide-react";

const PLATFORM_LABEL: Record<Platform, string> = {
  meta: "Meta",
  google: "Google",
  tiktok: "TikTok",
};

interface DataAlert {
  level: "critical" | "warning" | "info";
  title: string;
  message: string;
}

interface Props {
  weeks: Week[];
  selectedWeekId: string | undefined;
  expectedPlatforms?: Platform[];
}

function isoKey(w: { year: number; isoWeek: number }) {
  return w.year * 100 + w.isoWeek;
}

export function computeDataMissingAlerts({
  weeks,
  selectedWeekId,
  expectedPlatforms = ["meta", "google", "tiktok"],
}: Props): DataAlert[] {
  const out: DataAlert[] = [];
  if (!selectedWeekId || weeks.length === 0) return out;
  const selected = weeks.find((w) => w.id === selectedWeekId);
  if (!selected) return out;

  // 1) Selected week is still pending
  if (selected.status === "pendente") {
    out.push({
      level: "critical",
      title: "Semana pendente",
      message: "Esta semana ainda não foi importada. Faça o upload do CSV para liberar a análise.",
    });
  }

  // 2) Missing platforms in this week (only when imported)
  if (selected.status === "importada") {
    const missing = expectedPlatforms.filter((p) => !selected.importedPlatforms.includes(p));
    if (missing.length > 0) {
      out.push({
        level: "warning",
        title: "Plataforma faltando",
        message: `Sem dados de ${missing.map((p) => PLATFORM_LABEL[p]).join(", ")} para esta semana.`,
      });
    }
  }

  // 3) Gap temporal: pendente weeks between earliest and current
  const sorted = [...weeks].sort((a, b) => isoKey(a) - isoKey(b));
  const pendingGap = sorted.filter(
    (w) => w.status === "pendente" && isoKey(w) < isoKey(selected),
  );
  if (pendingGap.length > 0) {
    out.push({
      level: "warning",
      title: "Lacuna no histórico",
      message: `Há ${pendingGap.length} semana(s) anterior(es) sem importação. A análise comparativa pode ficar incompleta.`,
    });
  }

  // 4) Atrasada: most recent expected week (highest isoKey) is still pending
  const newest = sorted[sorted.length - 1];
  if (newest && newest.status === "pendente" && newest.id !== selected.id) {
    out.push({
      level: "warning",
      title: "Importação atrasada",
      message: `A semana mais recente (S${newest.isoWeek}/${newest.year}) ainda não foi importada.`,
    });
  }

  // 5) Sem veiculação reason note
  if (selected.status === "sem_veiculacao") {
    out.push({
      level: "info",
      title: "Sem veiculação",
      message: selected.noDataReason ?? "Esta semana foi marcada como sem veiculação pelo analista.",
    });
  }

  return out;
}

export default function DataMissingBand(props: Props) {
  const alerts = computeDataMissingAlerts(props);
  if (alerts.length === 0) return null;

  // Up to 4 alerts side-by-side on wide screens; collapses gracefully on
  // narrower viewports so a single alert still spans the full width.
  const cols =
    alerts.length >= 4
      ? "sm:grid-cols-2 lg:grid-cols-4"
      : alerts.length === 3
        ? "sm:grid-cols-2 lg:grid-cols-3"
        : alerts.length === 2
          ? "sm:grid-cols-2"
          : "";

  return (
    <div className={`grid grid-cols-1 ${cols} gap-2`} role="region" aria-label="Avisos de dados">
      {alerts.map((a, i) => {
        const Icon = a.level === "critical" ? AlertCircle : a.level === "warning" ? AlertTriangle : Info;
        const color =
          a.level === "critical"
            ? "border-[var(--tg-red)] bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)]"
            : a.level === "warning"
              ? "border-[var(--tg-accent-gold,#C58E2A)] bg-[#FBF3DF] text-[#7A5A12]"
              : "border-[var(--stroke-1)] bg-[var(--bg-2)] text-[var(--fg-2)]";
        return (
          <div
            key={i}
            className={`flex items-start gap-3 border rounded-md px-4 py-3 ${color} h-full`}
          >
            <Icon className="w-4 h-4 mt-0.5 shrink-0" />
            <div className="text-sm min-w-0">
              <div className="font-medium">{a.title}</div>
              <div className="opacity-90">{a.message}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
