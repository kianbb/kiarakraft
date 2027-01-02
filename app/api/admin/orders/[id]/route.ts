import { isConcurrentChange } from '@/lib/fulfillment';
import { NextRequest, NextResponse } from 'next/server';
import { currentOperator } from '@/lib/operator';
import { readOrder } from '@/lib/operator-orders';

// Reconcile a write whose response was lost without resubmitting it.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!(await currentOperator()))
      return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
    const order = await readOrder(
      (await params).id,
      request.nextUrl.searchParams.get('locale') === 'en' ? 'en' : 'fa'
    );
    if (!order) return NextResponse.json({ error: 'MISSING' }, { status: 404 });
    return NextResponse.json(order, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    if (isConcurrentChange(error))
      return NextResponse.json({ error: 'CHANGED' }, { status: 409 });
    return NextResponse.json({ error: 'UNAVAILABLE' }, { status: 500 });
  }
}
