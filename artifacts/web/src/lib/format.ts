export function formatCurrency(value: number | null | undefined): string {
  if (value == null) return "-";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

export function formatPercent(value: number | null | undefined, decimals = 1): string {
  if (value == null) return "-";
  return new Intl.NumberFormat("pt-BR", { style: "percent", minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value / 100);
}

export function formatNumber(value: number | null | undefined, decimals = 0): string {
  if (value == null) return "-";
  return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
}

export function formatDate(dateString: string | null | undefined): string {
  if (!dateString) return "-";
  const [y, m, d] = dateString.split("-");
  if (y && m && d) return `${d}/${m}/${y}`;
  return new Intl.DateTimeFormat("pt-BR").format(new Date(dateString));
}

export function formatWeek(isoWeek: number, weekStart: string, weekEnd: string): string {
  return `S${isoWeek} · ${formatDate(weekStart)}–${formatDate(weekEnd)}`;
}