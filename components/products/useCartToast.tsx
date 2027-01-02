import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';

export function useCartToast() {
  const locale = useLocale();
  const t = useTranslations('product');
  return () =>
    toast.success(t('addedToCart'), {
      id: 'cart-added',
      action: (
        <Link
          href={`/${locale}/cart`}
          onClick={() => toast.dismiss('cart-added')}
          className="ms-auto inline-flex min-h-control items-center font-semibold underline underline-offset-4"
        >
          {t('viewCart')}
        </Link>
      ),
    });
}
