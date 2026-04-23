const buckets = new Map<string, { count: number; resetAt: number }>();

export function checkAndIncrementRate(userId: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const b = buckets.get(userId);
  if (!b || b.resetAt < now) {
    buckets.set(userId, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (b.count >= limit) return false;
  b.count++;
  return true;
}
