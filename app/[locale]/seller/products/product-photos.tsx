import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ImagePlus } from 'lucide-react';
import { Thumbnail } from '@/components/checkout/PurchaseSummary';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  isListingText,
  PRODUCT_INPUT_LIMITS as limits,
} from '@/lib/product-fields';
import { photoUploadId, preparePhoto } from '@/lib/product-photo';

export type Photo = { id: string; url: string; alt: string | null };
type ChoiceFile = { file: File; uploadId: string };
type Failure = ChoiceFile & { message: string };
type Choice = {
  photo: Photo;
  action: 'removePhoto' | 'describePhoto';
  alt: string;
};

export function usePhotos(images: Photo[]) {
  const [items, setItems] = useState(images);
  const [failures, setFailures] = useState<Failure[]>([]);
  const [busy, setBusy] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [dialog, setDialog] = useState<Choice | null>(null);
  const pending =
    busy ||
    failures.length > 0 ||
    (dialog?.action === 'describePhoto' &&
      dialog.alt !== (dialog.photo.alt ?? ''));
  return {
    items,
    setItems,
    failures,
    setFailures,
    busy,
    setBusy,
    accessDenied,
    setAccessDenied,
    dialog,
    setDialog,
    pending,
  };
}

const max = limits.images;
const button = 'max-w-full min-w-0';
const warning = 'text-destructive font-semibold';

function unresolved(failures: Failure[], gallery: Photo[]) {
  const saved = new Set(gallery.map(photo => photoUploadId(photo.url)));
  return failures.filter(failure => !saved.has(failure.uploadId));
}

export function ProductPhotos({
  id,
  userId,
  photos,
  saving,
  error,
  clearError,
}: {
  id?: string;
  userId: string;
  photos: ReturnType<typeof usePhotos>;
  saving: boolean;
  error?: string;
  clearError: () => void;
}) {
  const t = useTranslations('seller');
  const cart = useTranslations('cart');
  const {
    items,
    setItems,
    failures,
    setFailures,
    busy,
    setBusy,
    dialog,
    setDialog,
  } = photos;
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const [blocked, setBlocked] = useState('');
  const dialogIndex = dialog
    ? items.findIndex(item => item.id === dialog.photo.id)
    : -1;
  const returnFocus = useRef<HTMLElement | null>(null);
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const disabled = saving || busy || !!blocked;
  const path = id
    ? '/api/seller/products/' + encodeURIComponent(id) + '/images'
    : '';
  const space = max - items.length;
  const photoName = (index: number) => t('photoNumber', { number: index + 1 });

  async function run(work: (signal: AbortSignal) => Promise<void>) {
    if (disabled || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    clearError();
    setProblem('');
    setStatus('');
    try {
      await work(controller.signal);
    } catch {
      if (!controller.signal.aborted) setProblem(t('photoSaveFailed'));
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  // If an edit may have committed, read the owned gallery before retrying.
  async function write(
    url: string,
    init: RequestInit,
    signal: AbortSignal,
    uploadId?: string
  ) {
    try {
      const response = await fetch(url, { ...init, signal });
      if (response.status >= 500) throw new Error();
      if (!response.ok)
        return { kind: 'refused', status: response.status } as const;
      const result = await response.json();
      const photo: Photo | undefined = !uploadId
        ? undefined
        : id
          ? result.images?.[0]
          : { id: uploadId, url: result.url, alt: null };
      if (
        (id && !result.success) ||
        (uploadId &&
          (!photo?.id ||
            !photo.url ||
            (id && photoUploadId(photo.url) !== uploadId)))
      )
        throw new Error();
      return { kind: 'confirmed', photo } as const;
    } catch {
      signal.throwIfAborted();
      if (!id) return { kind: 'refused', status: 500 } as const;
    }
    try {
      const response = await fetch(
        '/api/seller/products/' + encodeURIComponent(id) + '/get',
        {
          cache: 'no-store',
          signal,
        }
      );
      if (!response.ok) throw new Error();
      const product = await response.json();
      const gallery: Photo[] = product.images;
      if (
        product.id !== id ||
        !Array.isArray(gallery) ||
        !gallery.every(
          photo =>
            typeof photo?.id === 'string' &&
            !!photo.id &&
            typeof photo.url === 'string' &&
            !!photo.url &&
            (photo.alt == null || typeof photo.alt === 'string')
        )
      )
        throw new Error();
      return { kind: 'read', gallery } as const;
    } catch {
      signal.throwIfAborted();
      if (!uploadId) setBlocked(t('photoUnknown'));
      return { kind: 'unknown' } as const;
    }
  }

  function upload(files: ChoiceFile[], retry?: Failure) {
    if (!files.length) return;
    if (files.length > space) {
      setProblem(t('photoSpace', { count: space }));
      return;
    }
    void run(async signal => {
      let remaining = failures.filter(failure => failure !== retry);
      let current = items;
      let added = 0;
      for (const [index, choice] of files.entries()) {
        const { file, uploadId } = choice;
        signal.throwIfAborted();
        if (current.length >= max) {
          remaining.push({ ...choice, message: t('photoSpace', { count: 0 }) });
          continue;
        }
        setStatus(
          t('uploadProgress', { current: index + 1, total: files.length })
        );
        let reduced: File;
        try {
          reduced = await preparePhoto(file);
        } catch {
          remaining.push({ ...choice, message: t('unreadablePhoto') });
          continue;
        }
        signal.throwIfAborted();
        const body = new FormData();
        body.append(id ? 'files' : 'file', reduced);
        body.append('expectedUserId', userId);
        if (id) body.append('uploadId', uploadId);
        const result = await write(
          path || '/api/upload/image',
          { method: 'POST', body },
          signal,
          uploadId
        );
        signal.throwIfAborted();
        if (result.kind === 'unknown') {
          for (const pending of files.slice(index))
            remaining.push({ ...pending, message: t('photoSaveFailed') });
          break;
        }
        if (result.kind === 'refused') {
          if ([401, 403, 404].includes(result.status)) {
            if (result.status !== 404) photos.setAccessDenied(true);
            setBlocked(t('uploadAccessDenied'));
            break;
          }
          const message =
            result.status === 429
              ? t('tryLater')
              : result.status === 409
                ? t('photoSpace', { count: 0 })
                : [400, 413, 415].includes(result.status)
                  ? t('invalidPhoto')
                  : t('uploadFailed');
          remaining.push({ ...choice, message });
          continue;
        }
        if (result.kind === 'read') {
          current = result.gallery;
          remaining.push({ ...choice, message: t('uploadFailed') });
          const before = remaining.length;
          remaining = unresolved(remaining, current);
          added += before - remaining.length;
        } else {
          current = [...current, result.photo!];
          added++;
        }
        setItems(current);
      }
      signal.throwIfAborted();
      setFailures(remaining);
      setStatus(added ? t('photosAdded', { count: added }) : '');
      if (retry && added)
        requestAnimationFrame(() =>
          document.getElementById('photo-title')?.focus()
        );
    });
  }

  function change(
    next: Photo[],
    index: number,
    message: string,
    mutation?:
      | { action: 'remove'; id: string }
      | { action: 'describe'; id: string; alt: string }
  ) {
    void run(async signal => {
      let gallery = next;
      if (id) {
        const url = mutation
          ? path + '/' + encodeURIComponent(mutation.id)
          : path;
        const result = await write(
          url,
          mutation?.action === 'remove'
            ? { method: 'DELETE' }
            : {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(
                  mutation
                    ? { alt: mutation.alt }
                    : {
                        order: next.map(({ id }, sortOrder) => ({
                          id,
                          sortOrder,
                        })),
                      }
                ),
              },
          signal
        );
        signal.throwIfAborted();
        if (result.kind === 'unknown') return;
        if (result.kind === 'refused') {
          setProblem(
            t(
              result.status === 429
                ? 'tryLater'
                : result.status === 409
                  ? 'lastPhoto'
                  : 'photoSaveFailed'
            )
          );
          return;
        }
        if (result.kind === 'read') {
          gallery = result.gallery;
          setFailures(unresolved(failures, gallery));
          setItems(gallery);
          const saved = mutation
            ? gallery.find(photo => photo.id === mutation.id)
            : undefined;
          const matches = !mutation
            ? gallery.length === next.length &&
              gallery.every((photo, i) => photo.id === next[i].id)
            : mutation.action === 'remove'
              ? !saved
              : !!saved && (saved.alt ?? '') === mutation.alt;
          if (!matches) {
            setProblem(t('photoSaveFailed'));
            return;
          }
        }
      }
      setItems(gallery);
      setStatus(message);
      // The dialog restores focus after Radix releases its focus trap.
      const target =
        document.getElementById('photo-' + next[index].id) ??
        document.getElementById('photo-title');
      if (dialog) {
        returnFocus.current = target;
        setDialog(null);
      } else {
        requestAnimationFrame(() => target?.focus());
      }
    });
  }

  function move(from: number, to: number) {
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    change(next, to, t('photoMoved', { from: from + 1, to: to + 1 }));
  }

  function confirm() {
    if (!dialog || dialogIndex < 0 || disabled) return;
    const index = dialogIndex;
    const { action } = dialog;
    const item = items[index];
    if (action === 'removePhoto') {
      if (items.length <= 1) return;
      const next = items.filter(photo => photo.id !== item.id);
      change(next, Math.min(index, next.length - 1), t('imageDeleted'), {
        action: 'remove',
        id: item.id,
      });
    } else {
      const alt = dialog.alt.trim();
      if (!isListingText(alt)) {
        setProblem(t('plainText'));
        return;
      }
      if (alt === (item.alt ?? '')) {
        setDialog(null);
        return;
      }
      const next = items.map(photo =>
        photo === item ? { ...photo, alt } : photo
      );
      change(next, index, t('altTextUpdated'), {
        action: 'describe',
        id: item.id,
        alt,
      });
    }
  }

  return (
    <section aria-labelledby="photo-title" className="min-w-0 space-y-3">
      <h2 id="photo-title" tabIndex={-1} className="text-intro font-bold">
        {t('productImages')}
      </h2>
      <p id="photo-help" className="text-muted-foreground">
        {t('photoHelp', { count: max })}
      </p>
      {id && <p className="rounded-panel bg-muted p-3">{t('photoReview')}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          className="max-w-full gap-2"
          id="images"
          aria-describedby={error ? 'photo-error photo-help' : 'photo-help'}
          disabled={disabled || space <= 0}
          onClick={() => input.current?.click()}
        >
          <ImagePlus aria-hidden="true" className="size-5 shrink-0" />
          <span className="min-w-0">{t('chooseImages')}</span>
        </Button>
        <input
          hidden
          type="file"
          accept="image/*"
          multiple
          ref={input}
          disabled={disabled || space <= 0}
          onClick={event => {
            event.currentTarget.value = '';
          }}
          onChange={event =>
            upload(
              Array.from(event.target.files ?? [], file => ({
                file,
                uploadId: crypto.randomUUID(),
              }))
            )
          }
        />
        <span className="text-caption">
          {t('photoCount', { count: items.length, max })}
        </span>
      </div>
      {items.length === 1 && (
        <p className="text-caption text-muted-foreground">{t('lastPhoto')}</p>
      )}
      <p role="status">{status}</p>
      {error && (
        <p role="alert" className={warning} id="photo-error" tabIndex={-1}>
          {error}
        </p>
      )}
      {!dialog && blocked && (
        <p role="alert" className={warning}>
          {blocked}
        </p>
      )}
      {!dialog && problem && (
        <p role="alert" className={warning}>
          {problem}
        </p>
      )}
      {failures.map(failure => (
        <div
          key={failure.uploadId}
          className="space-y-2 rounded-control bg-warning-surface p-3 text-warning"
        >
          <p role="alert">
            <bdi className="font-semibold">{failure.file.name}</bdi>{' '}
            {failure.message}
          </p>
          <div className="flex flex-wrap gap-2">
            {!blocked && (
              <Button
                type="button"
                className={button}
                variant="outline"
                disabled={disabled || space <= 0}
                onClick={() => upload([failure], failure)}
              >
                {cart('retry')}
              </Button>
            )}
            <Button
              type="button"
              className={button}
              variant="outline"
              disabled={saving || busy}
              onClick={() => {
                clearError();
                setFailures(failures.filter(entry => entry !== failure));
              }}
            >
              {t('skipPhoto')}
            </Button>
          </div>
        </div>
      ))}
      {items.length > 0 && (
        <ol role="list" className="divide-y border-y">
          {items.map((item, index) => (
            <li key={item.id} className="flex flex-wrap items-start gap-3 py-4">
              <Thumbnail src={item.url} alt={item.alt || photoName(index)} />
              <div className="min-w-0 grow basis-80 space-y-2">
                <h3 id={'photo-' + item.id} tabIndex={-1} className="font-bold">
                  {photoName(index)}{' '}
                  {index === 0 && (
                    <span className="text-primary">{t('primaryImage')}</span>
                  )}
                </h3>
                {item.alt && (
                  <p dir="auto" className="text-caption text-muted-foreground">
                    {item.alt}
                  </p>
                )}
                <div
                  role="group"
                  aria-labelledby={'photo-' + item.id}
                  className="flex flex-wrap gap-2"
                >
                  {(
                    [
                      ['makeCover', 0],
                      ['moveEarlier', index - 1],
                      ['moveLater', index + 1],
                    ] as const
                  ).map(([label, to]) => (
                    <Button
                      key={label}
                      type="button"
                      size="sm"
                      variant="outline"
                      className={button}
                      disabled={
                        disabled || to === index || to < 0 || to >= items.length
                      }
                      onClick={() => move(index, to)}
                    >
                      {t(label)}
                    </Button>
                  ))}
                  {(['describePhoto', 'removePhoto'] as const).map(action => (
                    <Button
                      key={action}
                      type="button"
                      size="sm"
                      variant="ghost"
                      className={button}
                      disabled={
                        disabled ||
                        (action === 'removePhoto' && items.length === 1)
                      }
                      aria-haspopup="dialog"
                      onClick={event => {
                        setProblem('');
                        returnFocus.current = event.currentTarget;
                        setDialog({ action, photo: item, alt: item.alt ?? '' });
                      }}
                    >
                      {t(action)}
                    </Button>
                  ))}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
      <Dialog
        open={!!dialog}
        onOpenChange={open => {
          if (!open && !active.current) {
            setDialog(null);
            setProblem('');
          }
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="max-h-[90dvh] w-[calc(100%-2rem)] grid-cols-1 overflow-y-auto rounded-panel p-4 wrap-anywhere sm:rounded-panel"
          onCloseAutoFocus={event => {
            event.preventDefault();
            returnFocus.current?.focus();
          }}
        >
          {dialog && (
            <>
              <DialogTitle className="text-intro leading-normal font-bold">
                {t(dialog.action)}
              </DialogTitle>
              <DialogDescription className="text-reading text-foreground">
                {dialogIndex >= 0 && (
                  <strong className="block">{photoName(dialogIndex)}</strong>
                )}
                {dialog.action === 'removePhoto'
                  ? t('confirmPhotoRemoval')
                  : t('describeHelp', { max: limits.imageAlt })}
              </DialogDescription>
              {dialog.action === 'describePhoto' && (
                <label className="space-y-1">
                  <span className="block font-semibold">
                    {t('photoDescription')}
                  </span>
                  <Input
                    dir="auto"
                    value={dialog.alt}
                    maxLength={limits.imageAlt}
                    disabled={busy}
                    onChange={event =>
                      setDialog({ ...dialog, alt: event.target.value })
                    }
                    onKeyDown={event => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        confirm();
                      }
                    }}
                  />
                </label>
              )}
              {blocked && (
                <p role="alert" className={warning}>
                  {blocked}
                </p>
              )}
              {problem && (
                <p role="alert" className={warning}>
                  {problem}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <DialogClose asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className={button}
                    disabled={busy}
                  >
                    {t('cancel')}
                  </Button>
                </DialogClose>
                <Button
                  type="button"
                  className={button}
                  disabled={disabled || dialogIndex < 0}
                  variant={
                    dialog.action === 'removePhoto' ? 'destructive' : 'default'
                  }
                  onClick={confirm}
                >
                  {t(
                    busy
                      ? 'saving'
                      : dialog.action === 'removePhoto'
                        ? 'removePhoto'
                        : 'saveAlt'
                  )}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
