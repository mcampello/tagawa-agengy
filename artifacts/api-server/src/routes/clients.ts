import { Router, type IRouter, type Request, type Response } from "express";
import { db, clientsTable } from "@workspace/db";
import { CreateClientBody } from "@workspace/api-zod";
import { and, eq, asc } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";

const router: IRouter = Router();

router.use(requireAuth);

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
  // Objetivos e veículos são listas globais da conta (do usuário) e não são
  // semeadas por cliente — o novo cliente já enxerga as listas existentes.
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
