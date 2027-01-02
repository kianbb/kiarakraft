'use client';

import { useId, useState, type ReactNode } from 'react';
import { useSession } from 'next-auth/react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { cartLoginHref } from '@/lib/cart-login';
import { QuantitySelector } from './QuantitySelector';
import { ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { useCartToast } from './useCartToast';

interface AddToCartButtonProps {
  product: {
    id: string;
    slug: string;
    stock: number;
  };
  children?: ReactNode;
}

export function AddToCartButton({ product, children }: AddToCartButtonProps) {
  const { status } = useSession();
  const locale = useLocale();
  const t = useTranslations('product');
  const router = useRouter();
  const showAdded = useCartToast();
  const quantityId = useId();
  const [quantity, setQuantity] = useState(1);
  const [addingToCart, setAddingToCart] = useState(false);

  const handleAddToCart = async () => {
    if (status === 'loading') return;
    if (status === 'unauthenticated') {
      router.push(cartLoginHref(locale, product.slug));
      return;
    }

    setAddingToCart(true);
    try {
      const response = await fetch('/api/cart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: product.id,
          quantity,
        }),
      });

      if (!response.ok) {
        toast.error(t('addToCartError'));
        return;
      }

      showAdded();
      window.dispatchEvent(new Event('cart:updated'));
    } catch {
      toast.error(t('addToCartError'));
    } finally {
      setAddingToCart(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <label
          htmlFor={quantityId}
          className="mb-1 block text-caption font-semibold"
        >
          {t('quantity')}
        </label>
        <QuantitySelector
          inputId={quantityId}
          value={quantity}
          onChange={setQuantity}
          max={Math.min(product.stock, 10)}
        />
      </div>

      <div className="flex flex-wrap items-stretch gap-2.5">
        <Button
          type="button"
          onClick={handleAddToCart}
          disabled={status === 'loading' || addingToCart || product.stock === 0}
          className="min-w-0 grow basis-44 gap-2 px-3 text-center wrap-anywhere"
        >
          <ShoppingCart className="size-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            {addingToCart ? t('adding') : t('addToCart')}
          </span>
        </Button>
        {children}
      </div>
    </div>
  );
}
