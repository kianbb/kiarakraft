import { createHash, randomUUID } from 'node:crypto';
import { EventActorRole, EventType, type Prisma } from '@prisma/client';
import { z } from 'zod';

const internalId = z.string().regex(/^[a-z\d_-]{1,128}$/i);
const eventLocale = z.enum(['fa', 'en']);
const propertyKey = z
  .string()
  .regex(/^[a-z][a-z\d_-]{0,39}$/i)
  .refine(
    key =>
      !/email|phone|address|name|^ip$|userid|useragent|sessionid|postal|nationalid|password|token/i.test(
        key.replace(/[-_]/g, '')
      ),
    'Personal property keys are forbidden'
  );

// Product event metadata is limited to counters and flags.
const properties = z
  .record(propertyKey, z.union([z.number(), z.boolean(), z.null()]))
  .refine(
    value => Buffer.byteLength(JSON.stringify(value)) <= 512,
    'Properties exceed 512 bytes'
  );

export const eventSchema = z.strictObject({
  type: z.enum(EventType),
  occurredAt: z.date().optional(),
  actorRole: z.enum(EventActorRole),
  actorId: internalId.nullish(),
  productId: internalId.nullish(),
  orderId: internalId.nullish(),
  sellerId: internalId.nullish(),
  properties: properties.default({}),
  locale: eventLocale.nullish(),
});

export async function recordEvent(
  tx: Pick<Prisma.TransactionClient, 'event'>,
  event: z.input<typeof eventSchema>
) {
  await tx.event.create({
    data: eventSchema.parse(event),
    select: { id: true },
  });
}

export async function recordEvents(
  tx: Pick<Prisma.TransactionClient, 'event'>,
  events: z.input<typeof eventSchema>[]
) {
  if (events.length === 0) return;
  const data = eventSchema.array().parse(events);
  await tx.event.createMany({ data });
}

export const productViewSchema = z.strictObject({
  productId: internalId,
  sessionId: z.uuidv4(),
  locale: eventLocale,
});

export function isProductViewBot(userAgent: string | null) {
  return (
    !userAgent ||
    /bot|crawl|spider|slurp|headless|preview|facebookexternalhit/i.test(
      userAgent
    )
  );
}

const viewWindowPrefix = 'events:view:';
// One hour of ingress (120/minute) plus headroom for window boundaries.
export const maxProductViewWindows = 8192;

export function productViewWindowKey(productId: string, sessionId: string) {
  const digest = createHash('sha256')
    .update(JSON.stringify([productId, sessionId.toLowerCase()]))
    .digest('hex');
  return viewWindowPrefix + digest;
}

export async function recordProductView(
  tx: Pick<Prisma.TransactionClient, '$queryRaw' | '$executeRaw'>,
  view: z.output<typeof productViewSchema>
) {
  const identifier = productViewWindowKey(view.productId, view.sessionId);
  // Serialize just the view reservations. At READ COMMITTED the next statement
  // sees the preceding writer's commit, even across application instances.
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(73104825)`;
  await tx.$executeRaw`
    DELETE FROM "RateLimit"
    WHERE "identifier" LIKE ${viewWindowPrefix + '%'}
      AND "resetTime" <= statement_timestamp() AT TIME ZONE 'UTC'
  `;

  // Never evict a live window. A duplicate or full budget yields no input
  // for the daily upsert. Both the day and expiry use the same UTC clock.
  const inserted = await tx.$executeRaw`
    WITH clock AS (SELECT statement_timestamp() AT TIME ZONE 'UTC' AS utc),
    reserved AS (
      INSERT INTO "RateLimit" ("id", "identifier", "count", "resetTime", "createdAt", "updatedAt")
      SELECT ${randomUUID()}, ${identifier}, 1, utc + INTERVAL '1 hour', utc, utc FROM clock
      WHERE (SELECT count(*) FROM "RateLimit" WHERE "identifier" LIKE ${viewWindowPrefix + '%'}) < ${maxProductViewWindows}
      ON CONFLICT ("identifier") DO NOTHING
      RETURNING "updatedAt"
    )
    INSERT INTO "ProductViewDaily" ("productId", "day", "count")
    SELECT ${view.productId}, "updatedAt"::date, 1 FROM reserved
    ON CONFLICT ("productId", "day") DO UPDATE
      SET "count" = "ProductViewDaily"."count" + 1
  `;
  return inserted === 1;
}

export async function deleteExpiredProductViews(
  tx: Pick<Prisma.TransactionClient, '$executeRaw' | 'rateLimit'>,
  now = new Date()
) {
  const count = await tx.$executeRaw`
    DELETE FROM "ProductViewDaily"
    WHERE "day" < ${now.toISOString().slice(0, 10)}::date - INTERVAL '2 years'
  `;
  await tx.rateLimit.deleteMany({
    where: {
      identifier: { startsWith: viewWindowPrefix },
      resetTime: { lte: now },
    },
  });
  return count;
}

const utcBoundary = z
  .union([z.iso.date(), z.iso.datetime()])
  .transform(value => new Date(value))
  .refine(value => value.getUTCFullYear() > 0);

export const metricsRangeSchema = z
  .object({ from: utcBoundary, to: utcBoundary })
  .refine(range => range.from < range.to);

export async function getEventMetrics(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  { from, to }: z.output<typeof metricsRangeSchema>
) {
  const [row] = await db.$queryRaw<
    {
      counts: Partial<Record<EventType, number>>;
      views: number;
      medianListingPublishMs: number | null;
    }[]
  >`
    WITH range_events AS (
      SELECT "type", "productId", "occurredAt" FROM "Event"
      WHERE "occurredAt" >= ${from} AND "occurredAt" < ${to}
    ),
    first_publishes_in_range AS (
      SELECT "productId", min("occurredAt") AS published
      FROM range_events
      WHERE "type" = 'LISTING_PUBLISHED' AND "productId" IS NOT NULL
      GROUP BY "productId"
    ),
    durations AS (
      SELECT extract(epoch FROM (p.published - c.created))::double precision * 1000 AS milliseconds
      FROM first_publishes_in_range AS p
      CROSS JOIN LATERAL (
        SELECT min("occurredAt") AS created
        FROM "Event"
        WHERE "productId" = p."productId" AND "type" = 'LISTING_CREATED'
          AND "occurredAt" <= p.published
      ) AS c
      WHERE NOT EXISTS (
        SELECT 1 FROM "Event"
        WHERE "productId" = p."productId" AND "type" = 'LISTING_PUBLISHED'
          AND "occurredAt" < ${from}
      )
    )
    SELECT
      COALESCE((SELECT jsonb_object_agg("type", total) FROM (
        SELECT "type", count(*) AS total FROM range_events GROUP BY "type"
      ) AS grouped), '{}'::jsonb) AS counts,
      -- Attribute the entire UTC day to its midnight for sub-day ranges.
      (SELECT COALESCE(sum("count"), 0)::double precision FROM "ProductViewDaily"
       WHERE "day" >= ${from}::timestamp AND "day" < ${to}::timestamp) AS views,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY milliseconds)
       FROM durations) AS "medianListingPublishMs"
  `;
  return {
    counts: {
      ...Object.fromEntries(
        Object.values(EventType).map(type => [type, row.counts[type] ?? 0])
      ),
      PRODUCT_VIEWED: row.views,
    },
    medianListingPublishMs: row.medianListingPublishMs,
  };
}
