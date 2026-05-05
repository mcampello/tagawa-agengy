import { Router, type IRouter, type Request, type Response } from "express";
import {
  db,
  campaignsTable,
  productsTable,
  clientsTable,
  objectivesTable,
  vehiclesTable,
} from "@workspace/db";
import { CreateCampaignBody, UpdateCampaignBody } from "@workspace/api-zod";
import { and, eq, asc } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";
import { isUniqueViolation } from "../lib/pgErrors";

const router: IRouter = Router();
router.use(requireAuth);

async function getProductOwnership(userId: string, productId: string): Promise<{ clientId: string } | null> {
  const [row] = await db
    .select({ clientId: productsTable.clientId, uid: clientsTable.userId })
    .from(productsTable)
    .innerJoin(clientsTable, eq(clientsTable.id, productsTable.clientId))
    .where(eq(productsTable.id, productId));
  if (!row || row.uid !== userId) return null;
  return { clientId: row.clientId };
}

type Validity = "ok" | "not_found" | "archived";

async function checkObjective(objectiveId: string, clientId: string): Promise<Validity> {
  const [row] = await db
    .select({ id: objectivesTable.id, isArchived: objectivesTable.isArchived })
    .from(objectivesTable)
    .where(and(eq(objectivesTable.id, objectiveId), eq(objectivesTable.clientId, clientId)));
  if (!row) return "not_found";
  return row.isArchived ? "archived" : "ok";
}

async function checkVehicle(vehicleId: string, clientId: string): Promise<Validity> {
  const [row] = await db
    .select({ id: vehiclesTable.id, isArchived: vehiclesTable.isArchived })
    .from(vehiclesTable)
    .where(and(eq(vehiclesTable.id, vehicleId), eq(vehiclesTable.clientId, clientId)));
  if (!row) return "not_found";
  return row.isArchived ? "archived" : "ok";
}

const campaignSelectShape = {
  id: campaignsTable.id,
  clientId: campaignsTable.clientId,
  productId: campaignsTable.productId,
  objectiveId: campaignsTable.objectiveId,
  objectiveName: objectivesTable.name,
  objectiveColor: objectivesTable.color,
  objectiveSortOrder: objectivesTable.sortOrder,
  vehicleId: campaignsTable.vehicleId,
  vehicleName: vehiclesTable.name,
  vehicleColor: vehiclesTable.color,
  vehicleSortOrder: vehiclesTable.sortOrder,
  name: campaignsTable.name,
  platform: campaignsTable.platform,
  platformCampaignId: campaignsTable.platformCampaignId,
  isArchived: campaignsTable.isArchived,
  createdAt: campaignsTable.createdAt,
} as const;

async function loadCampaignWithMeta(campaignId: string) {
  const [row] = await db
    .select(campaignSelectShape)
    .from(campaignsTable)
    .innerJoin(objectivesTable, eq(objectivesTable.id, campaignsTable.objectiveId))
    .innerJoin(vehiclesTable, eq(vehiclesTable.id, campaignsTable.vehicleId))
    .where(eq(campaignsTable.id, campaignId));
  return row ?? null;
}

router.get("/campaigns", async (req: Request, res: Response) => {
  const productId = req.query.productId as string;
  const owned = productId ? await getProductOwnership(req.user!.id, productId) : null;
  if (!owned) { res.status(403).json({ error: "Forbidden" }); return; }
  const rows = await db
    .select(campaignSelectShape)
    .from(campaignsTable)
    .innerJoin(objectivesTable, eq(objectivesTable.id, campaignsTable.objectiveId))
    .innerJoin(vehiclesTable, eq(vehiclesTable.id, campaignsTable.vehicleId))
    .where(eq(campaignsTable.productId, productId))
    .orderBy(asc(objectivesTable.sortOrder), asc(vehiclesTable.sortOrder), asc(campaignsTable.name));
  res.json(rows);
});

router.post("/campaigns", async (req: Request, res: Response) => {
  const body = CreateCampaignBody.parse(req.body);
  const owned = await getProductOwnership(req.user!.id, body.productId);
  if (!owned) { res.status(403).json({ error: "Forbidden" }); return; }
  const objCheck = await checkObjective(body.objectiveId, owned.clientId);
  if (objCheck === "not_found") { res.status(400).json({ error: "BadRequest", message: "Objetivo não pertence ao cliente." }); return; }
  if (objCheck === "archived") { res.status(400).json({ error: "BadRequest", message: "Objetivo arquivado não pode ser usado em novas campanhas." }); return; }
  const vehCheck = await checkVehicle(body.vehicleId, owned.clientId);
  if (vehCheck === "not_found") { res.status(400).json({ error: "BadRequest", message: "Veículo não pertence ao cliente." }); return; }
  if (vehCheck === "archived") { res.status(400).json({ error: "BadRequest", message: "Veículo arquivado não pode ser usado em novas campanhas." }); return; }
  try {
    const [inserted] = await db.insert(campaignsTable).values({
      clientId: owned.clientId,
      productId: body.productId,
      objectiveId: body.objectiveId,
      vehicleId: body.vehicleId,
      name: body.name,
      platform: body.platform,
      platformCampaignId: body.platformCampaignId,
    }).returning({ id: campaignsTable.id });
    const row = await loadCampaignWithMeta(inserted.id);
    res.json(row);
  } catch (err: unknown) {
    if (isUniqueViolation(err, "uq_campaigns_client_platform_extid")) {
      res.status(409).json({
        error: "Conflict",
        message: "Já existe uma campanha neste cliente para a mesma plataforma e ID nativo.",
      });
      return;
    }
    throw err;
  }
});

async function getCampaignOwnership(userId: string, campaignId: string): Promise<{ clientId: string } | null> {
  const [row] = await db
    .select({ clientId: productsTable.clientId, uid: clientsTable.userId })
    .from(campaignsTable)
    .innerJoin(productsTable, eq(productsTable.id, campaignsTable.productId))
    .innerJoin(clientsTable, eq(clientsTable.id, productsTable.clientId))
    .where(eq(campaignsTable.id, campaignId));
  if (!row || row.uid !== userId) return null;
  return { clientId: row.clientId };
}

router.patch("/campaigns/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const owned = await getCampaignOwnership(req.user!.id, id);
  if (!owned) { res.status(403).json({ error: "Forbidden" }); return; }
  const body = UpdateCampaignBody.parse(req.body);
  if (body.objectiveId) {
    const objCheck = await checkObjective(body.objectiveId, owned.clientId);
    if (objCheck === "not_found") { res.status(400).json({ error: "BadRequest", message: "Objetivo não pertence ao cliente." }); return; }
    if (objCheck === "archived") { res.status(400).json({ error: "BadRequest", message: "Objetivo arquivado não pode ser atribuído a uma campanha." }); return; }
  }
  if (body.vehicleId) {
    const vehCheck = await checkVehicle(body.vehicleId, owned.clientId);
    if (vehCheck === "not_found") { res.status(400).json({ error: "BadRequest", message: "Veículo não pertence ao cliente." }); return; }
    if (vehCheck === "archived") { res.status(400).json({ error: "BadRequest", message: "Veículo arquivado não pode ser atribuído a uma campanha." }); return; }
  }
  if (body.platformCampaignId !== undefined && !body.platformCampaignId.trim()) {
    res.status(400).json({ error: "BadRequest", message: "ID da campanha (plataforma) é obrigatório." }); return;
  }
  try {
    await db.update(campaignsTable).set({
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.platform !== undefined ? { platform: body.platform } : {}),
      ...(body.objectiveId !== undefined ? { objectiveId: body.objectiveId } : {}),
      ...(body.vehicleId !== undefined ? { vehicleId: body.vehicleId } : {}),
      ...(body.platformCampaignId !== undefined ? { platformCampaignId: body.platformCampaignId.trim() } : {}),
      ...(body.isArchived !== undefined ? { isArchived: body.isArchived } : {}),
    }).where(eq(campaignsTable.id, id));
    const row = await loadCampaignWithMeta(id);
    res.json(row);
  } catch (err: unknown) {
    if (isUniqueViolation(err, "uq_campaigns_client_platform_extid")) {
      res.status(409).json({
        error: "Conflict",
        message: "Já existe outra campanha neste cliente para a mesma plataforma e ID nativo.",
      });
      return;
    }
    throw err;
  }
});

router.delete("/campaigns/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!(await getCampaignOwnership(req.user!.id, id))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  await db.delete(campaignsTable).where(eq(campaignsTable.id, id));
  res.json({ ok: true });
});

export default router;
