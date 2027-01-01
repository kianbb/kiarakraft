/**
 * Atomic Rate Limiting with Database
 * Admits requests with a conditional upsert on a unique bucket
 */

import { consumeRateLimit } from './rate-limit-window';
import { prisma } from './prisma';

interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  skipSuccessfulRequests?: boolean;
  keyGenerator?: (request: Request) => string;
  failClosed?: boolean;
}

/**
 * Create a database-backed rate limiter
 */
export function createAtomicRateLimiter(config: RateLimitConfig) {
  return async function rateLimit(request: Request): Promise<{
    allowed: boolean;
    remainingRequests: number;
    resetTime: number;
  }> {
    // Generate unique identifier for this request
    const keyGenerator =
      config.keyGenerator ||
      (req => {
        const ip =
          req.headers.get('x-forwarded-for') ||
          req.headers.get('x-real-ip') ||
          req.headers.get('cf-connecting-ip') ||
          'unknown';
        const endpoint = new URL(req.url).pathname;
        return `${ip}:${endpoint}`;
      });

    const identifier = keyGenerator(request);
    try {
      return await consumeRateLimit(
        prisma,
        identifier,
        config.windowMs,
        config.maxRequests
      );
    } catch {
      console.error('Atomic rate limiting failed');
      return {
        allowed: !config.failClosed,
        remainingRequests: config.failClosed ? 0 : config.maxRequests - 1,
        resetTime: Date.now() + config.windowMs,
      };
    }
  };
}

/**
 * Cleanup expired rate limit entries (should be run periodically)
 */
export async function cleanupExpiredRateLimits(): Promise<number> {
  try {
    const result = await prisma.rateLimit.deleteMany({
      where: {
        resetTime: {
          lt: new Date(),
        },
      },
    });

    return result.count;
  } catch (error) {
    console.error('Failed to cleanup expired rate limits:', error);
    return 0;
  }
}

// Pre-configured atomic rate limiters
export const atomicAuthRateLimit = createAtomicRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 10,
});

export const atomicPaymentRateLimit = createAtomicRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 5,
});

export const atomicOrderRateLimit = createAtomicRateLimiter({
  windowMs: 5 * 60 * 1000, // 5 minutes
  maxRequests: 3,
});

export const atomicUploadRateLimit = createAtomicRateLimiter({
  windowMs: 60 * 1000, // 1 minute
  maxRequests: 10,
});

/**
 * Middleware helper for atomic rate limiting
 */
export function withAtomicRateLimit<T extends unknown[]>(
  rateLimiter: ReturnType<typeof createAtomicRateLimiter>,
  handler: (request: Request, ...rest: T) => Promise<Response>
) {
  return async (request: Request, ...rest: T): Promise<Response> => {
    const { allowed, remainingRequests, resetTime } =
      await rateLimiter(request);

    if (!allowed) {
      const retryAfter = Math.max(
        1,
        Math.ceil((resetTime - Date.now()) / 1000)
      );

      console.warn('Atomic rate limit blocked a request');

      return new Response(
        JSON.stringify({
          error: 'Rate limit exceeded. Please try again later.',
          retryAfter: retryAfter,
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': retryAfter.toString(),
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': Math.ceil(resetTime / 1000).toString(),
          },
        }
      );
    }

    const response = await handler(request, ...rest);

    // Add rate limit headers to successful responses
    response.headers.set('X-RateLimit-Remaining', remainingRequests.toString());
    response.headers.set(
      'X-RateLimit-Reset',
      Math.ceil(resetTime / 1000).toString()
    );

    return response;
  };
}

// Schedule periodic cleanup (if running in a long-lived process)
if (
  typeof setInterval !== 'undefined' &&
  process.env.NODE_ENV === 'production'
) {
  // Cleanup every 5 minutes
  setInterval(() => cleanupExpiredRateLimits(), 5 * 60 * 1000);
}
