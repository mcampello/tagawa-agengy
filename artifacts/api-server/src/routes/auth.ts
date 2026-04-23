import { Router, type IRouter, type Request, type Response } from "express";
import { GetCurrentAuthUserResponse } from "@workspace/api-zod";
import { db, usersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  clearSession,
  createSession,
  getSessionId,
  setSessionCookie,
  timingSafeEqualString,
  type SessionData,
} from "../lib/auth";

const router: IRouter = Router();

const meHandler = (req: Request, res: Response) => {
  res.json(
    GetCurrentAuthUserResponse.parse({
      user: req.isAuthenticated() ? req.user : null,
    }),
  );
};
router.get("/auth/user", meHandler);
router.get("/auth/me", meHandler);

router.post("/auth/login", async (req: Request, res: Response) => {
  const expectedUser = process.env.AUTH_USER;
  const expectedPass = process.env.AUTH_PASSWORD;

  if (!expectedUser || !expectedPass) {
    res.status(500).json({ error: "Autenticação não configurada no servidor." });
    return;
  }

  const body = (req.body ?? {}) as { email?: unknown; password?: unknown };
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!email || !password) {
    res.status(400).json({ error: "Informe e-mail e senha." });
    return;
  }

  const userOk = timingSafeEqualString(email.toLowerCase(), expectedUser.trim().toLowerCase());
  const passOk = timingSafeEqualString(password, expectedPass);

  if (!userOk || !passOk) {
    res.status(401).json({ error: "Credenciais inválidas." });
    return;
  }

  const normalizedEmail = expectedUser.trim().toLowerCase();

  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, normalizedEmail));

  let dbUser = existing;
  if (!dbUser) {
    [dbUser] = await db
      .insert(usersTable)
      .values({ id: normalizedEmail, email: normalizedEmail })
      .onConflictDoUpdate({
        target: usersTable.id,
        set: { email: normalizedEmail, updatedAt: new Date() },
      })
      .returning();
  }

  const sessionData: SessionData = {
    user: {
      id: dbUser.id,
      email: dbUser.email,
      firstName: dbUser.firstName,
      lastName: dbUser.lastName,
      profileImageUrl: dbUser.profileImageUrl,
    },
  };

  const sid = await createSession(sessionData);
  setSessionCookie(res, sid);
  res.json(
    GetCurrentAuthUserResponse.parse({ user: sessionData.user }),
  );
});

router.post("/auth/dev-login", async (_req: Request, res: Response) => {
  if (process.env.NODE_ENV === "production") {
    res.status(404).json({ error: "Não encontrado." });
    return;
  }

  const expectedUser = process.env.AUTH_USER;
  if (!expectedUser) {
    res.status(500).json({ error: "AUTH_USER não configurado." });
    return;
  }

  const normalizedEmail = expectedUser.trim().toLowerCase();

  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.email, normalizedEmail));

  let dbUser = existing;
  if (!dbUser) {
    [dbUser] = await db
      .insert(usersTable)
      .values({ id: normalizedEmail, email: normalizedEmail })
      .onConflictDoUpdate({
        target: usersTable.id,
        set: { email: normalizedEmail, updatedAt: new Date() },
      })
      .returning();
  }

  const sessionData: SessionData = {
    user: {
      id: dbUser.id,
      email: dbUser.email,
      firstName: dbUser.firstName,
      lastName: dbUser.lastName,
      profileImageUrl: dbUser.profileImageUrl,
    },
  };

  const sid = await createSession(sessionData);
  setSessionCookie(res, sid);
  res.json(GetCurrentAuthUserResponse.parse({ user: sessionData.user }));
});

router.post("/auth/logout", async (req: Request, res: Response) => {
  const sid = getSessionId(req);
  await clearSession(res, sid);
  res.json({ ok: true });
});

export default router;
