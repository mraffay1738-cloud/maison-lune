import "server-only";

/*
 * Small in-memory fixed-window limiter. Good enough for one server; on
 * serverless or several instances, swap for a shared store (e.g. Redis/Upstash).
 */
const windows = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs: number): { ok: boolean; retryInSec: number } {
  const now = Date.now();
  const entry = windows.get(key);
  if (!entry || entry.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + windowMs });
    if (windows.size > 10_000) {
      for (const [k, v] of windows) if (v.resetAt <= now) windows.delete(k);
    }
    return { ok: true, retryInSec: 0 };
  }
  entry.count++;
  return { ok: entry.count <= limit, retryInSec: Math.ceil((entry.resetAt - now) / 1000) };
}
