import { getTranslations } from 'next-intl/server';
import { ArrowLeft } from 'lucide-react';
import { SameUser } from '@/components/SameUser';
import { purchasePage } from '@/components/checkout/PurchaseSummary';
import { isSellerIdentityCollectionEnabled } from '@/lib/deployment-policy';
import { shopValues } from '@/lib/shop-details';
import { textLink } from '../list';
import { readSellerPage, type SellerPageProps } from '../read-page';
import { LoadError } from '../seller-actions';
import { ShopForm } from './shop-form';

export default async function ShopDetails({ params }: SellerPageProps) {
  const { home, userId, data } = await readSellerPage(
    params,
    '/profile',
    (tx, id) =>
      tx.sellerProfile.findUniqueOrThrow({
        where: { id },
        select: {
          user: { select: { name: true, email: true } },
          shopName: true,
          displayName: true,
          handle: true,
          avatarUrl: true,
          bannerUrl: true,
          bio: true,
          city: true,
          province: true,
          website: true,
          phone: true,
          address: true,
        },
      })
  );
  const t = await getTranslations('seller');
  return (
    <SameUser userId={userId}>
      <div className={purchasePage}>
        <div className="mx-auto max-w-3xl space-y-6">
          <header className="space-y-3">
            <a className={textLink} href={home}>
              <ArrowLeft
                aria-hidden="true"
                className="size-5 shrink-0 rtl:rotate-180"
              />
              {t('backToDashboard')}
            </a>
            <h1 className="text-section font-extrabold">{t('shopDetails')}</h1>
          </header>
          {data && !data.verified && (
            <p className="rounded-panel bg-muted p-4">
              {t(
                isSellerIdentityCollectionEnabled()
                  ? 'verificationPendingMessage'
                  : data.refused
                    ? 'refusedVerificationDescription'
                    : 'manualVerificationDescription'
              )}
            </p>
          )}
          {data ? (
            <ShopForm
              key={userId}
              verified={data.verified}
              userId={userId}
              email={data.result.user.email}
              initial={shopValues({
                name: data.result.user.name,
                sellerProfile: data.result,
              })}
            />
          ) : (
            <LoadError />
          )}
        </div>
      </div>
    </SameUser>
  );
}
