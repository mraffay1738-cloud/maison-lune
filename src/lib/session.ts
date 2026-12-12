import "server-only";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { sealData, unsealData } from "iron-session";

/*
 * Encrypted, signed cookie session for staff. The cookie holds only the
 * admin id and an expiry; it can't be read or forged without SESSION_SECRET.
 */

export const SESSION_COOKIE = "ml_admin";
const TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

type SessionData = { adminId: number };

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (value && value.length >= 32) return value;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET must be set to at least 32 characters in production.");
  }
  return "dev-only-secret-change-me-dev-only-secret";
}

export async function readSession(): Promise<SessionData | null> {
  const raw = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  await io(); // unsealing checks the expiry against the clock: request-time only
  try {
    const data = await unsealData<Partial<SessionData>>(raw, { password: secret(), ttl: TTL_SECONDS });
    return typeof data.adminId === "number" ? { adminId: data.adminId } : null;
  } catch {
    return null; // tampered or expired
  }
}

export async function startSession(adminId: number): Promise<void> {
  const sealed = await sealData({ adminId } satisfies SessionData, { password: secret(), ttl: TTL_SECONDS });
  (await cookies()).set(SESSION_COOKIE, sealed, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: TTL_SECONDS,
  });
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
