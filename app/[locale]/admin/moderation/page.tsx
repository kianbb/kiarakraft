import Image from 'next/image';
import { notFound, redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { AuditAction, createAuditLog } from '@/lib/audit-log';
import { revalidateProduct } from '@/lib/cache';
import { prisma } from '@/lib/prisma';
import { Button } from '@/components/ui/button';

const reviewQueue = {
  eligibilityStatus: 'REVIEW',
  active: true,
  isTest: false,
  seller: { verified: true },
};

async function approveProduct(formData: FormData) {
  'use server';

  const session = await auth();
  if (session?.user?.role !== 'ADMIN') notFound();

  const id = z.cuid().safeParse(formData.get('productId'));
  if (!id.success) notFound();

  const product = await prisma.product.updateManyAndReturn({
    where: { ...reviewQueue, id: id.data },
    data: {
      eligibilityStatus: 'APPROVED',
      eligibilityReasons: null,
      eligibilityConfidence: null,
    },
    select: { id: true, slug: true },
  });
  const approved = product[0];
  if (!approved) return;

  await createAuditLog({
    action: AuditAction.ADMIN_PRODUCT_APPROVE,
    userId: session.user.id,
    userRole: session.user.role,
    targetId: approved.id,
    targetType: 'product',
    success: true,
  });
  await revalidateProduct(approved.id);
  for (const locale of ['fa', 'en']) {
    revalidatePath(`/${locale}`);
    revalidatePath(`/${locale}/product/${approved.slug}`);
    revalidatePath(`/${locale}/admin/moderation`);
  }
}

export default async function ProductModerationPage() {
  const session = await auth();
  if (session?.user?.role !== 'ADMIN') redirect('/');

  const [t, products] = await Promise.all([
    getTranslations('admin'),
    prisma.product.findMany({
      where: reviewQueue,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 50,
      select: {
        id: true,
        title: true,
        description: true,
        images: {
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
          take: 1,
          select: { url: true, alt: true },
        },
      },
    }),
  ]);

  return (
    <div className="container mx-auto space-y-6 px-4 py-8">
      <h1 className="text-3xl font-bold">{t('productModeration')}</h1>
      {products.length === 0 ? (
        <p>{t('noProductsForModeration')}</p>
      ) : (
        <div className="space-y-4">
          {products.map(product => {
            const image = product.images[0];
            return (
              <article
                key={product.id}
                className="space-y-4 rounded-lg border p-4"
              >
                <h2 className="text-xl font-semibold">{product.title}</h2>
                {image && (
                  <Image
                    src={image.url}
                    alt={image.alt || product.title}
                    width={160}
                    height={160}
                    className="size-40 rounded object-cover"
                  />
                )}
                <p className="whitespace-pre-wrap">{product.description}</p>
                <form action={approveProduct}>
                  <input type="hidden" name="productId" value={product.id} />
                  <Button type="submit">{t('approve')}</Button>
                </form>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
