import type { APIRequestContext, BrowserContext } from "@playwright/test";

/**
 * Calls POST /api/auth/dev-login (relative to the web origin, since the web
 * app and API are reverse-proxied behind the same hostname in Replit) and
 * forwards the resulting `sid` cookie into the browser context so subsequent
 * navigations are authenticated.
 *
 * The dev-login endpoint creates / reuses a user whose primary key id equals
 * AUTH_USER lowercased.
 */
export async function loginAsDevUser(
  request: APIRequestContext,
  context: BrowserContext,
  webBaseUrl: string,
): Promise<{ userId: string }> {
  const res = await request.post(`${webBaseUrl}/api/auth/dev-login`);
  if (!res.ok()) {
    throw new Error(`dev-login failed: ${res.status()} ${await res.text()}`);
  }
  const state = await request.storageState();
  const sid = state.cookies.find((c) => c.name === "sid");
  if (!sid) throw new Error("dev-login did not return a sid cookie");

  const url = new URL(webBaseUrl);
  const isHttps = url.protocol === "https:";
  await context.addCookies([
    {
      name: "sid",
      value: sid.value,
      domain: url.hostname,
      path: "/",
      httpOnly: true,
      secure: isHttps,
      sameSite: "Lax",
    },
  ]);

  const userId = (process.env.AUTH_USER ?? "user@tagawa.com.br").trim().toLowerCase();
  return { userId };
}
