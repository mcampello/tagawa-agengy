import { Router, type IRouter, type Request, type Response } from "express";
import { db, objectivesTable, clientsTable, campaignsTable, productsTable } from "@workspace/db";
import { CreateObjectiveBody, UpdateObjectiveBody, ReorderObjectivesBody } from "@workspace/api-zod";
import { and, eq, asc, sql } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";
import { isUniqueViolation } from "../lib/pgErrors";

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
type ColorUpdate =
  | { kind: "skip" }
  | { kind: "set"; value: string | null }
  | { kind: "invalid" };
function normalizeColor(value: unknown): ColorUpdate {
  if (value === undefined) return { kind: "skip" };
  if (value === null) return { kind: "set", value: null };
  if (typeof value !== "string") return { kind: "invalid" };
  const trimmed = value.trim();
  if (!trimmed) return { kind: "set", value: null };
  if (!HEX_COLOR_RE.test(trimmed)) return { kind: "invalid" };
  return { kind: "set", value: trimmed.toLowerCase() };
}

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
      sortOrder: objectivesTable.sortOrder,
      color: objectivesTable.color,
      createdAt: objectivesTable.createdAt,
      usageCount: sql<number>`COUNT(${campaignsTable.id})::int`.as("usage_count"),
    })
    .from(objectivesTable)
    .leftJoin(campaignsTable, eq(campaignsTable.objectiveId, objectivesTable.id))
    .where(eq(objectivesTable.clientId, clientId))
    .groupBy(objectivesTable.id)
    .orderBy(asc(objectivesTable.sortOrder), asc(objectivesTable.name));
  res.json(rows);
});

router.post("/objectives", async (req: Request, res: Response) => {
  const body = CreateObjectiveBody.parse(req.body);
  if (!(await userOwnsClient(req.user!.id, body.clientId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const name = body.name.trim();
  // New objectives go to the end of the list so the user's existing manual
  // ordering isn't disturbed by inserts.
  const [{ next }] = await db
    .select({ next: sql<number>`COALESCE(MAX(${objectivesTable.sortOrder}), -1) + 1` })
    .from(objectivesTable)
    .where(eq(objectivesTable.clientId, body.clientId));
  try {
    const [row] = await db
      .insert(objectivesTable)
      .values({ clientId: body.clientId, name, sortOrder: Number(next) })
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
  const colorUpdate = normalizeColor(body.color);
  if (colorUpdate.kind === "invalid") {
    res.status(400).json({
      error: "BadRequest",
      message: "Cor inválida: use uma string hexadecimal no formato #rrggbb ou null para limpar.",
    });
    return;
  }
  const [row] = await db
    .update(objectivesTable)
    .set({
      ...(body.name !== undefined ? { name: body.name.trim() } : {}),
      ...(body.isArchived !== undefined ? { isArchived: body.isArchived } : {}),
      ...(colorUpdate.kind === "set" ? { color: colorUpdate.value } : {}),
    })
    .where(eq(objectivesTable.id, id))
    .returning();
  res.json(row);
});

router.post("/objectives/reorder", async (req: Request, res: Response) => {
  const body = ReorderObjectivesBody.parse(req.body);
  if (!(await userOwnsClient(req.user!.id, body.clientId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  // Reorder must include every objective belonging to the client exactly once,
  // so we can deterministically rewrite sort_order without leaving stale rows.
  const ownedRows = await db
    .select({ id: objectivesTable.id })
    .from(objectivesTable)
    .where(eq(objectivesTable.clientId, body.clientId));
  const ownedIds = new Set(ownedRows.map((r) => r.id));
  const requestedIds = new Set(body.ids);
  if (
    body.ids.length !== ownedIds.size ||
    requestedIds.size !== body.ids.length ||
    body.ids.some((id) => !ownedIds.has(id))
  ) {
    res.status(400).json({
      error: "BadRequest",
      message: "Lista de ids inválida: deve conter exatamente uma vez cada objetivo do cliente.",
    });
    return;
  }
  if (body.ids.length === 0) { res.json({ ok: true }); return; }
  await db.transaction(async (tx) => {
    for (let i = 0; i < body.ids.length; i++) {
      await tx
        .update(objectivesTable)
        .set({ sortOrder: i })
        .where(and(eq(objectivesTable.id, body.ids[i]), eq(objectivesTable.clientId, body.clientId)));
    }
  });
  res.json({ ok: true });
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
