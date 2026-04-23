import { useState, useEffect, useRef } from "react";
import { useGenerateAutoInsights, useChatInsights } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Sparkles, MessageSquare, Send } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";

interface InsightsPanelProps {
  productId: string;
  weekId: string;
  contextData: any;
}

export default function InsightsPanel({ productId, weekId, contextData }: InsightsPanelProps) {
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [chatHistory, setChatHistory] = useState<{ role: "user" | "assistant", content: string }[]>([]);

  const autoInsights = useGenerateAutoInsights();
  const chatInsights = useChatInsights();

  const handleGenerateAuto = () => {
    autoInsights.mutate({
      data: {
        productId,
        weekId,
        context: JSON.stringify(contextData)
      }
    });
  };

  // Auto-generate insights once per (productId, weekId) when the panel mounts
  // or when the user navigates to a different week. Manual regenerate remains
  // available via the button.
  const triggeredKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!productId || !weekId) return;
    const key = `${productId}::${weekId}`;
    if (triggeredKeyRef.current === key) return;
    triggeredKeyRef.current = key;
    autoInsights.reset();
    autoInsights.mutate({
      data: { productId, weekId, context: JSON.stringify(contextData) },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, weekId]);

  const handleSendChat = () => {
    if (!chatInput.trim() || chatInsights.isPending) return;
    
    const newHistory = [...chatHistory, { role: "user" as const, content: chatInput }];
    setChatHistory(newHistory);
    setChatInput("");

    chatInsights.mutate({
      data: {
        productId,
        weekId,
        context: JSON.stringify(contextData),
        history: newHistory
      }
    }, {
      onSuccess: (data) => {
        setChatHistory(prev => [...prev, { role: "assistant", content: data.reply }]);
      }
    });
  };

  return (
    <Card className="border-[var(--stroke-1)] bg-[var(--bg-2)] shadow-none flex flex-col h-full">
      <CardHeader className="pb-3 border-b border-[var(--stroke-1)] flex flex-row items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <div className="eyebrow text-[var(--fg-3)]">Análise</div>
          <CardTitle className="text-base font-serif font-medium tracking-tight flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--tg-accent-gold)]" /> 
            Insights da IA
          </CardTitle>
          <p className="text-xs text-[var(--fg-3)]">Leitura automática do desempenho desta semana.</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setIsChatOpen(!isChatOpen)} className="h-8 text-[var(--fg-3)] shrink-0">
          <MessageSquare className="w-4 h-4 mr-2" />
          {isChatOpen ? "Voltar" : "Conversar"}
        </Button>
      </CardHeader>
      
      <CardContent className="p-0 flex-1 overflow-hidden flex flex-col">
        {!isChatOpen ? (
          <div className="p-6 overflow-y-auto">
            {autoInsights.data ? (
              <div className="space-y-6">
                {autoInsights.data.insights.map((insight, i) => (
                  <div key={i} className="space-y-1">
                    <h4 className="font-medium text-sm text-[var(--tg-ink)]">{insight.title}</h4>
                    <p className="text-sm text-[var(--fg-2)] leading-relaxed">{insight.body}</p>
                  </div>
                ))}
              </div>
            ) : autoInsights.isPending ? (
              <div className="flex items-center justify-center py-12 text-sm text-[var(--fg-3)]">
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Gerando insights...
              </div>
            ) : (
              <div className="text-center py-8">
                <p className="text-sm text-[var(--fg-3)] mb-4">
                  {autoInsights.isError
                    ? "Não foi possível gerar insights automaticamente."
                    : "Sem insights disponíveis para esta semana."}
                </p>
                <Button
                  onClick={handleGenerateAuto}
                  disabled={autoInsights.isPending}
                  className="bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white"
                >
                  <Sparkles className="w-4 h-4 mr-2" />
                  Regenerar
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col h-full max-h-[400px]">
            <ScrollArea className="flex-1 p-4">
              <div className="space-y-4">
                {chatHistory.length === 0 && (
                  <div className="text-center text-sm text-[var(--fg-3)] py-4">
                    Faça perguntas sobre o desempenho desta semana.
                  </div>
                )}
                {chatHistory.map((msg, i) => (
                  <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] rounded-lg px-4 py-2 text-sm ${
                      msg.role === 'user' 
                        ? 'bg-[var(--tg-red-wash)] text-[var(--tg-red-deep)]' 
                        : 'bg-[var(--bg-3)] text-[var(--fg-2)] border border-[var(--stroke-1)]'
                    }`}>
                      {msg.content}
                    </div>
                  </div>
                ))}
                {chatInsights.isPending && (
                  <div className="flex justify-start">
                    <div className="bg-[var(--bg-3)] border border-[var(--stroke-1)] rounded-lg px-4 py-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--fg-3)]" />
                    </div>
                  </div>
                )}
              </div>
            </ScrollArea>
            <div className="p-3 border-t border-[var(--stroke-1)] bg-[var(--bg-3)]">
              <form onSubmit={(e) => { e.preventDefault(); handleSendChat(); }} className="flex gap-2">
                <Input 
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Pergunte à IA..."
                  className="flex-1 bg-[var(--bg-1)] border-[var(--stroke-1)] focus-visible:ring-[var(--tg-red)]"
                  disabled={chatInsights.isPending}
                />
                <Button type="submit" size="icon" disabled={!chatInput.trim() || chatInsights.isPending} className="shrink-0 bg-[var(--tg-red)] hover:bg-[var(--tg-red-deep)] text-white">
                  <Send className="w-4 h-4" />
                </Button>
              </form>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
