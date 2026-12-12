import "server-only";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/db/client";
import { admins } from "@/db/schema";
import { readSession } from "@/lib/session";

export type Admin = { id: number; name: string; email: string };

/**
 * The signed-in admin, or null. Runs at most once per request (React cache).
 * The account is re-read from the database, so deleting an admin locks them
 * out immediately, even with a valid cookie.
 */
export const getCurrentAdmin = cache(async (): Promise<Admin | null> => {
  const session = await readSession();
  if (!session) return null;
  const db = await getDb();
  const [admin] = await db
    .select({ id: admins.id, name: admins.name, email: admins.email })
    .from(admins)
    .where(eq(admins.id, session.adminId));
  return admin ?? null;
});

/** Use at the top of every admin page, data function and Server Action. */
export async function requireAdmin(): Promise<Admin> {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/admin/login");
  return admin;
}
