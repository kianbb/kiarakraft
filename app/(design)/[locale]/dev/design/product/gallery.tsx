'use client';

import { useState } from 'react';
import Image from 'next/image';
import { cn } from '@/lib/utils';
import { sampleBowl } from '../../_fixture';

export function Gallery({
  label,
  full,
  detail,
  alt,
}: {
  label: string;
  full: string;
  detail: string;
  alt: string;
}) {
  const [showDetail, setShowDetail] = useState(false);

  return (
    <section aria-label={label} className="min-w-0">
      <div className="relative aspect-[6/5] overflow-hidden rounded-panel bg-clay">
        <Image
          src={sampleBowl.src}
          alt={showDetail ? detail : alt}
          fill
          loading="eager"
          unoptimized
          sizes="(min-width: 64rem) 52vw, 100vw"
          className={cn(
            'object-contain transition-transform duration-(--duration-settle)',
            showDetail && 'scale-150'
          )}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-3">
        {[full, detail].map((view, index) => {
          const isDetail = index === 1;
          return (
            <button
              key={view}
              type="button"
              aria-pressed={showDetail === isDetail}
              onClick={() => setShowDetail(isDetail)}
              className="inline-flex min-h-control items-center gap-2 rounded-control border border-control-edge bg-porcelain px-2 py-1 text-caption text-ink transition-colors duration-(--duration-quick) hover:bg-clay aria-pressed:border-turquoise-hover aria-pressed:font-bold"
            >
              <span className="relative size-8 overflow-hidden rounded-control bg-clay">
                <Image
                  src={sampleBowl.src}
                  alt=""
                  fill
                  unoptimized
                  sizes="32px"
                  className={cn(isDetail && 'scale-150')}
                />
              </span>
              {view}
            </button>
          );
        })}
      </div>
    </section>
  );
}
