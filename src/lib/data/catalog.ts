import "server-only";
import { asc, eq } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { getDb } from "@/db/client";
import { services, stylistServices, stylists, workingHours } from "@/db/schema";

export type CatalogService = {
  id: number;
  slug: string;
  name: string;
  category: string;
  description: string;
  durationMin: number;
  priceCents: number;
};

export type CatalogStylist = {
  id: number;
  slug: string;
  name: string;
  title: string;
  bio: string;
  serviceIds: number[];
  /** Weekdays (0 = Sunday) this stylist works. */
  weekdays: number[];
};

export type Catalog = { services: CatalogService[]; stylists: CatalogStylist[] };

/**
 * Services and stylists change rarely, so they are cached. An admin edit
 * should call updateTag("catalog").
 */
export async function getCatalog(): Promise<Catalog> {
  "use cache";
  cacheLife("hours");
  cacheTag("catalog");

  const db = await getDb();
  const [serviceRows, stylistRows, links, hours] = await Promise.all([
    db
      .select({
        id: services.id,
        slug: services.slug,
        name: services.name,
        category: services.category,
        description: services.description,
        durationMin: services.durationMin,
        priceCents: services.priceCents,
      })
      .from(services)
      .where(eq(services.active, true))
      .orderBy(asc(services.sort)),
    db
      .select({
        id: stylists.id,
        slug: stylists.slug,
        name: stylists.name,
        title: stylists.title,
        bio: stylists.bio,
      })
      .from(stylists)
      .where(eq(stylists.active, true))
      .orderBy(asc(stylists.sort)),
    db.select().from(stylistServices),
    db.select({ stylistId: workingHours.stylistId, weekday: workingHours.weekday }).from(workingHours),
  ]);

  return {
    services: serviceRows,
    stylists: stylistRows.map((s) => ({
      ...s,
      serviceIds: links.filter((l) => l.stylistId === s.id).map((l) => l.serviceId),
      weekdays: hours.filter((h) => h.stylistId === s.id).map((h) => h.weekday).sort(),
    })),
  };
}
