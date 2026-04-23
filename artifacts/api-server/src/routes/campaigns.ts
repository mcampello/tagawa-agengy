import { Router, type IRouter, type Request, type Response } from "express";
import { db, campaignsTable, productsTable, clientsTable, campaignMappingsTable } from "@workspace/db";
import { CreateCampaignBody, UpdateCampaignBody } from "@workspace/api-zod";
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

async function userOwnsCampaign(userId: string, campaignId: string): Promise<{ productId: string } | null> {
  const [row] = await db
    .select({ productId: campaignsTable.productId, uid: clientsTable.userId })
    .from(campaignsTable)
    .innerJoin(productsTable, eq(productsTable.id, campaignsTable.productId))
    .innerJoin(clientsTable, eq(clientsTable.id, productsTable.clientId))
    .where(eq(campaignsTable.id, campaignId));
  if (!row || row.uid !== userId) return null;
  return { productId: row.productId };
}

router.patch("/campaigns/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!(await userOwnsCampaign(req.user!.id, id))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const body = UpdateCampaignBody.parse(req.body);
  const [row] = await db.update(campaignsTable).set({
    ...(body.name !== undefined ? { name: body.name } : {}),
    ...(body.platform !== undefined ? { platform: body.platform } : {}),
  }).where(eq(campaignsTable.id, id)).returning();
  res.json(row);
});

router.delete("/campaigns/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!(await userOwnsCampaign(req.user!.id, id))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  await db.delete(campaignsTable).where(eq(campaignsTable.id, id));
  res.json({ ok: true });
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
