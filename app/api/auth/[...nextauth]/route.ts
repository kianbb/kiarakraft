import type { NextRequest } from 'next/server';
import { handlers } from '@/lib/auth';
import { readJsonObject } from '@/lib/json-input';

export const { GET } = handlers;

export async function POST(request: NextRequest) {
  // Auth.js logs JSON parser exceptions. Validate a copy before delegation.
  if (request.headers.get('content-type')?.includes('application/json')) {
    const json = await readJsonObject(request.clone());
    if (!json.ok) return json.response;
  }
  return handlers.POST(request);
}
