import { registrationError } from '@/lib/invites';
import { INVALID_JSON, readJsonObject } from '@/lib/json-input';
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { withRateLimit, authRateLimit } from '@/lib/rateLimit';
import { validatePasswordComplexity, validateEmail } from '@/lib/auth-security';
import { shopHandle } from '@/lib/shop-handle';
import { verifyHumanUser } from '@/lib/captcha';

const registerSchema = z
  .object({
    email: z.string().trim().email().toLowerCase(),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long')
      .max(72),
    name: z.string().trim().min(1).max(100),
    role: z.enum(['BUYER', 'SELLER']).default('BUYER'),
    // Seller-specific fields
    shopName: z.string().trim().max(100).default(''),
    displayName: z.string().trim().max(100).default(''),
    bio: z.string().trim().max(500).default(''),
    region: z.string().trim().max(100).default(''),
    // Bot protection fields
    turnstileToken: z.string().optional(),
    honeypot: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.role !== 'SELLER') return;
    for (const field of ['shopName', 'displayName'] as const) {
      if (!data[field])
        ctx.addIssue({ code: 'custom', path: [field], message: 'Required' });
    }
  });

function emailTaken() {
  return NextResponse.json(
    { code: 'EMAIL_TAKEN', error: 'User already exists' },
    { status: 400 }
  );
}

// Prisma 7's pg adapter reports the unique index under the driver error.
function uniqueField(error: unknown) {
  const failure = error as {
    code?: string;
    meta?: {
      target?: string[];
      driverAdapterError?: {
        cause?: { constraint?: { index?: string; fields?: string[] } };
      };
    };
  };
  if (failure?.code !== 'P2002') return;
  const constraint = failure.meta?.driverAdapterError?.cause?.constraint;
  if (constraint?.index === 'SellerProfile_handle_key') return 'handle';
  if (constraint?.index === 'User_email_key') return 'email';
  const fields = constraint?.fields ?? failure.meta?.target;
  if (fields?.length === 1) return fields[0];
}

export const POST = withRateLimit(
  authRateLimit,
  async function (request: NextRequest) {
    try {
      const json = await readJsonObject(request);
      if (!json.ok)
        return NextResponse.json(
          { code: 'INVALID_INPUT', error: INVALID_JSON },
          { status: 400 }
        );
      const body = json.data;
      const denied = registrationError(body.inviteCode);
      if (denied) return NextResponse.json({ code: denied }, { status: 403 });
      const {
        email,
        password,
        name,
        role,
        shopName,
        displayName,
        bio,
        region,
        turnstileToken,
        honeypot,
      } = registerSchema.parse(body);

      // Verify human user (CAPTCHA/honeypot)
      const clientIP =
        request.headers.get('x-forwarded-for') ||
        request.headers.get('x-real-ip') ||
        undefined;

      const humanCheck = await verifyHumanUser({
        turnstileToken,
        honeypot,
        headers: request.headers,
        ip: clientIP,
      });

      if (!humanCheck.isHuman) {
        return NextResponse.json(
          {
            code: 'HUMAN_CHECK',
            error: humanCheck.error || 'Bot detection failed',
          },
          { status: 403 }
        );
      }

      // Validate email format
      if (!validateEmail(email)) {
        return NextResponse.json(
          { code: 'INVALID_EMAIL', error: 'Invalid email format' },
          { status: 400 }
        );
      }

      // Validate password complexity
      const passwordValidation = validatePasswordComplexity(password);
      if (!passwordValidation.valid) {
        return NextResponse.json(
          {
            code: 'INVALID_PASSWORD',
            error: 'Password does not meet security requirements',
            details: passwordValidation.errors,
          },
          { status: 400 }
        );
      }

      // Literal equality also handles addresses containing % or _.
      const [existingUser] = await prisma.$queryRaw<{ id: string }[]>`
        SELECT id FROM "User" WHERE lower(email COLLATE "C") = ${email} LIMIT 1
      `;
      if (existingUser) return emailTaken();

      const hash = await bcrypt.hash(password, 10);
      // Each nested write is atomic. Retry the entire write only for a taken handle.
      for (let attempt = 0; ; attempt++) {
        try {
          const user = await prisma.user.create({
            data: {
              email,
              password: hash,
              name,
              role,
              sellerProfile:
                role === 'SELLER'
                  ? {
                      create: {
                        shopName,
                        displayName,
                        bio: bio || null,
                        region: region || null,
                        handle: shopHandle(shopName, attempt > 0),
                      },
                    }
                  : undefined,
            },
            select: {
              id: true,
              email: true,
              name: true,
              role: true,
              sellerProfile: {
                select: {
                  id: true,
                  handle: true,
                  shopName: true,
                  displayName: true,
                  region: true,
                  bio: true,
                },
              },
            },
          });
          return NextResponse.json({
            message: 'User created successfully',
            user,
          });
        } catch (error) {
          const field = uniqueField(error);
          if (field === 'email') return emailTaken();
          if (field !== 'handle' || role !== 'SELLER' || attempt >= 3)
            throw error;
        }
      }
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json(
          {
            code: 'INVALID_INPUT',
            error: 'Invalid input',
            details: error.issues.map(({ path, code }) => ({ path, code })),
          },
          { status: 400 }
        );
      }
      console.error('Registration failed');
      return NextResponse.json(
        { code: 'REGISTRATION_FAILED', error: 'Internal server error' },
        { status: 500 }
      );
    }
  }
);
