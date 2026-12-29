import assert from 'node:assert/strict';
import { loadRoute } from './helpers/load-route';
import { createGateway, requireAIResult } from '../lib/ai/gateway';
import type { PrismaClient } from '@prisma/client';
import { AIBudgetError, createAIBudgetGuard } from '../lib/ai-budget';

const policy = {
  AI_MONTHLY_USER_BUDGET_USD: '0.010000',
  AI_MONTHLY_GLOBAL_BUDGET_USD: '0.020000',
  AI_TEXT_REQUEST_RESERVATION_USD: '0.001000',
  AI_IMAGE_REQUEST_RESERVATION_USD: '0.002000',
  AI_TRANSLATION_REQUEST_RESERVATION_USD: '0.000100',
};
const request = {
  userId: 'synthetic-actor',
  kind: 'text' as const,
  purpose: 'unit-test',
};

function database(
  options: {
    fail?: boolean;
    insertFail?: boolean;
    insertWrongId?: boolean;
    globalMicros?: string;
    userMicros?: string;
    invalidCount?: string;
    admittedAt?: string | null;
    transactionStartedAt?: string;
    priorMonthGlobalMicros?: string;
  } = {}
) {
  let transactions = 0;
  let inserts = 0;
  const queries: Array<{ sql: string; values: unknown[] }> = [];
  const client = {
    $transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
      transactions++;
      if (options.fail) throw new Error('Synthetic database failure');
      return callback({
        $queryRaw: async (
          query: { sql?: string; values?: unknown[] } | TemplateStringsArray
        ) => {
          const sql =
            'sql' in query
              ? query.sql!
              : Array.from(query as TemplateStringsArray).join('?');
          queries.push({
            sql,
            values: 'sql' in query ? [...(query.values ?? [])] : [],
          });
          if (sql.includes('pg_advisory_xact_lock')) return [{ locked: 1 }];
          if (sql.includes('clock_timestamp'))
            return [
              {
                admittedAt:
                  options.admittedAt === undefined
                    ? '2026-11-01 00:00:00.123'
                    : options.admittedAt,
              },
            ];
          if (sql.includes('INSERT INTO')) {
            inserts++;
            if (options.insertFail)
              throw new Error('Synthetic reservation write failure');
            return [
              {
                id: options.insertWrongId
                  ? 'wrong-synthetic-id'
                  : (query as { values: unknown[] }).values[0],
              },
            ];
          }
          const queryTime =
            queries
              .at(-1)!
              .values.find(
                value =>
                  typeof value === 'string' && /^\d{4}-\d{2}-\d{2} /.test(value)
              ) ?? options.transactionStartedAt;
          const usesPriorMonth =
            options.priorMonthGlobalMicros !== undefined &&
            String(queryTime).slice(0, 7) !== options.admittedAt?.slice(0, 7);
          return [
            {
              globalMicros: usesPriorMonth
                ? options.priorMonthGlobalMicros
                : (options.globalMicros ?? '0'),
              userMicros: options.userMicros ?? '0',
              invalidCount: options.invalidCount ?? '0',
            },
          ];
        },
      });
    },
  } as unknown as Pick<PrismaClient, '$transaction'>;
  return {
    client,
    transactions: () => transactions,
    inserts: () => inserts,
    queries,
  };
}

async function run() {
  // Staging denies paid admission even with valid nonzero budgets and keys.
  for (const staging of [
    { KK_DEPLOYMENT_MODE: 'staging' },
    { VERCEL_ENV: 'preview' },
    { VERCEL_ENV: 'production', KK_DEPLOYMENT_MODE: 'staging' },
  ]) {
    const db = database();
    await assert.rejects(
      createAIBudgetGuard(db.client, {
        ...policy,
        ...staging,
        OPENAI_API_KEY: 'test-accidental-key',
      })(request),
      (error: unknown) =>
        error instanceof AIBudgetError && error.code === 'DISABLED'
    );
    assert.equal(db.transactions(), 0);
  }
  const disabled = database();
  await assert.rejects(
    createAIBudgetGuard(disabled.client, {})(request),
    (error: unknown) =>
      error instanceof AIBudgetError && error.code === 'DISABLED'
  );
  assert.equal(disabled.transactions(), 0);
  for (const value of [
    '-1',
    'NaN',
    'Infinity',
    '0.0000001',
    '1e3',
    '1.2345678',
    '1000000.000001',
  ]) {
    const db = database();
    await assert.rejects(
      createAIBudgetGuard(db.client, {
        ...policy,
        AI_MONTHLY_GLOBAL_BUDGET_USD: value,
      })(request),
      AIBudgetError
    );
    assert.equal(db.transactions(), 0);
  }
  for (const invalid of [
    { userId: undefined },
    { userId: 'service:unknown' },
    { userId: 'service:translation' },
    { estimatedUsd: NaN },
    { estimatedUsd: Infinity },
    { estimatedUsd: -1 },
    { estimatedUsd: 0 },
    { estimatedUsd: 0.002 },
  ]) {
    const db = database();
    await assert.rejects(
      createAIBudgetGuard(db.client, policy)({ ...request, ...invalid }),
      AIBudgetError
    );
    assert.equal(db.transactions(), 0);
  }
  for (const options of [
    { fail: true },
    { insertFail: true },
    { insertWrongId: true },
    { globalMicros: '20000' },
    { userMicros: '10000' },
    { invalidCount: '1' },
    { globalMicros: 'NaN' },
    { admittedAt: null },
    { admittedAt: 'not-a-timestamp' },
  ]) {
    const db = database(options);
    await assert.rejects(
      createAIBudgetGuard(db.client, policy)(request),
      AIBudgetError
    );
  }
  const allowed = database();
  const reservation = await createAIBudgetGuard(
    allowed.client,
    policy
  )(request);
  assert.equal(reservation.reservedUsd, 0.001);
  assert.equal(reservation.actorId, request.userId);
  assert.equal(allowed.inserts(), 1);
  // The transaction began in October, but admission after a waiting lock is in
  // November. Neither the ledger bucket nor the insert may reuse its old time.
  const transactionStartedAt = '2026-10-31 23:59:59.999';
  const admittedAt = '2026-11-01 00:00:00.123';
  assert.ok(transactionStartedAt < admittedAt);
  assert.ok(allowed.queries[0].sql.includes('pg_advisory_xact_lock'));
  assert.ok(allowed.queries[1].sql.includes('clock_timestamp'));
  assert.ok(allowed.queries[1].sql.includes('timestamp(3)'));
  const aggregate = allowed.queries.find(query =>
    query.sql.includes('FROM "AIUsage"')
  )!;
  const insertion = allowed.queries.find(query =>
    query.sql.includes('INSERT INTO')
  )!;
  assert.deepEqual(
    aggregate.values.filter(value => value === admittedAt),
    [admittedAt, admittedAt]
  );
  assert.equal(insertion.values.at(-1), admittedAt);
  assert.ok(
    !aggregate.sql.includes('CURRENT_TIMESTAMP') &&
      !insertion.sql.includes('CURRENT_TIMESTAMP')
  );
  assert.ok(
    !aggregate.values.includes(transactionStartedAt) &&
      !insertion.values.includes(transactionStartedAt)
  );
  const newMonthFull = database({
    globalMicros: '20000',
    priorMonthGlobalMicros: '0',
    transactionStartedAt,
    admittedAt,
  });
  await assert.rejects(
    createAIBudgetGuard(newMonthFull.client, policy)(request),
    (error: unknown) =>
      error instanceof AIBudgetError && error.code === 'LIMIT_EXCEEDED'
  );
  assert.equal(
    newMonthFull.inserts(),
    0,
    'A request waiting across the month boundary must see the new month quota'
  );

  // Exercise the two actual job adapters with the real guard. Even a
  // configured key and an enabled job must never bypass a denied reservation.
  const taskPolicy = {
    ...policy,
    AI_MONTHLY_USER_BUDGET_USD: '0.10',
    AI_MONTHLY_GLOBAL_BUDGET_USD: '0.20',
    AI_TEXT_REQUEST_RESERVATION_USD: '0.05',
  };
  for (const [options, limits, expected] of [
    [{}, {}, 'DISABLED'],
    [{}, policy, 'LIMIT_EXCEEDED'], // Can't afford even the output allowance.
    [{ fail: true }, taskPolicy, 'TRACKING_FAILED'],
    [{ insertFail: true }, taskPolicy, 'TRACKING_FAILED'],
    [{ globalMicros: '200000' }, taskPolicy, 'LIMIT_EXCEEDED'],
    [{ userMicros: '100000' }, taskPolicy, 'LIMIT_EXCEEDED'],
  ] as const) {
    const db = database(options);
    let providerCalls = 0;
    const gateway = createGateway({
      env: {
        // Built at run time so the secret scanner never sees a key-shaped literal.
        OPENAI_API_KEY: ['synthetic-p', 'rovider-key'].join(''),
        AI_MODEL_TRIAGE: 'gpt-6-luna',
      },
      model: () => {
        providerCalls++;
        throw new Error('Unexpected model construction');
      },
      reserve: createAIBudgetGuard(db.client, limits),
      settle: async () => assert.fail('Unexpected settlement'),
      timeoutMs: 1000,
    });
    const dependencies = {
      './ai/gateway': { ...gateway, requireAIResult },
      './security-utils': { validateImageUrl: () => ({ valid: true }) },
      './jobs/policy': { PRODUCT_ENHANCEMENT_ENABLED: true },
    };
    const { enhanceProductBeforeApproval } = loadRoute<
      typeof import('../lib/product-enhancement-openai')
    >('lib/product-enhancement-openai.ts', dependencies);
    const { assessProductWithAI } = loadRoute<
      typeof import('../lib/moderation-ai')
    >('lib/moderation-ai.ts', dependencies);
    const input = {
      userId: request.userId,
      title: 'Synthetic craft',
      description: 'Synthetic description',
    };
    for (const userId of [input.userId, '']) {
      for (const invoke of [
        () => assessProductWithAI({ ...input, userId }),
        () =>
          enhanceProductBeforeApproval({ ...input, userId, id: 'synthetic' }),
      ]) {
        await assert.rejects(
          invoke(),
          (error: unknown) =>
            error instanceof AIBudgetError &&
            error.code === (userId ? expected : 'INVALID_INPUT')
        );
      }
    }
    assert.equal(providerCalls, 0);
    assert.equal(db.transactions(), limits === taskPolicy ? 2 : 0);
  }
  console.log('✓ AI budget validation and caller denials passed');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
