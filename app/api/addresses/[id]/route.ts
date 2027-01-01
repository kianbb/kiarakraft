import type { DeliveryAddress } from '@/lib/checkout-review';
import { readJsonObject } from '@/lib/json-input';
import { auth } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { z } from 'zod';
import { withCSRF } from '@/lib/csrf';

const updateAddressSchema = z
  .object({
    fullName: z.string().min(1, 'Full name is required'),
    phone: z.string().min(1, 'Phone is required'),
    country: z.string().min(1, 'Country is required'),
    province: z.string().min(1, 'Province is required'),
    city: z.string().min(1, 'City is required'),
    line1: z.string().min(1, 'Address line 1 is required'),
    line2: z.string().nullish(),
    postal: z.string().nullish(),
    isDefault: z.boolean().default(false),
  })
  .or(z.strictObject({ isDefault: z.boolean() }));

// PUT /api/addresses/[id] - Update address
export const PUT = withCSRF(async function (
  request: NextRequest,
  { params: routeParams }: { params: Promise<{ id: string }> }
) {
  const params = await routeParams;
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const json = await readJsonObject(request);
    if (!json.ok) return json.response;
    const body = json.data;
    const validatedData = updateAddressSchema.parse(body);

    const userId = session.user.id;
    return await prisma.$transaction(async tx => {
      // Default changes serialize on the owner before locking any addresses.
      // NO KEY UPDATE is compatible with checkout's user foreign key check.
      if (validatedData.isDefault) {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
      }
      const [current] = await tx.$queryRaw<DeliveryAddress[]>`
        SELECT id, "fullName", phone, country, province, city, line1, line2, postal
        FROM "Address" WHERE id = ${params.id} AND "userId" = ${userId}
        FOR UPDATE
      `;
      if (!current)
        return NextResponse.json(
          { error: 'Address not found' },
          { status: 404 }
        );

      const { isDefault, ...fields } = validatedData;
      const changing = Object.entries(fields).some(
        ([key, value]) => current[key as keyof DeliveryAddress] !== value
      );
      if (
        changing &&
        (await tx.order.count({ where: { addressId: current.id } }))
      ) {
        return NextResponse.json(
          {
            error:
              'This address is used by an order. Add a new address instead.',
          },
          { status: 409 }
        );
      }
      if (isDefault) {
        await tx.address.updateMany({
          where: { userId, isDefault: true, id: { not: current.id } },
          data: { isDefault: false },
        });
      }
      const address = await tx.address.update({
        where: { id: current.id, userId },
        data: changing ? validatedData : { isDefault },
      });
      return NextResponse.json(address);
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    console.error('Error updating address:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
});

// DELETE /api/addresses/[id] - Delete address
export const DELETE = withCSRF(async function (
  request: NextRequest,
  { params: routeParams }: { params: Promise<{ id: string }> }
) {
  const params = await routeParams;
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Verify the address belongs to the user
    const existingAddress = await prisma.address.findFirst({
      where: { id: params.id, userId: session.user.id },
    });

    if (!existingAddress) {
      return NextResponse.json({ error: 'Address not found' }, { status: 404 });
    }

    // Check if this address is being used by any orders
    const ordersUsingAddress = await prisma.order.count({
      where: { addressId: params.id },
    });

    if (ordersUsingAddress > 0) {
      return NextResponse.json(
        { error: 'Cannot delete address that is used by existing orders' },
        { status: 400 }
      );
    }

    await prisma.address.delete({
      where: { id: params.id },
    });

    return NextResponse.json({ message: 'Address deleted successfully' });
  } catch (error) {
    console.error('Error deleting address:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
});
