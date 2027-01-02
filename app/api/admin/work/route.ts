import { NextRequest, NextResponse } from 'next/server';
import { withCSRF } from '@/lib/csrf';
import { currentOperator } from '@/lib/operator';
import { isQueue, readMaker, readWork, workQuery } from '@/lib/operator-work';
import { reviewProduct } from '@/app/[locale]/admin/moderation/actions';

function json(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

// Reconcile against a fresh snapshot without replaying a decision.
export async function GET(request: NextRequest) {
  try {
    if (!(await currentOperator())) return json({ error: 'FORBIDDEN' }, 403);
    const params = Object.fromEntries(request.nextUrl.searchParams);
    const { queue, id, locale } = params;
    if (!id || !isQueue(queue)) return json({ error: 'INVALID' }, 400);
    const work =
      queue === 'sellers'
        ? await readMaker(id)
        : await readWork(
            workQuery(queue, params),
            locale === 'en' ? 'en' : 'fa',
            id
          );
    return json({ id, work });
  } catch {
    return json({ error: 'UNAVAILABLE' }, 503);
  }
}

// A fetch with a deadline can lose its response after the action commits.
export const POST = withCSRF(async (request: NextRequest) => {
  try {
    const result = await reviewProduct(
      request.nextUrl.searchParams.get('locale') ?? '',
      request
    );
    return json(
      { result },
      result === 'denied'
        ? 403
        : result === 'invalid'
          ? 400
          : result === 'changed'
            ? 409
            : 200
    );
  } catch {
    return json({ error: 'UNAVAILABLE' }, 503);
  }
});
