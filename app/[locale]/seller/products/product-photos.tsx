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
import {
  photoUploadId,
  inspectPhoto,
  type InspectedPhoto,
} from '@/lib/product-photo';
import type { PhotoAdjustment } from '@/lib/photo-adjustment';
import { PhotoEditor, PhotoPreview } from './photo-editor';

export type Photo = { id: string; url: string; alt: string | null };
type ChoiceFile = {
  name: string;
  file: File;
  uploadId: string;
  inspected?: InspectedPhoto;
  adjustment?: PhotoAdjustment;
  message?: string;
};
type Choice = {
  photo: Photo;
  action: 'removePhoto' | 'describePhoto';
  alt: string;
};

export function usePhotos(images: Photo[]) {
  const [items, setItems] = useState(images);
  const [waiting, setWaiting] = useState<ChoiceFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [dialog, setDialog] = useState<Choice | null>(null);
  const pending =
    busy ||
    waiting.length > 0 ||
    (dialog?.action === 'describePhoto' &&
      dialog.alt !== (dialog.photo.alt ?? ''));
  return {
    items,
    setItems,
    waiting,
    setWaiting,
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

function unresolved(waiting: ChoiceFile[], gallery: Photo[]) {
  const saved = new Set(gallery.map(photo => photoUploadId(photo.url)));
  return waiting.filter(choice => !saved.has(choice.uploadId));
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
    waiting,
    setWaiting,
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
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const disabled = saving || busy || !!blocked;
  const path = id
    ? '/api/seller/products/' + encodeURIComponent(id) + '/images'
    : '';
  const space = Math.max(0, max - items.length - waiting.length);
  const [review, setReview] = useState(false);
  const [editing, setEditing] = useState<ChoiceFile | null>(null);

  const [earlierPhoto, setEarlierPhoto] = useState<string>();
  const [closingDialog, setClosingDialog] = useState(false);
  const pendingFocus = useRef<{ target?: string } | null>(null);

  // A frame can run before React commits the waiting row or enables its
  // button. Focus after the commit, unless the maker has already moved on.
  useEffect(() => {
    function cancel() {
      pendingFocus.current = null;
    }
    document.addEventListener('focusin', cancel);
    document.addEventListener('pointerdown', cancel);
    document.addEventListener('input', cancel);
    return () => {
      document.removeEventListener('focusin', cancel);
      document.removeEventListener('pointerdown', cancel);
      document.removeEventListener('input', cancel);
    };
  }, []);
  useEffect(() => {
    const targetId = pendingFocus.current?.target;
    if (!targetId || busy || saving || closingDialog) return;
    const target = document.getElementById(targetId);
    if (!target || target.matches(':disabled')) return;
    pendingFocus.current = null;
    target.focus();
  }, [busy, saving, closingDialog, waiting, items]);

  function closePhotoDialog(target?: string) {
    if (target) pendingFocus.current = { target };
    setClosingDialog(true);
    setEditing(null);
    setDialog(null);
  }

  // Radix releases its focus trap separately from the form's React commit.
  function onCloseAutoFocus(event: Event) {
    event.preventDefault();
    setClosingDialog(false);
  }

  const photoName = (index: number) => t('photoNumber', { number: index + 1 });

  async function run(work: (signal: AbortSignal) => Promise<void>) {
    if (disabled || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    pendingFocus.current = {};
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
      return {
        kind: 'confirmed',
        photo,
        alreadySaved: result.alreadySaved === true,
      } as const;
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

  function upload(files: ChoiceFile[], retry = false) {
    if (!files.length) return;
    if (!retry && files.length > space) {
      setProblem(t('photoSpace', { count: space }));
      return;
    }
    void run(async signal => {
      let remaining = waiting.filter(
        choice => !retry || choice.uploadId !== files[0].uploadId
      );
      let stopped = false;
      let current = items;
      let added = 0;
      for (const [index, entry] of files.entries()) {
        const { file, uploadId } = entry;
        signal.throwIfAborted();
        setStatus(
          t('uploadProgress', { current: index + 1, total: files.length })
        );
        let inspected: InspectedPhoto;
        try {
          inspected = entry.inspected ?? (await inspectPhoto(file));
        } catch {
          remaining.push({ ...entry, message: t('unreadablePhoto') });
          continue;
        }
        signal.throwIfAborted();
        const choice = {
          ...entry,
          file: inspected.reduced,
          inspected,
          message: undefined,
        };
        // A retry can be the first time the browser could read this file.
        if (!entry.inspected && (review || inspected.small || inspected.dark)) {
          remaining.push(choice);
          continue;
        }
        // After an inconclusive gallery read, keep even unsent choices
        // available for adjustment without issuing further requests.
        if (stopped || current.length >= max) {
          remaining.push({
            ...choice,
            message: stopped
              ? t('photoSaveFailed')
              : t('photoSpace', { count: 0 }),
          });
          continue;
        }
        const body = new FormData();
        body.append(id ? 'files' : 'file', inspected.reduced);
        body.append('expectedUserId', userId);
        if (id) body.append('uploadId', uploadId);
        if (choice.adjustment)
          body.append('adjustment', JSON.stringify(choice.adjustment));
        const result = await write(
          path || '/api/upload/image',
          { method: 'POST', body },
          signal,
          uploadId
        );
        signal.throwIfAborted();
        if (result.kind === 'unknown') {
          remaining.push({ ...choice, message: t('photoSaveFailed') });
          stopped = true;
          continue;
        }
        if (result.kind === 'refused') {
          if ([401, 403, 404].includes(result.status)) {
            if (result.status !== 404) photos.setAccessDenied(true);
            if (retry)
              remaining.push({ ...choice, message: t('uploadFailed') });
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
          const saved = result.photo!;
          current = [...current, saved];
          if (result.alreadySaved) setEarlierPhoto(saved.id);
          else added++;
        }
        setItems(current);
      }
      signal.throwIfAborted();
      setWaiting(remaining);
      setStatus(added ? t('photosAdded', { count: added }) : '');
      if (!pendingFocus.current) return;
      if (retry) {
        const key = files[0].uploadId;
        const saved = current.find(
          photo => photo.id === key || photoUploadId(photo.url) === key
        );
        pendingFocus.current.target = saved
          ? 'photo-' + saved.id
          : remaining.some(
                choice => choice.uploadId === key && choice.inspected
              ) && current.length < max
            ? 'adjust-' + key
            : 'photo-title';
      } else {
        const first = remaining.find(choice =>
          files.some(file => file.uploadId === choice.uploadId)
        );
        if (first?.inspected)
          pendingFocus.current.target = 'adjust-' + first.uploadId;
      }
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
          setWaiting(unresolved(waiting, gallery));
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
      if (pendingFocus.current)
        pendingFocus.current.target = 'photo-' + next[index].id;
      if (dialog) closePhotoDialog();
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
        closePhotoDialog(action + '-' + item.id);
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
      <label className="flex min-h-control items-center gap-2 wrap-anywhere">
        <input
          type="checkbox"
          className="size-5 shrink-0 accent-primary"
          checked={review}
          disabled={disabled || space <= 0}
          onChange={event => setReview(event.target.checked)}
        />
        {t('reviewBeforeUpload')}
      </label>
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
                name: file.name,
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
      {waiting.map(choice => (
        <div
          key={choice.uploadId}
          role="group"
          aria-labelledby={'file-' + choice.uploadId}
          className={`space-y-2 rounded-control p-3 wrap-anywhere ${
            choice.message || choice.inspected?.small || choice.inspected?.dark
              ? 'bg-warning-surface text-warning'
              : 'bg-muted'
          }`}
        >
          <div className="flex flex-wrap items-start gap-3">
            {choice.inspected && (
              <div className="w-20 max-w-full">
                <PhotoPreview
                  photo={choice.inspected}
                  adjustment={choice.adjustment}
                />
              </div>
            )}
            <div
              className="min-w-0 grow basis-48"
              id={'review-' + choice.uploadId}
              role={choice.message ? 'alert' : 'status'}
            >
              <bdi id={'file-' + choice.uploadId} className="font-semibold">
                {choice.name}
              </bdi>
              {choice.inspected?.small && <p>{t('smallPhoto')}</p>}
              {choice.inspected?.dark && <p>{t('darkPhoto')}</p>}
              {choice.message && <p>{choice.message}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {!blocked && choice.inspected && (
              <Button
                type="button"
                className={button}
                variant="outline"
                id={'adjust-' + choice.uploadId}
                aria-describedby={'review-' + choice.uploadId}
                aria-haspopup="dialog"
                disabled={disabled || items.length >= max}
                onClick={() => setEditing(choice)}
              >
                {t('adjustPhoto')}
              </Button>
            )}
            {!blocked && (
              <Button
                type="button"
                className={button}
                variant="outline"
                disabled={disabled || items.length >= max}
                onClick={() => upload([choice], true)}
              >
                {choice.message
                  ? cart('retry')
                  : choice.inspected?.small || choice.inspected?.dark
                    ? t('useAnyway')
                    : t('usePhoto')}
              </Button>
            )}
            <Button
              type="button"
              className={button}
              variant="outline"
              disabled={saving || busy}
              onClick={() => {
                clearError();
                setWaiting(waiting.filter(entry => entry !== choice));
                pendingFocus.current = { target: 'photo-title' };
              }}
            >
              {t('skipPhoto')}
            </Button>
          </div>
        </div>
      ))}
      {editing?.inspected && (
        <PhotoEditor
          name={editing.name}
          photo={editing.inspected}
          adjustment={editing.adjustment}
          onClose={() => closePhotoDialog('adjust-' + editing.uploadId)}
          onCloseAutoFocus={onCloseAutoFocus}
          onUse={adjustment => {
            closePhotoDialog();
            upload([{ ...editing, adjustment }], true);
          }}
        />
      )}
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
                {item.id === earlierPhoto && (
                  <p
                    role="alert"
                    className="rounded-control bg-warning-surface p-2 text-warning"
                  >
                    {t('earlierPhoto')}
                  </p>
                )}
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
                      id={action + '-' + item.id}
                      onClick={() => {
                        setProblem('');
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
          if (!open && dialog && !active.current) {
            closePhotoDialog(dialog.action + '-' + dialog.photo.id);
            setProblem('');
          }
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="max-h-[90dvh] w-[calc(100%-2rem)] grid-cols-1 overflow-y-auto rounded-panel p-4 wrap-anywhere sm:rounded-panel"
          onCloseAutoFocus={onCloseAutoFocus}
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
