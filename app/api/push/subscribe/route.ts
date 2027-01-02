import { readJsonObject } from '@/lib/json-input';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withRateLimit, authRateLimit } from '@/lib/rateLimit';
import { z } from 'zod';
import { withCSRF } from '@/lib/csrf';
import { isStagingDeployment } from '@/lib/deployment-policy';

const subscriptionSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string(),
    auth: z.string(),
  }),
});

const subscribe = withRateLimit(
  authRateLimit,
  withCSRF(async function (request: NextRequest) {
    try {
      const session = await auth();
      if (!session?.user?.id) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      // Check if VAPID keys are configured
      if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
        return NextResponse.json(
          { error: 'Push notifications not configured' },
          { status: 503 }
        );
      }

      const json = await readJsonObject(request);
      if (!json.ok) return json.response;
      const body = json.data;
      const { endpoint, keys } = subscriptionSchema.parse(body);

      // Upsert subscription (update if exists, create if new)
      const subscription = await prisma.pushSubscription.upsert({
        where: { endpoint, userId: session.user.id },
        update: {
          p256dh: keys.p256dh,
          auth: keys.auth,
        },
        create: {
          userId: session.user.id,
          endpoint,
          p256dh: keys.p256dh,
          auth: keys.auth,
        },
      });

      return NextResponse.json({ success: true, id: subscription.id });
    } catch (error) {
      // A subscription belonging to another account cannot match the update
      // predicate. The unique endpoint also prevents a second owner on insert.
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'P2002'
      )
        return NextResponse.json(
          { error: 'Subscription unavailable' },
          { status: 409 }
        );
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: error.issues }, { status: 400 });
      }
      console.error('Error creating push subscription:', error);
      return NextResponse.json(
        { error: 'Failed to create subscription' },
        { status: 500 }
      );
    }
  })
);

export async function POST(request: NextRequest) {
  // Deny before rate-limit/session reads or any subscription collection.
  if (isStagingDeployment())
    return NextResponse.json(
      { error: 'Push subscriptions are disabled in staging' },
      { status: 503 }
    );
  return subscribe(request);
}

// Get VAPID public key for client-side subscription
export const GET = async function () {
  if (isStagingDeployment())
    return NextResponse.json(
      { error: 'Push subscriptions are disabled in staging' },
      { status: 503 }
    );
  const publicKey = process.env.VAPID_PUBLIC_KEY;

  if (!publicKey) {
    return NextResponse.json(
      { error: 'Push notifications not configured' },
      { status: 503 }
    );
  }

  return NextResponse.json({ publicKey });
};
