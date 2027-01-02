import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { RotateCcw, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  brightness,
  fitSquare,
  minCrop,
  originalPhoto,
  turnedSize,
  turnPhoto,
  type PhotoAdjustment,
  type Square,
} from '@/lib/photo-adjustment';
import { photoDimensions, type InspectedPhoto } from '@/lib/product-photo';

type PreviewProps = {
  photo: InspectedPhoto;
  adjustment?: PhotoAdjustment;
};

export function PhotoPreview({
  photo,
  adjustment = originalPhoto,
  onCrop,
}: PreviewProps & { onCrop?: (square: Square) => void }) {
  const t = useTranslations('seller');
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; square: Square } | null>(null);
  const [failed, setFailed] = useState(false);
  const { turns, crop } = adjustment;
  const frame = turnedSize(photo, turns);
  // The editor shows the entire frame behind a movable mask. Thumbnails
  // show just the selected pixels. Neither canvas is used for upload.
  const clip = onCrop ? null : crop;
  const width = clip?.size ?? frame.width;
  const height = clip?.size ?? frame.height;
  const size = photoDimensions(width, height, onCrop ? 1000 : 160);
  const editor = !!onCrop;
  const [preview, setPreview] = useState<ImageBitmap | null>(null);
  useEffect(() => {
    if (!editor) return;
    let disposed = false;
    let bitmap: ImageBitmap | undefined;
    async function decode() {
      const dimensions = photoDimensions(photo.width, photo.height, 1000);
      bitmap = await createImageBitmap(photo.reduced, {
        imageOrientation: 'from-image',
        resizeWidth: dimensions.width,
        resizeHeight: dimensions.height,
      });
      if (disposed) bitmap.close();
      else setPreview(bitmap);
    }
    void decode().catch(() => {
      if (!disposed) setFailed(true);
    });
    return () => {
      disposed = true;
      bitmap?.close();
    };
  }, [editor, photo]);

  // Turns and comparisons redraw the same small source. Use the original
  // pixel coordinates even when the preview dimensions were rounded.
  const source = editor ? preview : photo.thumbnail;
  useLayoutEffect(() => {
    const node = canvas.current;
    if (!node || !source) return;
    const ctx = node.getContext('2d');
    if (!ctx) return;
    node.width = size.width;
    node.height = size.height;
    ctx.scale(size.width / width, size.height / height);
    ctx.translate(
      frame.width / 2 - (clip?.left ?? 0),
      frame.height / 2 - (clip?.top ?? 0)
    );
    ctx.rotate((turns * Math.PI) / 2);
    ctx.drawImage(
      source,
      -photo.width / 2,
      -photo.height / 2,
      photo.width,
      photo.height
    );
    return () => {
      node.width = node.height = 0;
    };
  }, [
    source,
    photo.width,
    photo.height,
    size.width,
    size.height,
    width,
    height,
    frame.width,
    frame.height,
    turns,
    clip,
  ]);

  if (failed) return <p role="alert">{t('unreadablePhoto')}</p>;
  return (
    <div
      dir="ltr"
      className="relative mx-auto w-full overflow-hidden bg-white"
      style={{
        aspectRatio: width / height,
        maxWidth: onCrop
          ? `${(width / height) * 42}dvh`
          : `min(5rem, ${(width / height) * 5}rem)`,
      }}
    >
      <canvas
        ref={canvas}
        role="img"
        aria-label={t('photoPreview')}
        className="absolute inset-0 size-full"
        style={{ filter: `brightness(${adjustment.brightness}%)` }}
      />
      {onCrop && crop && (
        <div
          aria-hidden="true"
          className="absolute cursor-move touch-none border-2 border-white outline-1 outline-black"
          style={{
            left: `${(100 * crop.left) / width}%`,
            top: `${(100 * crop.top) / height}%`,
            width: `${(100 * crop.size) / width}%`,
            height: `${(100 * crop.size) / height}%`,
            boxShadow: '0 0 0 100vmax rgb(0 0 0 / 60%), inset 0 0 0 1px black',
          }}
          onPointerDown={event => {
            if (!event.isPrimary) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { x: event.clientX, y: event.clientY, square: crop };
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
          onPointerMove={event => {
            if (
              !drag.current ||
              !event.currentTarget.hasPointerCapture(event.pointerId)
            )
              return;
            const bounds =
              event.currentTarget.parentElement!.getBoundingClientRect();
            const { x, y, square } = drag.current;
            onCrop(
              fitSquare(frame, {
                left:
                  square.left + ((event.clientX - x) * width) / bounds.width,
                top:
                  square.top + ((event.clientY - y) * height) / bounds.height,
                size: square.size,
              })
            );
          }}
        />
      )}
    </div>
  );
}

export function PhotoEditor({
  photo,
  adjustment = originalPhoto,
  name,
  onClose,
  onUse,
  onCloseAutoFocus,
}: PreviewProps & {
  name: string;
  onClose: () => void;
  onUse: (value: PhotoAdjustment) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('seller');
  const [value, setValue] = useState(adjustment);
  const [compare, setCompare] = useState(false);
  const frame = turnedSize(photo, value.turns);
  const maxSize = Math.min(frame.width, frame.height);
  const { crop } = value;
  const setCrop = (crop: Square | null) => setValue({ ...value, crop });
  const button = 'max-w-full min-w-0 gap-2';
  function startSquare() {
    const size = Math.max(minCrop, Math.round(maxSize * 0.8));
    setCrop(
      fitSquare(frame, {
        size,
        left: (frame.width - size) / 2,
        top: (frame.height - size) / 2,
      })
    );
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="max-h-[94dvh] w-[calc(100%-1rem)] max-w-xl grid-cols-1 gap-3 overflow-y-auto rounded-panel p-3 wrap-anywhere sm:rounded-panel"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <div>
          <DialogTitle className="text-intro leading-normal font-bold">
            {t('adjustPhoto')}
          </DialogTitle>
          <DialogDescription className="text-caption text-muted-foreground">
            <bdi>{name}</bdi>
          </DialogDescription>
        </div>
        <PhotoPreview
          photo={photo}
          adjustment={compare ? originalPhoto : value}
          onCrop={setCrop}
        />
        <span className="sr-only" role="status">
          {t('photoRotation', { degrees: compare ? 0 : value.turns * 90 })}
          {!compare &&
            crop &&
            t('cropPosition', {
              left: crop.left,
              top: crop.top,
              size: crop.size,
            })}
        </span>
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={button}
            onClick={() => setCompare(!compare)}
          >
            {compare ? t('showChanges') : t('showOriginal')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={button}
            onClick={() => {
              setCompare(false);
              setValue(originalPhoto);
            }}
          >
            {t('resetPhoto')}
          </Button>
        </div>
        <fieldset disabled={compare} className="min-w-0 space-y-3">
          <div dir="ltr" className="grid grid-cols-2 gap-2">
            {([-1, 1] as const).map(direction => {
              const Icon = direction === -1 ? RotateCcw : RotateCw;
              return (
                <Button
                  key={direction}
                  type="button"
                  variant="outline"
                  size="sm"
                  dir="auto"
                  className="min-w-0 flex-wrap gap-1 px-1"
                  onClick={() => setValue(turnPhoto(photo, value, direction))}
                >
                  <Icon aria-hidden="true" className="size-5 shrink-0" />
                  <span className="min-w-0">
                    {t(direction === -1 ? 'turnLeft' : 'turnRight')}
                  </span>
                </Button>
              );
            })}
          </div>
          <label className="block">
            {t('brightness')}{' '}
            <bdi>{t('photoPercent', { value: value.brightness / 100 })}</bdi>
            <input
              type="range"
              dir="ltr"
              {...brightness}
              value={value.brightness}
              aria-label={t('brightness')}
              aria-valuetext={t('photoPercent', {
                value: value.brightness / 100,
              })}
              className="block min-h-control w-full min-w-0 accent-primary"
              onChange={event =>
                setValue({ ...value, brightness: event.target.valueAsNumber })
              }
            />
          </label>
          <div className="flex flex-wrap gap-x-4">
            {(['wholePhoto', 'squareCrop'] as const).map(label => (
              <label
                key={label}
                className="flex min-h-control min-w-0 items-center gap-2"
              >
                <input
                  type="radio"
                  name="crop"
                  className="size-5 shrink-0 accent-primary"
                  checked={!!crop === (label === 'squareCrop')}
                  disabled={label === 'squareCrop' && maxSize < minCrop}
                  onChange={() =>
                    label === 'squareCrop' ? startSquare() : setCrop(null)
                  }
                />
                <span className="min-w-0">{t(label)}</span>
              </label>
            ))}
          </div>
          {maxSize < minCrop && (
            <p className="text-caption">{t('cropMinimum', { min: minCrop })}</p>
          )}
          {crop && (
            <div>
              <p className="text-caption">{t('cropHelp')}</p>
              {(
                [
                  ['size', 'cropSize', minCrop, maxSize],
                  ['left', 'cropLeft', 0, frame.width - crop.size],
                  ['top', 'cropTop', 0, frame.height - crop.size],
                ] as const
              ).map(([key, label, min, max]) => (
                <label key={key} className="block">
                  {t(label)} <bdi>{t('photoPixels', { value: crop[key] })}</bdi>
                  <input
                    type="range"
                    dir="ltr"
                    min={min}
                    max={max}
                    disabled={min === max}
                    aria-label={t(label)}
                    aria-valuetext={t('photoPixels', { value: crop[key] })}
                    className="block min-h-control w-full min-w-0 accent-primary"
                    value={crop[key]}
                    onChange={event =>
                      setCrop(
                        fitSquare(frame, {
                          ...crop,
                          [key]: event.target.valueAsNumber,
                        })
                      )
                    }
                  />
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
          <Button
            type="button"
            className={button}
            variant="outline"
            onClick={onClose}
          >
            {t('cancel')}
          </Button>
          <Button
            type="button"
            className={button}
            disabled={compare}
            onClick={() => onUse(value)}
          >
            {t('usePhoto')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
