'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { cartLoginHref } from '@/lib/cart-login';
import { QuantitySelector } from './QuantitySelector';
import { ShoppingCart } from 'lucide-react';

interface AddToCartButtonProps {
  product: {
    id: string;
    slug: string;
    stock: number;
  };
}

export function AddToCartButton({ product }: AddToCartButtonProps) {
  const { status } = useSession();
  const locale = useLocale();
  const t = useTranslations('product');
  const router = useRouter();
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

      if (response.ok) {
        // Show success message or toast here
        alert(t('addedToCart'));
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('cart:updated'));
        }
      } else {
        type ApiError = { error?: string; message?: string };
        let payload: ApiError | null = null;
        try {
          payload = (await response.json()) as ApiError;
        } catch {
          payload = null;
        }
        const msg =
          payload?.error ||
          payload?.message ||
          `Failed to add to cart (${response.status})`;
        throw new Error(msg);
      }
    } catch (error) {
      console.error('Error adding to cart');
      alert((error as Error)?.message || 'Failed to add item to cart');
    } finally {
      setAddingToCart(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <div>
          <label className="text-sm font-medium mb-2 block">
            {t('quantity')}
          </label>
          <QuantitySelector
            value={quantity}
            onChange={setQuantity}
            max={Math.min(product.stock, 10)}
          />
        </div>
        <div className="text-sm text-muted-foreground">
          {product.stock} {t('available')}
        </div>
      </div>

      <Button
        onClick={handleAddToCart}
        disabled={status === 'loading' || addingToCart || product.stock === 0}
        className="w-full"
        size="lg"
      >
        <ShoppingCart className="h-4 w-4 mr-2" />
        {addingToCart ? t('adding') : t('addToCart')}
      </Button>
    </div>
  );
}
