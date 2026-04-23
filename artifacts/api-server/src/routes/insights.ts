import { Router, type IRouter, type Request, type Response } from "express";
import { getAnthropic, isAnthropicConfigured } from "@workspace/integrations-anthropic-ai";
import { GenerateAutoInsightsBody, ChatInsightsBody } from "@workspace/api-zod";
import { db, productsTable, clientsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";
import { checkAndIncrementRate } from "../lib/rateLimit";

const router: IRouter = Router();
router.use(requireAuth);

async function userOwnsProduct(userId: string, productId: string): Promise<boolean> {
  const [row] = await db
    .select({ uid: clientsTable.userId })
    .from(productsTable)
    .innerJoin(clientsTable, eq(clientsTable.id, productsTable.clientId))
    .where(eq(productsTable.id, productId));
  return !!row && row.uid === userId;
}

const MODEL = "claude-sonnet-4-5";
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60 * 60 * 1000;

const SYSTEM_PROMPT = `Você é um analista de mídia paga sênior trabalhando para a Tagawa Performance.
Linguagem: Português-BR exclusivamente. Tom: sóbrio, conciso, técnico. Sem emojis. Sem hype.
Sempre fundamente as respostas nos dados fornecidos. Quando não houver dados suficientes, diga isso.
Responda em prosa direta, com números formatados em padrão BR (R$ 1.240,50; 12,5%).`;

router.post("/insights/auto", async (req: Request, res: Response) => {
  const body = GenerateAutoInsightsBody.parse(req.body);
  if (!(await userOwnsProduct(req.user!.id, body.productId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  if (!checkAndIncrementRate(req.user!.id, RATE_LIMIT, RATE_WINDOW_MS)) {
    res.status(429).json({ error: "Rate limit excedido. Tente novamente em alguns minutos." });
    return;
  }

  const userPrompt = `Dados agregados do produto/semana selecionada:\n\n${body.context}\n\nGere de 4 a 6 insights curtos e acionáveis. Responda EXCLUSIVAMENTE em JSON válido no formato:
{"insights":[{"title":"...","body":"..."}]}
- title: até 60 caracteres
- body: 1 a 3 frases, máximo 300 caracteres`;

  if (!isAnthropicConfigured()) {
    res.status(503).json({ error: "Integração de IA indisponível." });
    return;
  }
  try {
    const message = await getAnthropic().messages.create({
      model: MODEL,
      max_tokens: 2048,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userPrompt }],
    });
    const block = message.content[0];
    const text = block?.type === "text" ? block.text : "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    let insights: { title: string; body: string }[] = [];
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed.insights)) insights = parsed.insights;
      } catch { /* ignore */ }
    }
    res.json({ insights });
  } catch (err) {
    req.log.error({ err }, "Auto insights error");
    res.status(500).json({ error: "Falha ao gerar insights" });
  }
});

router.post("/insights/chat", async (req: Request, res: Response) => {
  const body = ChatInsightsBody.parse(req.body);
  if (!(await userOwnsProduct(req.user!.id, body.productId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  if (!checkAndIncrementRate(req.user!.id, RATE_LIMIT, RATE_WINDOW_MS)) {
    res.status(429).json({ error: "Rate limit excedido. Tente novamente em alguns minutos." });
    return;
  }

  const messages = [
    { role: "user" as const, content: `Contexto dos dados:\n\n${body.context}` },
    { role: "assistant" as const, content: "Entendido. Estou pronto para responder com base nesses dados." },
    ...body.history.map(m => ({ role: m.role as "user" | "assistant", content: m.content })),
  ];

  if (!isAnthropicConfigured()) {
    res.status(503).json({ error: "Integração de IA indisponível." });
    return;
  }
  try {
    const message = await getAnthropic().messages.create({
      model: MODEL,
      max_tokens: 2048,
      system: SYSTEM_PROMPT,
      messages,
    });
    const block = message.content[0];
    const reply = block?.type === "text" ? block.text : "";
    res.json({ reply });
  } catch (err) {
    req.log.error({ err }, "Chat insights error");
    res.status(500).json({ error: "Falha ao gerar resposta" });
  }
});

export default router;
