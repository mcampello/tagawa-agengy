import { Router, type IRouter, type Request, type Response } from "express";
import { db, clientsTable, objectivesTable, vehiclesTable } from "@workspace/db";
import { CreateClientBody } from "@workspace/api-zod";
import { and, eq, asc } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";

const router: IRouter = Router();

router.use(requireAuth);

const DEFAULT_OBJECTIVES = ["Geração de leads", "Awareness"];
const DEFAULT_VEHICLES = ["Google Search", "Meta", "YouTube"];

async function seedDefaults(clientId: string): Promise<void> {
  await db
    .insert(objectivesTable)
    .values(DEFAULT_OBJECTIVES.map((name) => ({ clientId, name })))
    .onConflictDoNothing();
  await db
    .insert(vehiclesTable)
    .values(DEFAULT_VEHICLES.map((name) => ({ clientId, name })))
    .onConflictDoNothing();
}

router.get("/clients", async (req: Request, res: Response) => {
  const rows = await db
    .select()
    .from(clientsTable)
    .where(eq(clientsTable.userId, req.user!.id))
    .orderBy(asc(clientsTable.name));
  res.json(rows);
});

router.post("/clients", async (req: Request, res: Response) => {
  const body = CreateClientBody.parse(req.body);
  const [row] = await db
    .insert(clientsTable)
    .values({ userId: req.user!.id, name: body.name })
    .returning();
  await seedDefaults(row.id);
  res.json(row);
});

router.patch("/clients/:id", async (req: Request, res: Response) => {
  const body = CreateClientBody.parse(req.body);
  const [row] = await db
    .update(clientsTable)
    .set({ name: body.name })
    .where(and(eq(clientsTable.id, String(req.params.id)), eq(clientsTable.userId, req.user!.id)))
    .returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(row);
});

router.delete("/clients/:id", async (req: Request, res: Response) => {
  await db
    .delete(clientsTable)
    .where(and(eq(clientsTable.id, String(req.params.id)), eq(clientsTable.userId, req.user!.id)));
  res.json({ ok: true });
});

export default router;
