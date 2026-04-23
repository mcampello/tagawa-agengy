import { Router, type IRouter, type Request, type Response } from "express";
import { db, weeksTable, importsTable, productsTable, clientsTable } from "@workspace/db";
import { UpdateWeekStatusBody } from "@workspace/api-zod";
import { and, eq, desc, asc } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";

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

router.get("/weeks", async (req: Request, res: Response) => {
  const productId = req.query.productId as string;
  if (!productId || !(await userOwnsProduct(req.user!.id, productId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const weeks = await db.select().from(weeksTable).where(eq(weeksTable.productId, productId))
    .orderBy(desc(weeksTable.year), desc(weeksTable.isoWeek));
  const imports = await db.select().from(importsTable).where(eq(importsTable.productId, productId));
  const importsByWeek: Record<string, string[]> = {};
  for (const imp of imports) {
    (importsByWeek[imp.weekId] ??= []).push(imp.platform);
  }
  res.json(weeks.map((w) => ({ ...w, importedPlatforms: importsByWeek[w.id] ?? [] })));
});

router.patch("/weeks/:id", async (req: Request, res: Response) => {
  const body = UpdateWeekStatusBody.parse(req.body);
  // Verify ownership through week → product → client
  const [w] = await db.select({ productId: weeksTable.productId }).from(weeksTable).where(eq(weeksTable.id, String(req.params.id)));
  if (!w || !(await userOwnsProduct(req.user!.id, w.productId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const [row] = await db.update(weeksTable)
    .set({ status: body.status, noDataReason: body.noDataReason ?? null })
    .where(eq(weeksTable.id, String(req.params.id)))
    .returning();
  res.json({ ...row, importedPlatforms: [] });
});

export default router;
