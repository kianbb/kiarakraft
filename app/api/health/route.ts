import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const healthData = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      environment: process.env.NODE_ENV,
      ...(process.env.KK_LOCAL_PRODUCTION_BUILD === '1' &&
      process.env.KK_ISOLATED === '1'
        ? {
            isolatedLocalDatabase: process.env.KK_DATABASE_KIND,
            isolatedLocalDatabasePort: process.env.DATABASE_URL
              ? new URL(process.env.DATABASE_URL).port
              : undefined,
          }
        : {}),
      version: process.env.npm_package_version || '1.0.0',
      services: {
        database: 'connected',
        api: 'operational',
      },
    };

    return NextResponse.json(healthData, {
      status: 200,
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Content-Type': 'application/json',
      },
    });
  } catch {
    return NextResponse.json(
      {
        status: 'unhealthy',
        timestamp: new Date().toISOString(),
        error: 'Health check failed',
      },
      {
        status: 503,
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Content-Type': 'application/json',
        },
      }
    );
  }
}
