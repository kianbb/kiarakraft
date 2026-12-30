'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ProductRating } from '@/components/products/ProductRating';
import { Price } from '@/components/ui/price';
import { VerifiedBadge } from '@/components/ui/verified-badge';
import { WishlistButton } from '@/components/wishlist/WishlistButton';
import { cartLoginHref } from '@/lib/cart-login';
import { cn } from '@/lib/utils';
import type { ProductRatingSummary } from '@/lib/product-ratings';

interface ProductCardProps {
  product: {
    id: string;
    title: string;
    slug: string;
    description: string;
    priceToman: number;
    stock: number;
    rating?: ProductRatingSummary;
    images: { url: string; alt?: string }[];
    seller: {
      handle: string | null;
      displayName: string;
      shopName: string;
      verified?: boolean;
    };
  };
  compact?: boolean;
  className?: string;
  showWishlistButton?: boolean;
  saved?: boolean;
  locale?: string;
  priority?: boolean;
  sizes?: string;
  cartFeedback?: 'alert' | 'toast';
}

const hasPersianScript = (text: string) => /[\u0600-\u06FF]/.test(text);

export const ProductCard = React.memo(function ProductCard({
  product,
  compact = false,
  className,
  showWishlistButton = true,
  saved = false,
  locale: propLocale,
  priority = false,
  sizes = '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw',
  cartFeedback = 'alert',
}: ProductCardProps) {
  const [addingToCart, setAddingToCart] = React.useState(false);
  const [imageError, setImageError] = React.useState(false);
  const currentLocale = useLocale();
  const locale = propLocale || currentLocale;
  const t = useTranslations('common');
  const tProduct = useTranslations('product');
  const { status } = useSession();
  const router = useRouter();
  const { seller } = product;
  const makerName =
    locale === 'en' && seller.handle && hasPersianScript(seller.displayName)
      ? seller.handle
          .split('-')
          .map(word => word.charAt(0).toUpperCase() + word.slice(1))
          .join(' ')
      : seller.shopName || seller.displayName;
  const showDescription =
    !compact &&
    product.description &&
    !(locale === 'en' && hasPersianScript(product.description));

  const productUrl = `/${locale}/product/${product.slug}`;
  const mainImage = imageError
    ? '/kk-logo-original.png'
    : product.images[0]?.url || '/kk-logo-original.png';
  const isOutOfStock = product.stock === 0;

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
          quantity: 1,
        }),
      });

      if (response.ok) {
        if (cartFeedback === 'toast') {
          toast.success(tProduct('addedToCart'));
        } else {
          alert(tProduct('addedToCart') || 'Added to cart!');
        }
        // Dispatch cart update event
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('cart:updated'));
        }
      } else {
        if (cartFeedback === 'toast') {
          toast.error(tProduct('addToCartError'));
          return;
        }
        type ApiError = { error?: string; message?: string };
        let payload: ApiError | null = null;
        try {
          payload = (await response.json()) as ApiError;
        } catch {
          payload = null;
        }
        const serverMsg = payload?.error || payload?.message;
        const msg = serverMsg
          ? `${serverMsg} (${response.status})`
          : `Failed to add to cart (${response.status})`;
        throw new Error(msg);
      }
    } catch (error) {
      if (cartFeedback === 'toast') {
        toast.error(tProduct('addToCartError'));
        return;
      }
      console.error('Error adding to cart');
      const message =
        (error as Error)?.message ||
        'Failed to add item to cart. Please try again.';
      alert(message);
    } finally {
      setAddingToCart(false);
    }
  };

  return (
    <article
      className={cn(
        'group relative flex min-w-0 max-w-sm flex-col rounded-panel border bg-card hover:shadow-lift motion-safe:transition-shadow',
        className
      )}
      aria-labelledby={`product-title-${product.id}`}
    >
      <div className="relative aspect-square overflow-hidden rounded-t-panel bg-muted">
        <Image
          src={mainImage}
          alt={product.images[0]?.alt || product.title}
          fill
          className="object-cover"
          sizes={sizes}
          priority={priority}
          quality={priority ? 85 : 80}
          onError={() => setImageError(true)}
        />

        {showWishlistButton && (
          <div className="absolute end-2 top-2 z-10 rounded-control bg-background focus-within:opacity-100 group-hover:opacity-100 motion-safe:transition-opacity [@media(hover:hover)]:opacity-0">
            <WishlistButton
              productId={product.id}
              initialIsInWishlist={saved}
              variant="minimal"
              className="size-control bg-transparent text-muted-foreground hover:bg-muted"
              labels={{
                add: tProduct('addToWishlist'),
                remove: tProduct('removeFromWishlist'),
              }}
            />
          </div>
        )}

        {isOutOfStock && (
          <div className="absolute inset-0 grid place-items-center bg-black/60 p-2">
            <span className="rounded-full bg-destructive px-3 py-1 text-center text-xs font-medium text-destructive-foreground">
              {t('outOfStock')}
            </span>
          </div>
        )}
        {!isOutOfStock && product.stock <= 3 && (
          <div className="absolute start-2 top-2 max-w-[calc(100%_-_4rem)] rounded-lg bg-warning-surface px-2 py-1 text-xs font-medium text-warning">
            {t('leftInStock', { count: product.stock })}
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1 p-3 sm:p-4">
        <div className="flex items-baseline gap-1.5 text-caption text-muted-foreground">
          {seller.handle ? (
            <Link
              href={`/${locale}/shop/${seller.handle}`}
              className="relative z-10 wrap-anywhere hover:text-primary hover:underline focus-visible:underline"
            >
              {makerName}
            </Link>
          ) : (
            <span className="wrap-anywhere">{makerName}</span>
          )}
          {seller.verified && (
            <span
              role="img"
              aria-label={tProduct('verifiedSeller')}
              className="shrink-0"
            >
              <VerifiedBadge
                verified
                size="sm"
                variant="compact"
                className="text-success"
              />
            </span>
          )}
        </div>
        <h3
          id={`product-title-${product.id}`}
          className="text-reading font-bold wrap-anywhere group-hover:text-primary"
        >
          <Link
            href={productUrl}
            prefetch
            className="after:absolute after:inset-0 after:rounded-panel focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            {product.title}
          </Link>
        </h3>

        {showDescription && (
          <p className="line-clamp-2 text-caption wrap-anywhere text-muted-foreground">
            {product.description}
          </p>
        )}
        {product.rating && <ProductRating rating={product.rating} size="sm" />}

        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2">
          <Price
            amount={product.priceToman}
            className="min-w-0 grow basis-18 text-reading leading-snug font-extrabold wrap-anywhere"
          />
          <Button
            type="button"
            size="icon"
            onClick={handleAddToCart}
            disabled={status === 'loading' || isOutOfStock || addingToCart}
            className="relative z-10"
            aria-label={tProduct('addProductToCart', { title: product.title })}
          >
            <ShoppingCart
              className={cn(
                'size-5',
                addingToCart && 'motion-safe:animate-pulse'
              )}
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>
    </article>
  );
});
