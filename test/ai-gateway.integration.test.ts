import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import '../scripts/dev/guard-test.mjs';
import { MockLanguageModelV4 } from 'ai/test';
import { prisma } from '../lib/prisma';
import {
  createAIBudgetGuard,
  settleAICall,
  type AIReservation,
  type AISettlement,
} from '../lib/ai-budget';
import { createGateway } from '../lib/ai/gateway';
import { openAIModel } from '../lib/ai/openai';
import { env, response } from './helpers/ai-model';

async function run() {
  const userId = 'gateway-' + randomUUID();
  const reserve = createAIBudgetGuard(prisma, {
    AI_MONTHLY_USER_BUDGET_USD: '0.050400',
    AI_MONTHLY_GLOBAL_BUDGET_USD: '1000000',
    AI_TEXT_REQUEST_RESERVATION_USD: '0.050000',
  });
  await prisma.user.create({
    data: {
      id: userId,
      email: userId + '@example.invalid',
      password: 'synthetic-unusable-password',
    },
  });
  try {
    const reservations: AIReservation[] = [];
    let settlement: AISettlement | undefined;
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        const row = await prisma.aIUsage.findUniqueOrThrow({
          where: { id: reservations[0].id },
        });
        assert.equal(row.cost, 0.05);
        assert.equal(row.service, 'reservation:text:triageListing');
        assert.equal(row.actorId, userId);
        return response({
          status: 'APPROVED',
          confidence: 80,
          reasons: ['Pottery'],
          reasons_fa: ['سفال'],
        });
      },
    });
    const gateway = createGateway({
      env: { ...env, AI_MODEL_TRIAGE: env.AI_MODEL_TRANSLATE },
      model: () => ({ model, dispatched: true }),
      timeoutMs: 5000,
      reserve: async request => {
        const reservation = await reserve(request);
        reservations.push(reservation);
        return reservation;
      },
      settle: async (reservation, usage) => {
        settlement = usage;
        await settleAICall(reservation, usage);
      },
    });
    const input = { userId, title: 'سفال', description: 'کاسه سفالی دست‌ساز' };
    const result = await gateway.triageListing(input);
    assert.equal(result.ok, true);
    const row = await prisma.aIUsage.findUniqueOrThrow({
      where: { reservationId: reservations[0].id },
      include: { reservation: true },
    });
    assert.equal(row.provider, 'openai');
    assert.equal(row.model, env.AI_MODEL_TRANSLATE);
    assert.equal(row.task, 'triageListing');
    assert.equal(row.promptVersion, 'triage-listing.v1');
    assert.equal(row.inputTokens, 100);
    assert.equal(row.outputTokens, 20);
    assert.equal(row.cost, 0.0004);
    assert.equal(row.success, true);
    assert.ok(row.latencyMs !== null && row.latencyMs >= 0);
    assert.equal(row.actorId, userId);
    assert.equal(row.userId, userId);
    assert.deepEqual(row.timestamp, row.reservation?.timestamp);
    assert.ok(settlement);
    await assert.rejects(settleAICall(reservations[0], settlement), {
      code: 'TRACKING_FAILED',
    });
    // Exactly one reservation fits. An over-cap preflight must leave room
    // for the next attempt, even when both use the same actor and month.
    const oversized = createGateway({
      env,
      reserve,
      settle: settleAICall,
      timeoutMs: 5000,
      model: (config, amount) =>
        openAIModel(config, amount, async () =>
          Response.json({
            object: 'response.input_tokens',
            input_tokens: 1_000_000,
          })
        ),
    });
    assert.deepEqual(await oversized.triageListing(input), {
      ok: false,
      code: 'LIMIT_EXCEEDED',
    });
    const released = await prisma.aIUsage.findFirstOrThrow({
      where: { actorId: userId, service: 'release:text:triageListing' },
    });
    assert.equal(released.cost, 0);
    assert.equal(released.success, false);
    // Unknown billing after dispatch must still consume the entire hold.
    const next = await reserve({ userId, kind: 'text', purpose: 'next' });
    assert.equal(next.userMonthlyReservedUsd, 0.0504);
    assert.equal(
      Math.round(
        (next.globalMonthlyReservedUsd -
          reservations[0].globalMonthlyReservedUsd) *
          1_000_000
      ),
      400
    );
    await settleAICall(next, {
      ...settlement,
      success: false,
      inputTokens: null,
      outputTokens: null,
      costUsd: null,
    });
    const unmeasured = await prisma.aIUsage.findUniqueOrThrow({
      where: { reservationId: next.id },
    });
    assert.equal(unmeasured.success, false);
    assert.equal(unmeasured.cost, next.reservedUsd);
    assert.equal(unmeasured.inputTokens, null);
    assert.deepEqual(await gateway.triageListing(input), {
      ok: false,
      code: 'LIMIT_EXCEEDED',
    });
    assert.equal(model.doGenerateCalls.length, 1);
    assert.equal(await prisma.aIUsage.count({ where: { actorId: userId } }), 6);
  } finally {
    await prisma.aIUsage.deleteMany({ where: { actorId: userId } });
    await prisma.user.delete({ where: { id: userId } });
  }
  console.log(
    '✓ AI gateway reserved before generation, settled measured usage once, and enforced remaining quota'
  );
}
run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
