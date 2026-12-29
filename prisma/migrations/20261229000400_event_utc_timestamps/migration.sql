-- Store UTC wall-clock timestamps, as expected by the PostgreSQL adapter.
ALTER TABLE "Event" ALTER COLUMN "occurredAt" DROP DEFAULT;
ALTER TABLE "Event" ALTER COLUMN "occurredAt" TYPE TIMESTAMP(3)
    USING "occurredAt" AT TIME ZONE 'UTC';
ALTER TABLE "Event" ALTER COLUMN "occurredAt" SET DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC');
