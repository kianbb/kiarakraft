import NextAuth, { CredentialsSignin } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';
import {
  checkLoginRateLimit,
  recordLoginAttempt,
  getClientIP,
  validateEmail,
} from '@/lib/auth-security';
import {
  authConfig,
  createVerifiedJwtCallback,
  sessionUserSelect,
} from '@/lib/auth-config';

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  callbacks: {
    ...(authConfig.callbacks || {}),
    jwt: createVerifiedJwtCallback(id =>
      prisma.user.findUnique({ where: { id }, select: sessionUserSelect })
    ),
  },
  providers: [
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, req) {
        if (typeof credentials?.email !== 'string' || !credentials.password) {
          return null;
        }

        const email = credentials.email.trim();
        const password = credentials.password as string;

        // Validate email format
        if (!validateEmail(email)) {
          return null;
        }

        // Get client IP for rate limiting
        const clientIP = req ? getClientIP(req as Request) : 'unknown';

        // Check rate limiting and account lockout
        const rateLimitCheck = await checkLoginRateLimit(email, clientIP);

        if (!rateLimitCheck.allowed) {
          // Expose the same response for every limit, regardless of account existence.
          const error = new CredentialsSignin();
          error.code = 'rate_limited';
          throw error;
        }

        // Legacy accounts can differ only in case. Never try a second
        // account after an exact match, even if its password is wrong.
        const lookup = (email: string) =>
          prisma.user.findUnique({
            where: { email },
            select: { ...sessionUserSelect, password: true },
          });
        const lower = email.toLowerCase();
        const user =
          (await lookup(email)) ??
          (lower !== email ? await lookup(lower) : null);

        if (!user) {
          // Record failed attempt
          await recordLoginAttempt(email, clientIP, false);
          return null;
        }

        // Check password
        const isPasswordValid = await bcrypt.compare(password, user.password);

        if (!isPasswordValid) {
          // Record failed attempt
          await recordLoginAttempt(email, clientIP, false);
          return null;
        }

        // Record successful attempt
        await recordLoginAttempt(email, clientIP, true);

        return {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role,
          image: user.image,
          sellerProfile: user.sellerProfile,
          // Capture the credential version from the same snapshot whose
          // password was verified, so a concurrent password change is denied.
          authVersion: user.passwordChangedAt?.getTime() ?? 0,
        };
      },
    }),
  ],
});
