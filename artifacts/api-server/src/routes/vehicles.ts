import { Router, type IRouter, type Request, type Response } from "express";
import { db, vehiclesTable, clientsTable, campaignsTable, productsTable } from "@workspace/db";
import { CreateVehicleBody, UpdateVehicleBody } from "@workspace/api-zod";
import { and, eq, asc, sql } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";
import { isUniqueViolation } from "../lib/pgErrors";

const router: IRouter = Router();
router.use(requireAuth);

async function userOwnsClient(userId: string, clientId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: clientsTable.id })
    .from(clientsTable)
    .where(and(eq(clientsTable.id, clientId), eq(clientsTable.userId, userId)));
  return !!row;
}

async function userOwnsVehicle(userId: string, vehicleId: string): Promise<{ clientId: string } | null> {
  const [row] = await db
    .select({ clientId: vehiclesTable.clientId, uid: clientsTable.userId })
    .from(vehiclesTable)
    .innerJoin(clientsTable, eq(clientsTable.id, vehiclesTable.clientId))
    .where(eq(vehiclesTable.id, vehicleId));
  if (!row || row.uid !== userId) return null;
  return { clientId: row.clientId };
}

router.get("/vehicles", async (req: Request, res: Response) => {
  const clientId = req.query.clientId as string;
  if (!clientId || !(await userOwnsClient(req.user!.id, clientId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const rows = await db
    .select({
      id: vehiclesTable.id,
      clientId: vehiclesTable.clientId,
      name: vehiclesTable.name,
      isArchived: vehiclesTable.isArchived,
      createdAt: vehiclesTable.createdAt,
      usageCount: sql<number>`COUNT(${campaignsTable.id})::int`.as("usage_count"),
    })
    .from(vehiclesTable)
    .leftJoin(campaignsTable, eq(campaignsTable.vehicleId, vehiclesTable.id))
    .where(eq(vehiclesTable.clientId, clientId))
    .groupBy(vehiclesTable.id)
    .orderBy(asc(vehiclesTable.name));
  res.json(rows);
});

router.post("/vehicles", async (req: Request, res: Response) => {
  const body = CreateVehicleBody.parse(req.body);
  if (!(await userOwnsClient(req.user!.id, body.clientId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const name = body.name.trim();
  try {
    const [row] = await db
      .insert(vehiclesTable)
      .values({ clientId: body.clientId, name })
      .returning();
    res.json(row);
  } catch (err: unknown) {
    if (isUniqueViolation(err, "uq_vehicles_client_name")) {
      const [existing] = await db
        .select()
        .from(vehiclesTable)
        .where(and(eq(vehiclesTable.clientId, body.clientId), eq(vehiclesTable.name, name)));
      res.json(existing);
      return;
    }
    throw err;
  }
});

router.patch("/vehicles/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!(await userOwnsVehicle(req.user!.id, id))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const body = UpdateVehicleBody.parse(req.body);
  const [row] = await db
    .update(vehiclesTable)
    .set({
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.isArchived !== undefined ? { isArchived: body.isArchived } : {}),
    })
    .where(eq(vehiclesTable.id, id))
    .returning();
  res.json(row);
});

router.delete("/vehicles/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!(await userOwnsVehicle(req.user!.id, id))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const used = await db
    .select({ id: campaignsTable.id })
    .from(campaignsTable)
    .innerJoin(productsTable, eq(productsTable.id, campaignsTable.productId))
    .where(eq(campaignsTable.vehicleId, id))
    .limit(1);
  if (used.length > 0) {
    res.status(409).json({
      error: "InUse",
      message: "Não é possível excluir: veículo está em uso por campanhas. Arquive em vez de excluir.",
      usageCount: 1,
    });
    return;
  }
  await db.delete(vehiclesTable).where(eq(vehiclesTable.id, id));
  res.json({ ok: true });
});

export default router;
