import { Router, type IRouter, type Request, type Response } from "express";
import { db, objectivesTable, clientsTable, campaignsTable, productsTable } from "@workspace/db";
import { CreateObjectiveBody, UpdateObjectiveBody } from "@workspace/api-zod";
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

async function userOwnsObjective(userId: string, objectiveId: string): Promise<{ clientId: string } | null> {
  const [row] = await db
    .select({ clientId: objectivesTable.clientId, uid: clientsTable.userId })
    .from(objectivesTable)
    .innerJoin(clientsTable, eq(clientsTable.id, objectivesTable.clientId))
    .where(eq(objectivesTable.id, objectiveId));
  if (!row || row.uid !== userId) return null;
  return { clientId: row.clientId };
}

router.get("/objectives", async (req: Request, res: Response) => {
  const clientId = req.query.clientId as string;
  if (!clientId || !(await userOwnsClient(req.user!.id, clientId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const rows = await db
    .select({
      id: objectivesTable.id,
      clientId: objectivesTable.clientId,
      name: objectivesTable.name,
      isArchived: objectivesTable.isArchived,
      createdAt: objectivesTable.createdAt,
      usageCount: sql<number>`COUNT(${campaignsTable.id})::int`.as("usage_count"),
    })
    .from(objectivesTable)
    .leftJoin(campaignsTable, eq(campaignsTable.objectiveId, objectivesTable.id))
    .where(eq(objectivesTable.clientId, clientId))
    .groupBy(objectivesTable.id)
    .orderBy(asc(objectivesTable.name));
  res.json(rows);
});

router.post("/objectives", async (req: Request, res: Response) => {
  const body = CreateObjectiveBody.parse(req.body);
  if (!(await userOwnsClient(req.user!.id, body.clientId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const name = body.name.trim();
  try {
    const [row] = await db
      .insert(objectivesTable)
      .values({ clientId: body.clientId, name })
      .returning();
    res.json(row);
  } catch (err: unknown) {
    if (isUniqueViolation(err, "uq_objectives_client_name")) {
      const [existing] = await db
        .select()
        .from(objectivesTable)
        .where(and(eq(objectivesTable.clientId, body.clientId), eq(objectivesTable.name, name)));
      res.json(existing);
      return;
    }
    throw err;
  }
});

router.patch("/objectives/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!(await userOwnsObjective(req.user!.id, id))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const body = UpdateObjectiveBody.parse(req.body);
  const [row] = await db
    .update(objectivesTable)
    .set({
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.isArchived !== undefined ? { isArchived: body.isArchived } : {}),
    })
    .where(eq(objectivesTable.id, id))
    .returning();
  res.json(row);
});

router.delete("/objectives/:id", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (!(await userOwnsObjective(req.user!.id, id))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  // Reject delete if any campaign references this objective.
  const used = await db
    .select({ id: campaignsTable.id })
    .from(campaignsTable)
    .innerJoin(productsTable, eq(productsTable.id, campaignsTable.productId))
    .where(eq(campaignsTable.objectiveId, id))
    .limit(1);
  if (used.length > 0) {
    res.status(409).json({
      error: "InUse",
      message: "Não é possível excluir: objetivo está em uso por campanhas. Arquive em vez de excluir.",
      usageCount: 1,
    });
    return;
  }
  await db.delete(objectivesTable).where(eq(objectivesTable.id, id));
  res.json({ ok: true });
});

export default router;
