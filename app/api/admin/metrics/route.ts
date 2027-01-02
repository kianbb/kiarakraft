import { currentOperator } from '@/lib/operator';
import { getEventMetrics, metricsRangeSchema } from '@/lib/events';
import { prisma } from '@/lib/prisma';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request) {
  if (!(await currentOperator())) {
    return Response.json({ error: 'Forbidden' }, { status: 403, headers });
  }

  const query = new URL(request.url).searchParams;
  const range = metricsRangeSchema.safeParse({
    from: query.get('from'),
    to: query.get('to'),
  });
  if (!range.success) {
    return Response.json(
      { error: 'Invalid date range' },
      { status: 400, headers }
    );
  }

  return Response.json(await getEventMetrics(prisma, range.data), { headers });
}
