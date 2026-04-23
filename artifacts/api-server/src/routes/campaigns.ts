import { Router, type IRouter, type Request, type Response } from "express";
import { db, campaignsTable, productsTable, clientsTable, campaignMappingsTable } from "@workspace/db";
import { CreateCampaignBody } from "@workspace/api-zod";
import { and, eq, asc } from "drizzle-orm";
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

router.get("/campaigns", async (req: Request, res: Response) => {
  const productId = req.query.productId as string;
  if (!productId || !(await userOwnsProduct(req.user!.id, productId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const rows = await db.select().from(campaignsTable).where(eq(campaignsTable.productId, productId)).orderBy(asc(campaignsTable.name));
  res.json(rows);
});

router.post("/campaigns", async (req: Request, res: Response) => {
  const body = CreateCampaignBody.parse(req.body);
  if (!(await userOwnsProduct(req.user!.id, body.productId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const [row] = await db.insert(campaignsTable).values({
    productId: body.productId,
    name: body.name,
    platform: body.platform,
  }).returning();
  res.json(row);
});

router.get("/campaign-mappings", async (req: Request, res: Response) => {
  const productId = req.query.productId as string;
  if (!productId || !(await userOwnsProduct(req.user!.id, productId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const rows = await db.select().from(campaignMappingsTable).where(eq(campaignMappingsTable.productId, productId));
  res.json(rows);
});

export default router;
