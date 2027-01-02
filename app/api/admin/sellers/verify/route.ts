import { readJsonObject } from '@/lib/json-input';
import { isConcurrentChange } from '@/lib/fulfillment';
import { NextRequest, NextResponse } from 'next/server';
import { currentOperator } from '@/lib/operator';
import { prisma } from '@/lib/prisma';
import { recordEvents } from '@/lib/events';
import { publicProductWhere } from '@/lib/public-product';
import { revalidateSellerPublication } from '@/lib/cache';
import { sendEmail } from '@/lib/email';
import { log } from '@/lib/log';
import SellerVerificationEmail from '@/lib/email-templates/SellerVerificationEmail';
import { withCSRF } from '@/lib/csrf';
import { withRateLimit, adminRateLimit } from '@/lib/rateLimit';

export const POST = withRateLimit(
  adminRateLimit,
  withCSRF(async function (request: NextRequest) {
    try {
      const adminUser = await currentOperator();
      if (!adminUser)
        return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 });
      const json = await readJsonObject(request);
      if (!json.ok) return json.response;
      // Only the explicitly addressed message may be emailed. Old internal
      // verification notes (including onboarding metadata) stay private.
      const {
        sellerId,
        action,
        message = '',
        expectedUpdatedAt,
        expectedUserUpdatedAt,
      } = json.data;
      if (
        typeof sellerId !== 'string' ||
        !sellerId ||
        (action !== 'verify' && action !== 'reject') ||
        typeof message !== 'string' ||
        message.length > 1000 ||
        (action === 'reject' && [...message.trim()].length < 5) ||
        typeof expectedUpdatedAt !== 'string' ||
        !Number.isFinite(Date.parse(expectedUpdatedAt)) ||
        typeof expectedUserUpdatedAt !== 'string' ||
        !Number.isFinite(Date.parse(expectedUserUpdatedAt))
      ) {
        return NextResponse.json({ error: 'INVALID' }, { status: 400 });
      }
      const notes = message.trim() || null;
      const updateData = {
        updatedAt: new Date(
          Math.max(Date.now(), Date.parse(expectedUpdatedAt) + 1)
        ),
        verified: action === 'verify',
        verificationNotes: notes,
        refusedAt: action === 'reject' ? new Date() : null,
        verifiedAt: action === 'verify' ? new Date() : null,
        // Only attribute verification to the admin when action is 'verify'
        verifiedBy: action === 'verify' ? adminUser.email : null,
      };

      const updatedProfile = await prisma.$transaction(
        async tx => {
          // Checkout, payment and assessment lock a product before its shop.
          // Use the same order, and hold all listings until publication is
          // recorded so that no writer misses or repeats the event.
          if (action === 'verify')
            await tx.$queryRaw`SELECT id FROM "Product" WHERE "sellerId" = ${sellerId} ORDER BY id FOR UPDATE`;
          const profile = await tx.sellerProfile.update({
            where: {
              id: sellerId,
              verified: false,
              ...(action === 'reject' && { refusedAt: null }),
              updatedAt: new Date(expectedUpdatedAt),
              user: { updatedAt: new Date(expectedUserUpdatedAt) },
            },
            select: {
              id: true,
              shopName: true,
              verified: true,
              verifiedAt: true,
              user: { select: { name: true, email: true } },
            },
            data: updateData,
          });
          if (action === 'verify') {
            await tx.product.updateMany({
              where: { sellerId, active: false },
              data: { active: true },
            });
            // None was public before this guarded false-to-true change.
            const published = await tx.product.findMany({
              where: { sellerId, ...publicProductWhere },
              select: { id: true },
            });
            await recordEvents(
              tx,
              published.map(product => ({
                type: 'LISTING_PUBLISHED',
                actorRole: 'ADMIN',
                actorId: adminUser.id,
                productId: product.id,
                sellerId,
              }))
            );
          }
          return profile;
        },
        { isolationLevel: 'RepeatableRead' }
      );

      if (updatedProfile.verified) await revalidateSellerPublication(sellerId);
      log.info('seller_verification_updated', {
        outcome: action === 'verify' ? 'approved' : 'rejected',
      });

      let emailSent = false;
      try {
        const emailLocale: 'fa' | 'en' = 'fa';
        const sent = await sendEmail({
          to: updatedProfile.user.email,
          subject:
            action === 'verify'
              ? 'تایید فروشندگی شما در کیارا کرفت'
              : 'نتیجه بررسی فروشندگی در کیارا کرفت',
          react: SellerVerificationEmail({
            sellerName:
              updatedProfile.user.name ||
              updatedProfile.user.email.split('@')[0],
            shopName: updatedProfile.shopName,
            action,
            notes: notes ?? undefined,
            locale: emailLocale,
            dashboardUrl: 'https://www.kiarakraft.com/fa/seller',
          }),
        });
        emailSent = sent.success;
      } catch {
        console.error('Seller verification notification failed');
      }

      return NextResponse.json({
        success: true,
        emailSent,
        seller: {
          id: updatedProfile.id,
          shopName: updatedProfile.shopName,
          verified: updatedProfile.verified,
          verifiedAt: updatedProfile.verifiedAt,
        },
      });
    } catch (error) {
      if (isConcurrentChange(error, { conditionalWrite: true }))
        return NextResponse.json({ error: 'CHANGED' }, { status: 409 });
      console.error('Seller verification update failed');
      return NextResponse.json(
        { error: 'Failed to update seller verification' },
        { status: 500 }
      );
    }
  })
);
