import { useRef, useState } from 'react';
import Image from 'next/image';
import { ImageOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { preparePhoto } from '@/lib/product-photo';
import { shopPicture } from '@/lib/shop-picture';

export type PictureField = 'avatarUrl' | 'bannerUrl';

export function Picture({
  field,
  userId,
  value,
  disabled,
  error,
  onChange,
  onPending,
}: {
  field: PictureField;
  userId: string;
  value: string;
  disabled: boolean;
  error?: string;
  onChange: (value: string) => void;
  onPending: (pending: boolean) => void;
}) {
  const t = useTranslations('seller');
  const cart = useTranslations('cart');
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ file: File; message: string }>();
  const avatar = field === 'avatarUrl';
  const label = t(avatar ? 'profileImage' : 'bannerImage');
  const preview = shopPicture(value);
  const problem = failed?.message || error;

  async function upload(file: File) {
    setBusy(true);
    setFailed(undefined);
    onPending(true);
    let message = t('unreadablePhoto');
    try {
      const body = new FormData();
      body.append('file', await preparePhoto(file));
      body.append('expectedUserId', userId);
      message = t('uploadFailed');
      const response = await fetch('/api/upload/image', {
        method: 'POST',
        body,
      });
      if (!response.ok) {
        if ([401, 403].includes(response.status)) message = t('notAllowed');
        if (response.status === 429) message = t('tryLater');
        throw new Error();
      }
      const result = await response.json();
      if (
        !result.success ||
        typeof result.url !== 'string' ||
        !shopPicture(result.url)
      )
        throw new Error();
      onChange(result.url);
      onPending(false);
    } catch {
      setFailed({ file, message });
      requestAnimationFrame(() => document.getElementById(field)?.focus());
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="min-w-0 space-y-3" disabled={disabled || busy}>
      <legend className="mb-2 font-semibold">{label}</legend>
      <div
        className={`relative grid place-items-center overflow-hidden bg-muted text-muted-foreground ${avatar ? 'aspect-square w-24 max-w-full rounded-full' : 'aspect-[3/1] rounded-control'}`}
      >
        {preview ? (
          <Image
            src={preview}
            alt={label}
            fill
            unoptimized
            className="object-cover"
          />
        ) : (
          <ImageOff aria-hidden="true" className="size-6" />
        )}
      </div>
      <input
        hidden
        type="file"
        aria-label={label}
        ref={input}
        accept="image/jpeg,image/png,image/webp"
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void upload(file);
        }}
      />
      <div className="flex flex-wrap gap-2 [&>button]:max-w-full">
        <Button
          type="button"
          id={field}
          variant="outline"
          aria-describedby={problem ? field + '-error' : undefined}
          onClick={() => input.current?.click()}
        >
          {t(value ? 'replacePhoto' : 'choosePhoto')}
        </Button>
        {failed ? (
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => upload(failed.file)}
            >
              {cart('retry')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setFailed(undefined);
                onPending(false);
              }}
            >
              {t('cancel')}
            </Button>
          </>
        ) : (
          value && (
            <Button type="button" variant="ghost" onClick={() => onChange('')}>
              {t('removePhoto')}
            </Button>
          )
        )}
      </div>
      <p role="status" className="text-caption">
        {busy && t('uploading')}
      </p>
      {problem && (
        <p
          id={field + '-error'}
          role="alert"
          className="text-caption font-semibold text-destructive"
        >
          {problem}
        </p>
      )}
    </fieldset>
  );
}
