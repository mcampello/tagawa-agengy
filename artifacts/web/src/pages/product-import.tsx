import { useState, useCallback, useRef } from "react";
import { useRoute, useLocation } from "wouter";
import { useGetProduct, useListWeeks, useListCampaigns, useListCampaignMappings, useCreateImport, getGetProductQueryKey, getListCampaignsQueryKey, getListCampaignMappingsQueryKey } from "@workspace/api-client-react";
import { Loader2, Upload, ChevronRight, Check, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbSeparator, BreadcrumbPage } from "@/components/ui/breadcrumb";
import { Card, CardContent } from "@/components/ui/card";
import { parseCsv, extractTagsFromName } from "@workspace/csv-parser";
import type { ParseResult } from "@workspace/csv-parser";
import type { NormalizedRecord, CampaignBinding } from "@workspace/api-client-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

export default function ProductImport() {
  const [, params] = useRoute("/produtos/:productId/importar");
  const productId = params?.productId || "";
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const { data: product } = useGetProduct(productId, { query: { enabled: !!productId, queryKey: getGetProductQueryKey(productId) } });
  const { data: existingCampaigns } = useListCampaigns({ productId }, { query: { enabled: !!productId, queryKey: getListCampaignsQueryKey({ productId }) } });
  const { data: mappings } = useListCampaignMappings({ productId }, { query: { enabled: !!productId, queryKey: getListCampaignMappingsQueryKey({ productId }) } });
  const createImport = useCreateImport();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [parseResult, setParseResult] = useState<any | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [bindings, setBindings] = useState<Record<string, { createIfMissing: boolean, campaignId: string | null }>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processFile = useCallback((file: File) => {
    if (!file.name.toLowerCase().endsWith(".csv")) {
      toast({ title: "Arquivo inválido", description: "Selecione um arquivo .csv.", variant: "destructive" });
      return;
    }
    setIsParsing(true);
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      try {
        const result = parseCsv(text);
        setParseResult(result);
        const newBindings: typeof bindings = {};
        result.uniqueCampaigns.forEach((rawName: string) => {
          const mapping = mappings?.find((m) => m.campaignNameRaw === rawName && m.platform === result.platform);
          if (mapping) newBindings[rawName] = { createIfMissing: false, campaignId: mapping.campaignId };
          else newBindings[rawName] = { createIfMissing: true, campaignId: null };
        });
        setBindings(newBindings);
        setStep(2);
      } catch (err) {
        toast({ title: "Erro ao ler CSV", description: "Arquivo inválido ou formato não reconhecido.", variant: "destructive" });
      } finally {
        setIsParsing(false);
      }
    };
    reader.readAsText(file);
  }, [mappings, toast]);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) processFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  };

  const handleBindingChange = (rawName: string, value: string) => {
    if (value === "create_new") {
      setBindings(prev => ({ ...prev, [rawName]: { createIfMissing: true, campaignId: null } }));
    } else {
      setBindings(prev => ({ ...prev, [rawName]: { createIfMissing: false, campaignId: value } }));
    }
  };

  const handleSubmit = async (overwrite = false) => {
    if (!parseResult) return;
    
    const bindingsArray: CampaignBinding[] = Object.entries(bindings).map(([raw, conf]) => ({
      campaignNameRaw: raw,
      createIfMissing: conf.createIfMissing,
      campaignId: conf.campaignId
    }));

    try {
      await createImport.mutateAsync({
        data: {
          productId,
          platform: parseResult.platform,
          isoWeek: parseResult.isoWeek || 1,
          year: parseResult.year || new Date().getFullYear(),
          weekStart: parseResult.weekStart || new Date().toISOString().split('T')[0],
          weekEnd: parseResult.weekEnd || new Date().toISOString().split('T')[0],
          periodStart: parseResult.periodStart || new Date().toISOString().split('T')[0],
          periodEnd: parseResult.periodEnd || new Date().toISOString().split('T')[0],
          overwrite,
          bindings: bindingsArray,
          records: parseResult.records as NormalizedRecord[]
        }
      });
      toast({ title: "Importação concluída", description: "Dados carregados com sucesso." });
      setLocation(`/produtos/${productId}`);
    } catch (error: any) {
      if (error?.status === 409) {
        if (confirm("Já existem dados para esta semana e plataforma. Deseja sobrescrever?")) {
          handleSubmit(true);
        }
      } else {
        toast({ title: "Erro na importação", description: error?.message || "Erro desconhecido.", variant: "destructive" });
      }
    }
  };

  return (
    <div className="space-y-8">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href={`/produtos/${productId}`}>Painel</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className="font-serif" />
          <BreadcrumbItem>
            <BreadcrumbPage>Importar</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <header>
        <h1 className="h1">Importar Dados</h1>
        <p className="lead mt-2">Carregue um arquivo CSV exportado da plataforma de mídia.</p>
      </header>

      {step === 1 && (
        <div
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`p-12 text-center border-2 border-dashed rounded-lg relative cursor-pointer transition-colors ${isDragging ? "border-[var(--tg-red)] bg-[var(--tg-red-wash)]" : "border-[var(--stroke-2)] bg-[var(--bg-2)] hover:bg-[var(--elevate-1)]"}`}
        >
          <Upload className="w-8 h-8 text-[var(--fg-4)] mx-auto mb-4" />
          <h3 className="text-lg font-medium mb-2">{isDragging ? "Solte para carregar" : "Arraste e solte seu CSV aqui"}</h3>
          <p className="text-[var(--fg-3)] mb-6 text-sm">Suporta Meta Ads, Google Ads e TikTok Ads.</p>
          <Button variant="outline" type="button" onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}>
            Procurar Arquivo
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv"
            onChange={handleFileUpload}
            className="hidden"
          />
          {isParsing && <div className="absolute inset-0 bg-[var(--bg-1)]/50 flex items-center justify-center rounded-lg backdrop-blur-sm"><Loader2 className="w-6 h-6 animate-spin text-[var(--tg-red)]" /></div>}
        </div>
      )}

      {step === 2 && parseResult && (
        <div className="space-y-6 animate-in fade-in">
          <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
            <CardContent className="p-6 space-y-4">
              <h3 className="font-serif text-xl">Confirme os Detalhes</h3>
              
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-4">
                <div>
                  <div className="text-sm text-[var(--fg-3)] mb-1">Plataforma</div>
                  <div className="font-medium capitalize">{parseResult.platform}</div>
                </div>
                <div>
                  <div className="text-sm text-[var(--fg-3)] mb-1">Semana/Ano</div>
                  <div className="font-medium">S{parseResult.isoWeek} / {parseResult.year}</div>
                </div>
                <div>
                  <div className="text-sm text-[var(--fg-3)] mb-1">Período</div>
                  <div className="font-medium text-sm">{parseResult.periodStart} a {parseResult.periodEnd}</div>
                </div>
                <div>
                  <div className="text-sm text-[var(--fg-3)] mb-1">Linhas (Campanhas)</div>
                  <div className="font-medium">{parseResult.records.length} registros</div>
                </div>
              </div>
              
              <div>
                <div className="text-sm text-[var(--fg-3)] mb-2 mt-2">Prévia (primeiras 5 linhas)</div>
                <div className="overflow-x-auto rounded-md border border-[var(--stroke-1)]">
                  <table className="min-w-full text-xs">
                    <thead className="bg-[var(--bg-1)] text-[var(--fg-3)]">
                      <tr>
                        <th className="text-left px-3 py-2 font-medium">Campanha</th>
                        <th className="text-right px-3 py-2 font-medium">Invest.</th>
                        <th className="text-right px-3 py-2 font-medium">Impr.</th>
                        <th className="text-right px-3 py-2 font-medium">Cliques</th>
                        <th className="text-right px-3 py-2 font-medium">Conv.</th>
                        <th className="text-left px-3 py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {parseResult.records.slice(0, 5).map((r: any, i: number) => (
                        <tr key={i} className="border-t border-[var(--stroke-1)]">
                          <td className="px-3 py-2 truncate max-w-[260px]" title={r.campaignNameRaw}>{r.campaignNameRaw}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{(r.spend ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{(r.impressions ?? 0).toLocaleString("pt-BR")}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{(r.clicks ?? 0).toLocaleString("pt-BR")}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{(r.conversions ?? 0).toLocaleString("pt-BR")}</td>
                          <td className="px-3 py-2 text-[var(--fg-3)]">{r.status ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {parseResult.warnings?.length > 0 && (
                <div className="mt-4 p-4 bg-[var(--tg-accent-gold)]/10 text-[var(--tg-accent-gold)] rounded-md flex gap-2 text-sm border border-[var(--tg-accent-gold)]/20">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    {parseResult.warnings.map((w: string, i: number) => <div key={i}>{w}</div>)}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none">
            <CardContent className="p-6">
              <h3 className="font-serif text-xl mb-4">Mapeamento de Campanhas</h3>
              <p className="text-sm text-[var(--fg-3)] mb-6">
                Vincule as campanhas do CSV com as campanhas existentes no produto ou crie novas.
              </p>

              <div className="space-y-4">
                {parseResult.uniqueCampaigns.map((campName: string) => {
                  const tags = extractTagsFromName(campName);
                  const isNew = bindings[campName]?.createIfMissing;
                  const value = isNew ? "create_new" : (bindings[campName]?.campaignId || "");

                  return (
                    <div key={campName} className="flex flex-col md:flex-row md:items-center gap-4 p-4 border border-[var(--stroke-1)] rounded-md bg-[var(--bg-1)]">
                      <div className="flex-1 overflow-hidden">
                        <div className="font-medium text-sm line-clamp-1" title={campName}>{campName}</div>
                        <div className="flex gap-1 mt-2">
                          {tags.slice(0, 3).map((t, i) => (
                            <span key={i} className="text-[10px] px-1.5 py-0 rounded bg-[var(--tg-red-wash)] text-[var(--tg-red)]">
                              {t.category}: {t.value}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="w-full md:w-64 shrink-0">
                        <Select value={value} onValueChange={(val) => handleBindingChange(campName, val)}>
                          <SelectTrigger className="w-full bg-[var(--bg-2)]">
                            <SelectValue placeholder="Selecione o destino" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="create_new" className="font-medium text-[var(--tg-red)]">+ Criar Nova Campanha</SelectItem>
                            {existingCampaigns?.filter(c => c.platform === parseResult.platform).map(c => (
                              <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-8 flex justify-end gap-3">
                <Button variant="outline" onClick={() => setStep(1)}>Cancelar</Button>
                <Button onClick={() => handleSubmit(false)} disabled={createImport.isPending}>
                  {createImport.isPending ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Check className="w-4 h-4 mr-2" />}
                  Concluir Importação
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
