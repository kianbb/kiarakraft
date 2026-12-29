import type { ComponentProps, ReactNode } from 'react';
import Image from 'next/image';
import { Card } from '@/components/ui/card';
import { Price } from '@/components/ui/price';
import { cn } from '@/lib/utils';

type ProductImageProps = Omit<
  ComponentProps<typeof Image>,
  'fill' | 'height' | 'width'
>;

export function ProductCardMedia({
  image: { alt, ...image },
  className,
  children,
}: {
  image: ProductImageProps;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn('relative aspect-square overflow-hidden', className)}>
      <Image {...image} alt={alt} fill />
      {children}
    </div>
  );
}

export function ProductCard({
  title,
  maker,
  price,
  image,
}: {
  title: string;
  maker: string;
  price: number;
  image: ProductImageProps;
}) {
  return (
    <article>
      <Card className="overflow-hidden">
        <ProductCardMedia
          className="bg-clay"
          image={{
            ...image,
            className: cn('object-contain', image.className),
          }}
        />
        <div className="p-4">
          <h3 className="text-reading font-semibold">{title}</h3>
          <p className="text-caption text-ink-soft">{maker}</p>
          <p className="mt-2 text-reading font-semibold">
            <Price amount={price} />
          </p>
        </div>
      </Card>
    </article>
  );
}
