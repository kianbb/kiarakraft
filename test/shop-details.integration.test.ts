import '../scripts/dev/guard-test.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { prisma } from '../lib/prisma';
import * as jsonInput from '../lib/json-input';
import * as imageId from '../lib/product-image-id';
import * as profileRead from '../lib/seller-profile-read';
import * as shopDetails from '../lib/shop-details';
import * as shopPicture from '../lib/shop-picture';
import { loadRoute } from './helpers/load-route';

function writer(id: string) {
  const passthrough = (handler: unknown) => handler;
  const route = loadRoute<{ PUT: (request: Request) => Promise<Response> }>(
    'app/api/seller/profile/route.ts',
    {
      'next/server': { NextResponse: Response },
      '@/lib/auth': { auth: async () => ({ user: { id, role: 'SELLER' } }) },
      '@/lib/jobs/schedule': { scheduleDueJobs() {} },
      '@/lib/prisma': { prisma },
      '@/lib/csrf': { withCSRF: passthrough },
      '@/lib/rateLimit': { withRateLimit: (_config: unknown, h: unknown) => h },
      '@/lib/cache': {
        revalidateSeller() {},
        revalidateProductsForSeller() {},
      },
      '@/lib/json-input': jsonInput,
      '@/lib/product-image-id': imageId,
      '@/lib/shop-details': shopDetails,
      '@/lib/shop-picture': shopPicture,
      '@/lib/seller-profile-read': profileRead,
    },
    { env: { NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME: 'test-cloud' } }
  );
  return (data: Record<string, unknown>) =>
    route.PUT(
      new Request('http://127.0.0.1/api/seller/profile', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expectedUserId: id, ...data }),
      })
    );
}

async function main() {
  const ids: string[] = [];
  const token = randomUUID().slice(0, 12);
  const create = async (handle: string) => {
    const user = await prisma.user.create({
      data: {
        email: handle + '@example.invalid',
        password: 'synthetic',
        role: 'SELLER',
        name: 'Original',
        sellerProfile: {
          create: { handle, shopName: 'Before', displayName: 'x'.repeat(120) },
        },
      },
    });
    ids.push(user.id);
    return user;
  };
  const read = (id: string) =>
    prisma.user.findUniqueOrThrow({
      where: { id },
      include: { sellerProfile: true },
    });
  try {
    const first = await create('first-' + token);
    const second = await create('second-' + token);
    const save = writer(first.id);
    const other = writer(second.id);
    assert.equal(
      (await other({ expectedUserId: first.id, name: 'Wrong', city: 'Wrong' }))
        .status,
      403
    );
    assert.equal((await read(second.id)).name, 'Original');
    assert.equal((await read(second.id)).sellerProfile!.city, null);
    assert.equal((await save({ city: 'Here' })).status, 200);
    assert.equal(
      (await read(first.id)).sellerProfile!.displayName,
      'x'.repeat(120)
    );

    const folder =
      'https://res.cloudinary.com/test-cloud/image/upload/v42/' +
      imageId.productPhotoOwnerPrefix(first.id);
    const fields = {
      handle: 'shop-' + token,
      shopName: 'New studio',
      displayName: 'Maker',
      bio: 'Handmade work',
      city: 'New city',
      province: 'New province',
      website: 'https://example.invalid/shop',
      avatarUrl: folder + 'face.png',
      bannerUrl: folder + 'banner.jpg',
      address: 'Private address',
      phone: '+44 (20) 1234-5678',
    };
    const saved = await save({
      ...fields,
      phone: '+۴۴ (۲۰) ۱۲۳۴-5678',
      name: 'Private name',
      verified: true,
      verificationNotes: 'Injected',
      nationalIdHash: 'Injected',
      role: 'ADMIN',
      email: 'other@example.invalid',
    });
    assert.equal(saved.status, 200);
    const stored = await read(first.id);
    assert.equal(stored.name, 'Private name');
    assert.equal(stored.email, first.email);
    assert.equal(stored.role, 'SELLER');
    const profile = stored.sellerProfile!;
    assert.equal(profile.verified, false);
    assert.equal(profile.verificationNotes, null);
    assert.equal(profile.nationalIdHash, null);
    for (const key of Object.keys(fields) as (keyof typeof fields)[])
      assert.equal(profile[key], fields[key], key);

    // A tab opened before the first save changes only its bio.
    assert.equal((await save({ bio: 'Later text' })).status, 200);
    const later = await read(first.id);
    assert.equal(later.name, stored.name);
    assert.deepEqual(later.sellerProfile, {
      ...profile,
      bio: 'Later text',
      updatedAt: later.sellerProfile!.updatedAt,
    });

    assert.equal(
      (await other({ handle: fields.handle, name: 'Taken' })).status,
      409
    );
    assert.equal((await read(second.id)).name, 'Original');
    const handle = 'race-' + token;
    const results = await Promise.all([
      save({ handle, name: 'Winner' }),
      other({ handle, name: 'Winner' }),
    ]);
    assert.deepEqual(
      results.map(response => response.status).sort(),
      [200, 409]
    );
    for (const [index, id] of ids.entries()) {
      const user = await read(id);
      const won = results[index].status === 200;
      assert.equal(user.sellerProfile!.handle === handle, won);
      assert.equal(user.name === 'Winner', won);
    }
  } finally {
    await prisma.sellerProfile.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
