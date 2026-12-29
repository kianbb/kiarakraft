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
const viewRetentionMs = 180 * 24 * 60 * 60 * 1_000;

export function productViewWindowKey(productId: string, sessionId: string) {
  const digest = createHash('sha256')
    .update(JSON.stringify([productId, sessionId.toLowerCase()]))
    .digest('hex');
  return viewWindowPrefix + digest;
}

export async function recordProductView(
  tx: Pick<Prisma.TransactionClient, '$queryRaw' | 'event'>,
  view: z.output<typeof productViewSchema> & { sellerId: string }
) {
  const identifier = productViewWindowKey(view.productId, view.sessionId);
  // Competing requests recheck the expiry under the unique identifier lock.
  const [reserved] = await tx.$queryRaw<{ occurredAt: Date }[]>`
    WITH clock AS (SELECT statement_timestamp() AT TIME ZONE 'UTC' AS utc)
    INSERT INTO "RateLimit" ("id", "identifier", "count", "resetTime", "createdAt", "updatedAt")
    SELECT ${randomUUID()}, ${identifier}, 1, utc + INTERVAL '1 hour', utc, utc FROM clock
    ON CONFLICT ("identifier") DO UPDATE
      SET "resetTime" = EXCLUDED."resetTime", "updatedAt" = EXCLUDED."updatedAt"
      WHERE "RateLimit"."resetTime" <= EXCLUDED."updatedAt"
    RETURNING "updatedAt" AS "occurredAt"
  `;
  if (!reserved) return false;

  await recordEvent(tx, {
    type: 'PRODUCT_VIEWED',
    occurredAt: reserved.occurredAt,
    actorRole: 'BUYER',
    productId: view.productId,
    sellerId: view.sellerId,
    locale: view.locale,
  });
  return true;
}

export async function deleteExpiredProductViews(
  tx: Pick<Prisma.TransactionClient, 'event' | 'rateLimit'>,
  now = new Date()
) {
  const { count } = await tx.event.deleteMany({
    where: {
      type: 'PRODUCT_VIEWED',
      occurredAt: { lt: new Date(now.getTime() - viewRetentionMs) },
    },
  });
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
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY milliseconds)
       FROM durations) AS "medianListingPublishMs"
  `;
  return {
    counts: Object.fromEntries(
      Object.values(EventType).map(type => [type, row.counts[type] ?? 0])
    ) as Record<EventType, number>,
    medianListingPublishMs: row.medianListingPublishMs,
  };
}
