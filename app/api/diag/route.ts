import { NextResponse } from 'next/server';
import { currentOperator } from '@/lib/operator';

export async function GET() {
  // Only allow in development or for admin users
  if (process.env.NODE_ENV === 'production') {
    if (!(await currentOperator())) {
      return NextResponse.json(
        { error: 'Diagnostic endpoint access denied' },
        { status: 403 }
      );
    }
  }

  // Basic diagnostic info only - no sensitive data
  return NextResponse.json(
    {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV || 'development',
      version: '1.0.0',
    },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
