'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { Heart, Loader2 } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { useRouter, usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { confirmSession } from '@/components/SameUser';
import { productLoginHref, loginHref } from '@/lib/cart-login';
import { cn } from '@/lib/utils';
import { toggleWishlistAction } from '@/lib/actions/wishlist';
import { Button } from '@/components/ui/button';
// Tooltip removed for simplicity - can be added later with shadcn/ui tooltip

interface WishlistButtonProps {
  productId: string;
  productSlug?: string;
  initialIsInWishlist: boolean;
  variant?: 'default' | 'minimal' | 'large';
  // showTooltip removed - tooltip functionality disabled
  className?: string;
  labels?: { add: string; remove: string };
}

export function WishlistButton({
  productId,
  productSlug,
  initialIsInWishlist,
  variant = 'default',
  className,
  labels = { add: 'Add to wishlist', remove: 'Remove from wishlist' },
}: WishlistButtonProps) {
  const { data: session, status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();
  const auth = useTranslations('auth');
  const [isPending, startTransition] = useTransition();
  const [optimisticIsInWishlist, setOptimisticIsInWishlist] =
    useState(initialIsInWishlist);

  const [checking, setChecking] = useState(false);
  const pendingCheck = useRef<AbortController | null>(null);
  useEffect(() => () => pendingCheck.current?.abort(), [pathname, productId]);

  const handleToggle = async () => {
    if (status === 'loading' || isPending || checking) return;
    if (!session?.user?.id) {
      const controller = new AbortController();
      pendingCheck.current = controller;
      setChecking(true);
      const from = window.location.href;
      const id = await confirmSession(controller.signal);
      if (pendingCheck.current !== controller) return;
      pendingCheck.current = null;
      setChecking(false);
      if (controller.signal.aborted || window.location.href !== from) return;
      if (id === undefined) {
        toast.error(auth('connectionFailed'));
        return;
      }
      if (id === null) {
        router.push(
          productSlug
            ? productLoginHref(locale, productSlug)
            : loginHref(locale, pathname)
        );
        return;
      }
    }
    startTransition(async () => {
      const newState = !optimisticIsInWishlist;
      setOptimisticIsInWishlist(newState);
      try {
        const result = await toggleWishlistAction(productId);

        if (result.success) {
          // Server state matches optimistic state, all good
          setOptimisticIsInWishlist(result.isInWishlist ?? newState);
        } else {
          // Revert optimistic update on error
          setOptimisticIsInWishlist(!newState);
          console.error('Wishlist toggle failed');
        }
      } catch {
        // Revert optimistic update on error
        setOptimisticIsInWishlist(!newState);
        console.error('Wishlist toggle error');
      }
    });
  };

  const isLoading = checking || isPending || status === 'loading';
  const isInWishlist = optimisticIsInWishlist;

  // Different sizes based on variant
  const getSizeClasses = () => {
    switch (variant) {
      case 'minimal':
        return 'h-8 w-8';
      case 'large':
        return 'h-12 w-12';
      default:
        return 'h-10 w-10';
    }
  };

  const getIconSize = () => {
    switch (variant) {
      case 'minimal':
        return 16;
      case 'large':
        return 24;
      default:
        return 20;
    }
  };

  const buttonContent = (
    <Button
      variant="ghost"
      size="icon"
      onClick={handleToggle}
      disabled={isLoading}
      className={cn(
        getSizeClasses(),
        'relative transition-all duration-200 hover:scale-105',
        isInWishlist
          ? 'text-red-500 hover:text-red-600'
          : 'text-gray-400 hover:text-gray-600',
        className
      )}
      aria-label={isInWishlist ? labels.remove : labels.add}
    >
      {isLoading ? (
        <Loader2 size={getIconSize()} className="animate-spin" />
      ) : (
        <Heart
          size={getIconSize()}
          className={cn(
            'transition-all duration-200',
            isInWishlist && 'fill-current'
          )}
        />
      )}
    </Button>
  );

  // Tooltip functionality removed for simplicity
  return buttonContent;
}

/**
 * Wrapper component that checks wishlist status server-side
 */
interface WishlistButtonWrapperProps extends Omit<
  WishlistButtonProps,
  'initialIsInWishlist'
> {
  productId: string;
}

export async function WishlistButtonWrapper({
  productId,
  ...props
}: WishlistButtonWrapperProps) {
  // This would be used in server components where we can check the initial state
  // For now, we'll default to false and let the client handle the state
  return (
    <WishlistButton
      productId={productId}
      initialIsInWishlist={false}
      {...props}
    />
  );
}
