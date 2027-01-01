import { useRef, useState } from 'react';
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
import { PRODUCT_INPUT_LIMITS as limits } from '@/lib/product-fields';
import { preparePhoto } from '@/lib/product-photo';

export type Photo = { id: string; url: string; alt: string | null };
type Failure = { file: File; message: string };
type Choice = {
  index: number;
  action: 'removePhoto' | 'describePhoto';
  alt: string;
};

export function usePhotos(images: Photo[]) {
  const [items, setItems] = useState(images);
  const [failures, setFailures] = useState<Failure[]>([]);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<Choice | null>(null);
  const pending =
    busy ||
    failures.length > 0 ||
    (dialog?.action === 'describePhoto' &&
      dialog.alt !== (items[dialog.index].alt ?? ''));
  return {
    items,
    setItems,
    failures,
    setFailures,
    busy,
    setBusy,
    dialog,
    setDialog,
    pending,
  };
}

const max = limits.formImages;
const button = 'max-w-full min-w-0';
const warning = 'text-destructive font-semibold';

export function ProductPhotos({
  id,
  photos,
  saving,
  error,
  clearError,
}: {
  id?: string;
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
  const lock = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const disabled = saving || busy;
  const path = id
    ? '/api/seller/products/' + encodeURIComponent(id) + '/images'
    : '';
  const space = max - items.length;
  const photoName = (index: number) => t('photoNumber', { number: index + 1 });

  async function run(work: () => Promise<void>) {
    if (saving || lock.current) return;
    lock.current = true;
    setBusy(true);
    clearError();
    setProblem('');
    setStatus('');
    try {
      await work();
    } catch {
      setProblem(t('photoSaveFailed'));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function upload(files: File[], retry?: Failure) {
    if (!files.length) return;
    if (files.length > space) {
      setProblem(t('photoSpace', { count: space }));
      return;
    }
    void run(async () => {
      const remaining = failures.filter(failure => failure !== retry);
      let added = 0;
      for (const [index, file] of files.entries()) {
        setStatus(
          t('uploadProgress', { current: index + 1, total: files.length })
        );
        let message = t('unreadablePhoto');
        try {
          const reduced = await preparePhoto(file);
          message = t('uploadFailed');
          const body = new FormData();
          body.append(id ? 'files' : 'file', reduced);
          const response = await fetch(path || '/api/upload/image', {
            method: 'POST',
            body,
          });
          if (!response.ok) {
            if (response.status === 429) message = t('tryLater');
            if ([400, 413, 415].includes(response.status))
              message = t('invalidPhoto');
            throw new Error();
          }
          const result = await response.json();
          const photo: Photo = id
            ? result.images?.[0]
            : {
                id: crypto.randomUUID(),
                url: result.url,
                alt: null,
              };
          if (!photo?.id || !photo.url || (id && !result.success))
            throw new Error();
          setItems(current => [...current, photo]);
          added++;
        } catch {
          remaining.push({ file, message });
        }
      }
      setFailures(remaining);
      setStatus(t('photosAdded', { count: added }));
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
    void run(async () => {
      if (id) {
        const url = mutation
          ? path + '/' + encodeURIComponent(mutation.id)
          : path;
        const response = await fetch(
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
              }
        );
        if (response.status === 429 || response.status === 409) {
          setProblem(t(response.status === 429 ? 'tryLater' : 'lastPhoto'));
          return;
        }
        if (!response.ok || !(await response.json()).success) throw new Error();
      }
      setItems(next);
      setStatus(message);
      // The dialog restores focus after Radix releases its focus trap.
      const target = document.getElementById('photo-' + next[index].id);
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
    if (!dialog) return;
    const { index, action } = dialog;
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
          onChange={event => upload(Array.from(event.target.files ?? []))}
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
      {!dialog && problem && (
        <p role="alert" className={warning}>
          {problem}
        </p>
      )}
      {failures.map((failure, index) => (
        <div
          key={index}
          className="space-y-2 rounded-control bg-warning-surface p-3 text-warning"
        >
          <p role="alert">
            <bdi className="font-semibold">{failure.file.name}</bdi>{' '}
            {failure.message}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className={button}
              variant="outline"
              disabled={disabled || space <= 0}
              onClick={() => upload([failure.file], failure)}
            >
              {cart('retry')}
            </Button>
            <Button
              type="button"
              className={button}
              variant="outline"
              disabled={disabled}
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
                        setDialog({ action, index, alt: item.alt ?? '' });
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
          if (!open && !lock.current) {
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
                <strong className="block">{photoName(dialog.index)}</strong>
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
                  disabled={busy}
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
