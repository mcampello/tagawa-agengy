export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; constraint?: string; cause?: unknown; message?: string };
  if (e.code === "23505" && (!constraint || e.constraint === constraint)) return true;
  if (e.cause) {
    const c = e.cause as { code?: string; constraint?: string };
    if (c?.code === "23505" && (!constraint || c.constraint === constraint)) return true;
  }
  if (typeof e.message === "string") {
    if (/duplicate key/i.test(e.message)) return true;
    if (constraint && e.message.includes(constraint)) return true;
  }
  return false;
}
