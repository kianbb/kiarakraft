import '../scripts/dev/guard-test.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import * as security from '../lib/auth-security';
import * as captcha from '../lib/captcha';
import * as jsonInput from '../lib/json-input';
import { prisma } from '../lib/prisma';
import * as rateWindow from '../lib/rate-limit-window';
import * as handles from '../lib/shop-handle';
import { loadRoute } from './helpers/load-route';

async function run() {
  const id = randomUUID();
  const ip = 'registration-' + id;
  const email = (n: number) => `maker-${n}-${id}@example.invalid`;
  const emails = Array.from({ length: 8 }, (_, n) => email(n));
  const legacy = email(0).toUpperCase();
  emails.push(legacy);
  const rateLimit = loadRoute<typeof import('../lib/rateLimit')>(
    'lib/rateLimit.ts',
    {
      './prisma': { prisma },
      './rate-limit-window': rateWindow,
      '@/lib/auth': { auth: async () => null },
    },
    { globals: { setInterval: () => 0 } }
  );

  // Ensure both duplicate-email requests pass the initial lookup before either writes.
  const bothRead = Promise.withResolvers<void>();
  let reads = 0;
  const db = {
    user: prisma.user,
    async $queryRaw(sql: TemplateStringsArray, address: string) {
      const result = await prisma.$queryRaw(sql, address);
      if (address === email(6)) {
        if (++reads === 2) bothRead.resolve();
        await bothRead.promise;
      }
      return result;
    },
  };
  const { POST } = loadRoute<typeof import('../app/api/auth/register/route')>(
    'app/api/auth/register/route.ts',
    {
      'next/server': { NextResponse },
      bcryptjs: bcrypt,
      zod: { z },
      '@/lib/json-input': jsonInput,
      '@/lib/db': { prisma: db },
      '@/lib/auth-security': security,
      '@/lib/captcha': captcha,
      '@/lib/shop-handle': handles,
      '@/lib/rateLimit': rateLimit,
    }
  );
  const register = (
    n: number,
    shopName?: string,
    displayName = '  مریم  ',
    address = email(n)
  ) =>
    POST(
      new NextRequest('http://127.0.0.1/api/auth/register', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': ip + '-' + n,
          'accept-language': 'fa',
          'accept-encoding': 'gzip',
        },
        body: JSON.stringify({
          email: address,
          password: 'Synthetic42!Clay',
          name: '  نام خصوصی  ',
          role: 'SELLER',
          shopName,
          displayName,
          region: ' همدان ',
          bio: '  سفال می‌سازم. ',
        }),
      })
    );
  const where = { email: { in: emails } };
  try {
    const latin = 'Clay ' + id.slice(0, 8);
    const concurrent = 'Pottery ' + id.slice(0, 8);
    const names = [
      'کارگاه آبی',
      'خانهٔ سفال',
      latin,
      latin,
      concurrent,
      concurrent,
      'Duplicate ' + id,
    ];
    assert.equal(
      (await register(0, ' ' + names[0] + ' ', undefined, '  ' + legacy + '  '))
        .status,
      200
    );
    for (let i = 1; i < 4; i++)
      assert.equal((await register(i, ' ' + names[i] + ' ')).status, 200);
    const shops = await Promise.all([
      register(4, concurrent),
      register(5, concurrent),
    ]);
    for (const result of shops) assert.equal(result.status, 200);
    const race = await Promise.all([
      register(6, names[6]),
      register(6, names[6]),
    ]);
    assert.deepEqual(race.map(r => r.status).sort(), [200, 400]);
    assert.deepEqual(await race.find(r => r.status === 400)!.json(), {
      code: 'EMAIL_TAKEN',
      error: 'User already exists',
    });
    for (const response of [
      await register(7),
      await register(7, 'Clay', '  '),
    ]) {
      assert.equal(response.status, 400);
      assert.equal((await response.json()).code, 'INVALID_INPUT');
    }
    const users = await prisma.user.findMany({
      where,
      orderBy: { email: 'asc' },
      select: {
        email: true,
        name: true,
        role: true,
        sellerProfile: {
          select: {
            handle: true,
            shopName: true,
            displayName: true,
            bio: true,
            region: true,
          },
        },
      },
    });
    assert.equal(users.length, 7);
    const addresses = new Set<string>();
    for (const [i, account] of users.entries()) {
      assert.equal(account.email, email(i));
      assert.equal(account.name, 'نام خصوصی');
      assert.equal(account.role, 'SELLER');
      assert.ok(account.sellerProfile);
      const { handle, ...profile } = account.sellerProfile;
      assert.deepEqual(profile, {
        shopName: names[i],
        displayName: 'مریم',
        region: 'همدان',
        bio: 'سفال می‌سازم.',
      });
      assert.match(handle, /^[a-z0-9-]{3,30}$/);
      if (i < 2) assert.match(handle, /^shop-[a-z0-9]{8}$/);
      addresses.add(handle);
    }
    assert.equal(addresses.size, 7);
    assert.ok(addresses.has(handles.shopHandle(latin)));
    assert.ok(addresses.has(handles.shopHandle(concurrent)));

    await prisma.user.update({
      where: { email: email(0) },
      data: { email: legacy },
    });
    const duplicate = await register(0, 'New shop');
    assert.equal(duplicate.status, 400);
    assert.equal((await duplicate.json()).code, 'EMAIL_TAKEN');
  } finally {
    await prisma.sellerProfile.deleteMany({ where: { user: where } });
    await prisma.user.deleteMany({ where });
    await prisma.rateLimit.deleteMany({
      where: {
        identifier: {
          in: emails.map((_, n) => `ip:${ip}-${n}:/api/auth/register`),
        },
      },
    });
    await prisma.$disconnect();
  }
}
run().catch(error => {
  console.error(
    error instanceof assert.AssertionError
      ? error.message
      : 'Registration integration failed'
  );
  process.exitCode = 1;
});
