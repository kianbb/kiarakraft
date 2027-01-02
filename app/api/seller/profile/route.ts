import { readJsonObject } from '@/lib/json-input';
import { scheduleDueJobs } from '@/lib/jobs/schedule';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withRateLimit, sellerRateLimit } from '@/lib/rateLimit';
import { revalidateSeller, revalidateProductsForSeller } from '@/lib/cache';
import { withCSRF } from '@/lib/csrf';
import { sellerSelfProfileSelect } from '@/lib/seller-profile-read';
import { shopChanges } from '@/lib/shop-details';
import { productPhotoOwnerPrefix } from '@/lib/product-image-id';
import { ownsShopPicture } from '@/lib/shop-picture';

const profileUserSelect = {
  id: true,
  email: true,
  name: true,
  createdAt: true,
  sellerProfile: { select: sellerSelfProfileSelect },
} as const;

const privateResponse = { headers: { 'Cache-Control': 'private, no-store' } };

export const GET = withRateLimit(sellerRateLimit, async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id || session.user.role !== 'SELLER')
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    scheduleDueJobs();
    const user = await prisma.user.findUnique({
      where: { id: session.user.id, role: 'SELLER' },
      select: profileUserSelect,
    });
    if (!user)
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    return NextResponse.json(user, privateResponse);
  } catch {
    console.error('Error fetching seller profile');
    return NextResponse.json(
      { error: 'Failed to fetch profile' },
      { status: 500 }
    );
  }
});

export const PUT = withRateLimit(
  sellerRateLimit,
  withCSRF(async function PUT(request: NextRequest) {
    try {
      const session = await auth();
      if (!session?.user?.id)
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      if (session.user.role !== 'SELLER')
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

      const json = await readJsonObject(request);
      if (!json.ok) return json.response;
      const id = session.user.id;
      if (json.data.expectedUserId !== id)
        return NextResponse.json({ error: 'Account changed' }, { status: 403 });

      const changes = shopChanges.safeParse(json.data);
      if (!changes.success)
        return NextResponse.json(
          { fields: changes.error.issues.map(issue => issue.path[0]) },
          { status: 400 }
        );
      const { name, ...profile } = changes.data;
      const where = { id, role: 'SELLER' };
      const updated = await prisma.$transaction(async tx => {
        // Serialize the comparison with decisions and document writes. A no-op
        // save must not return a refused shop to the queue.
        await tx.$queryRaw`SELECT id FROM "SellerProfile" WHERE "userId" = ${id} FOR UPDATE`;
        const user = await tx.user.findUnique({
          where,
          select: profileUserSelect,
        });
        if (!user?.sellerProfile)
          return { error: 'Shop not found', status: 404 } as const;

        for (const field of ['avatarUrl', 'bannerUrl'] as const) {
          const value = profile[field];
          if (value === user.sellerProfile[field]) delete profile[field];
          else if (
            value != null &&
            !ownsShopPicture(
              value,
              productPhotoOwnerPrefix(id),
              process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME
            )
          )
            return { fields: [field], status: 400 } as const;
        }

        const shop = user.sellerProfile;
        const changed = Object.entries(profile).some(
          ([key, value]) => shop[key as keyof typeof profile] !== value
        );
        const editingShop =
          changed || (name !== undefined && name !== user.name);
        if (!editingShop) return user;

        // One atomic write, with the unique handle constraint deciding concurrent claims.
        return tx.user.update({
          where,
          data: {
            name,
            sellerProfile: {
              update: {
                ...profile,
                refusedAt: null,
                updatedAt: new Date(
                  Math.max(Date.now(), shop.updatedAt.getTime() + 1)
                ),
              },
            },
          },
          select: profileUserSelect,
        });
      });
      if ('status' in updated) {
        const { status, ...error } = updated;
        return NextResponse.json(error, { status });
      }
      if (!updated.sellerProfile)
        return NextResponse.json({ error: 'Shop not found' }, { status: 404 });
      scheduleDueJobs();
      try {
        await revalidateSeller(updated.sellerProfile.id);
        await revalidateProductsForSeller(updated.sellerProfile.id);
      } catch {
        console.warn('Cache revalidation (seller) failed');
      }
      return NextResponse.json(updated, privateResponse);
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'P2002'
      )
        return NextResponse.json({ error: 'HANDLE_TAKEN' }, { status: 409 });
      console.error('Error updating seller profile');
      return NextResponse.json(
        { error: 'Failed to update profile' },
        { status: 500 }
      );
    }
  })
);
