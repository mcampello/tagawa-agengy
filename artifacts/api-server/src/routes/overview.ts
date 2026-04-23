import { Router, type IRouter, type Request, type Response } from "express";
import { db, productsTable, clientsTable, weeksTable, importsTable, alertsTable } from "@workspace/db";
import { and, eq, desc, sql } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";

const router: IRouter = Router();
router.use(requireAuth);

function isoWeek(date: Date): { year: number; week: number } {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { year: d.getUTCFullYear(), week };
}

router.get("/overview", async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const products = await db
    .select({
      productId: productsTable.id,
      productName: productsTable.name,
      clientId: clientsTable.id,
      clientName: clientsTable.name,
    })
    .from(productsTable)
    .innerJoin(clientsTable, eq(clientsTable.id, productsTable.clientId))
    .where(eq(clientsTable.userId, userId));

  const now = new Date();
  const { year, week } = isoWeek(now);

  type Status = "pendente" | "sem_veiculacao" | "importada";
  const cards = await Promise.all(products.map(async (p) => {
    const [w] = await db.select().from(weeksTable).where(and(
      eq(weeksTable.productId, p.productId),
      eq(weeksTable.year, year),
      eq(weeksTable.isoWeek, week),
    ));
    let importedPlatforms: string[] = [];
    let status: Status = "pendente";
    if (w) {
      status = w.status as Status;
      const imps = await db.select({ platform: importsTable.platform }).from(importsTable).where(eq(importsTable.weekId, w.id));
      importedPlatforms = imps.map(i => i.platform);
    }
    let statusColor: "green" | "yellow" | "gray" | "red";
    if (status === "sem_veiculacao") statusColor = "gray";
    else if (importedPlatforms.length === 3) statusColor = "green";
    else if (importedPlatforms.length > 0) statusColor = "yellow";
    else statusColor = "red";

    let criticalAlertCount = 0, warningAlertCount = 0;
    if (w) {
      const alerts = await db.select().from(alertsTable).where(and(eq(alertsTable.productId, p.productId), eq(alertsTable.weekId, w.id)));
      for (const a of alerts) {
        if (a.level === "critical" || a.level === "Crítico") criticalAlertCount++;
        else if (a.level === "warning" || a.level === "Aviso") warningAlertCount++;
      }
    }

    return {
      productId: p.productId,
      productName: p.productName,
      clientId: p.clientId,
      clientName: p.clientName,
      currentWeekStatus: status,
      importedPlatforms,
      criticalAlertCount,
      warningAlertCount,
      statusColor,
    };
  }));

  // Sort by criticality
  const order: Record<string, number> = { red: 0, yellow: 1, gray: 2, green: 3 };
  cards.sort((a, b) => order[a.statusColor] - order[b.statusColor]);
  res.json(cards);
});

export default router;
