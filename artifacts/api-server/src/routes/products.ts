import { Router, type IRouter, type Request, type Response } from "express";
import { db, clientsTable, productsTable } from "@workspace/db";
import { CreateProductBody } from "@workspace/api-zod";
import { and, eq, asc } from "drizzle-orm";
import { requireAuth } from "../middlewares/requireAuth";

const router: IRouter = Router();

router.use(requireAuth);

async function ensureClientOwned(userId: string, clientId: string) {
  const [c] = await db.select().from(clientsTable).where(and(eq(clientsTable.id, clientId), eq(clientsTable.userId, userId)));
  return !!c;
}

async function ensureProductOwned(userId: string, productId: string) {
  const [row] = await db
    .select({ clientId: productsTable.clientId, userId: clientsTable.userId })
    .from(productsTable)
    .innerJoin(clientsTable, eq(clientsTable.id, productsTable.clientId))
    .where(eq(productsTable.id, productId));
  return row && row.userId === userId;
}

router.get("/products", async (req: Request, res: Response) => {
  const clientId = (req.query.clientId as string | undefined) ?? undefined;
  const baseQuery = db
    .select({
      id: productsTable.id,
      clientId: productsTable.clientId,
      clientName: clientsTable.name,
      name: productsTable.name,
      createdAt: productsTable.createdAt,
    })
    .from(productsTable)
    .innerJoin(clientsTable, eq(clientsTable.id, productsTable.clientId));

  const rows = await (clientId
    ? baseQuery.where(and(eq(clientsTable.userId, req.user!.id), eq(productsTable.clientId, clientId)))
    : baseQuery.where(eq(clientsTable.userId, req.user!.id))
  ).orderBy(asc(productsTable.name));
  res.json(rows);
});

router.get("/products/:id", async (req: Request, res: Response) => {
  const [row] = await db
    .select({
      id: productsTable.id,
      clientId: productsTable.clientId,
      clientName: clientsTable.name,
      name: productsTable.name,
      createdAt: productsTable.createdAt,
    })
    .from(productsTable)
    .innerJoin(clientsTable, eq(clientsTable.id, productsTable.clientId))
    .where(and(eq(productsTable.id, String(req.params.id)), eq(clientsTable.userId, req.user!.id)));
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(row);
});

router.post("/products", async (req: Request, res: Response) => {
  const body = CreateProductBody.parse(req.body);
  if (!(await ensureClientOwned(req.user!.id, body.clientId))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const [row] = await db.insert(productsTable).values({ clientId: body.clientId, name: body.name }).returning();
  res.json({ ...row, clientName: undefined });
});

router.patch("/products/:id", async (req: Request, res: Response) => {
  const body = CreateProductBody.parse(req.body);
  if (!(await ensureProductOwned(req.user!.id, String(req.params.id)))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  const [row] = await db.update(productsTable).set({ name: body.name }).where(eq(productsTable.id, String(req.params.id))).returning();
  res.json(row);
});

router.delete("/products/:id", async (req: Request, res: Response) => {
  if (!(await ensureProductOwned(req.user!.id, String(req.params.id)))) {
    res.status(403).json({ error: "Forbidden" }); return;
  }
  await db.delete(productsTable).where(eq(productsTable.id, String(req.params.id)));
  res.json({ ok: true });
});

export default router;
