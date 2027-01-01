'use client';

import { useId, useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

const fallback = '/kk-logo-original.png';
const mainSizes =
  '(min-width: 77.5rem) 37rem, (min-width: 64rem) calc((100vw - 5.25rem) * 0.5122), calc(100vw - 2.5rem)';

interface ProductGalleryProps {
  title: string;
  photos: { id: string; url: string; alt: string | null }[];
}

export function ProductGallery({ title, photos }: ProductGalleryProps) {
  const t = useTranslations('product');
  const imageId = useId();
  const [selected, setSelected] = useState(0);
  const [failedSources, setFailedSources] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const activePhoto = photos[selected] ?? photos[0];
  const sourceFor = (url?: string) => {
    const source = url?.trim();
    return source && !failedSources.has(source) ? source : fallback;
  };
  const markFailed = (source: string) => {
    if (source === fallback) return;
    setFailedSources(current =>
      current.has(source) ? current : new Set(current).add(source)
    );
  };
  const mainSource = sourceFor(activePhoto?.url);
  const eager = activePhoto === photos[0];

  return (
    <div className="min-w-0">
      <div
        id={imageId}
        className="relative aspect-square overflow-hidden rounded-panel bg-muted"
      >
        <Image
          key={mainSource}
          src={mainSource}
          alt={
            mainSource === fallback
              ? t('photoUnavailable')
              : activePhoto?.alt?.trim() || title
          }
          fill
          className={cn('object-contain', mainSource === fallback && 'p-[30%]')}
          sizes={mainSource === fallback ? '40vw' : mainSizes}
          loading={eager ? 'eager' : 'lazy'}
          fetchPriority={eager ? 'high' : undefined}
          onError={() => markFailed(mainSource)}
        />
      </div>

      {photos.length > 1 && (
        <div
          role="group"
          aria-label={t('photos')}
          className="-mx-1.5 mt-2 flex gap-2 overflow-x-auto px-1.5 py-1.5"
        >
          {photos.map((photo, index) => {
            const source = sourceFor(photo.url);
            return (
              <button
                key={photo.id}
                type="button"
                aria-label={t('photoNumber', { number: index + 1 })}
                aria-controls={imageId}
                aria-pressed={index === selected}
                onClick={() => setSelected(index)}
                className="relative size-16 shrink-0 cursor-pointer overflow-hidden rounded-control border-2 border-input bg-muted aria-pressed:border-primary"
              >
                <Image
                  src={source}
                  alt=""
                  fill
                  className={cn('object-contain', source === fallback && 'p-2')}
                  sizes="calc(4rem - 4px)"
                  loading="lazy"
                  onError={() => markFailed(source)}
                />
                {index === selected && (
                  <span className="absolute end-0 bottom-0 rounded-ss-md bg-primary p-0.5 text-primary-foreground">
                    <Check className="size-4" aria-hidden="true" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
