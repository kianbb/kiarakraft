import './require-opt-in';
import { pendingAssessment, transitionListing } from '@/lib/product-moderation';
import { prisma } from '@/lib/prisma';
import { assessProductForHandcrafted } from '@/lib/moderation';

async function main() {
  console.log('Backfilling handcrafted eligibility...');
  const products = await prisma.product.findMany({
    where: pendingAssessment,
    include: { category: { select: { slug: true } } },
  });

  let updated = 0;
  for (const p of products) {
    const res = await assessProductForHandcrafted({
      title: p.title,
      description: p.description,
      categorySlug: p.category?.slug,
    });
    const { count } = await prisma.product.updateMany({
      where: { id: p.id, revision: p.revision, ...pendingAssessment },
      data: transitionListing(p, {
        type: 'assessment',
        status: res.status,
        confidence: res.confidence ?? null,
        reasons: res.reasons?.join('; ').slice(0, 1000) ?? '',
      }),
    });
    if (!count) continue;
    updated++;
    if (updated % 10 === 0)
      console.log(`Updated ${updated}/${products.length}`);
  }

  console.log(`Done. Updated ${updated} products.`);
}

main().finally(async () => {
  await prisma.$disconnect();
});
