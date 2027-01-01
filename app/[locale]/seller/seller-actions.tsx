'use client';

import {
  createContext,
  useContext,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Notice } from '@/components/checkout/PurchasePage';
import { OrderCode } from '@/components/order/OrderMeta';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import type { SellerAction } from '@/lib/orderStatus';
import { contentLang } from '@/lib/persian-text';

export function LoadError() {
  const t = useTranslations('seller');
  const cart = useTranslations('cart');
  return (
    <Notice>
      <p>{t('loadFailed')}</p>
      <Button variant="outline" onClick={() => window.location.reload()}>
        {cart('retry')}
      </Button>
    </Notice>
  );
}

type Target =
  | { action: SellerAction; id: string; pickup: boolean }
  | { action: 'delete'; id: string; title: string };
const OpenDialog = createContext<
  (target: Target, button: HTMLButtonElement) => void
>(() => {});

function actionLabel(action: Target['action']) {
  if (action === 'delete') return 'deleteProduct';
  return action === 'mark_shipped' ? 'markShipped' : 'markDelivered';
}

export function ActionButton(target: Target) {
  const open = useContext(OpenDialog);
  const t = useTranslations('seller');
  return (
    <Button
      type="button"
      aria-haspopup="dialog"
      variant={target.action === 'delete' ? 'ghost' : 'default'}
      className={
        target.action === 'delete'
          ? 'max-w-full text-destructive hover:text-destructive'
          : 'max-w-full'
      }
      onClick={event => open(target, event.currentTarget)}
    >
      {t(actionLabel(target.action))}
    </Button>
  );
}

async function save(target: Target) {
  const id = encodeURIComponent(target.id);
  const deleting = target.action === 'delete';
  try {
    const response = deleting
      ? await fetch(`/api/seller/products/${id}`, { method: 'DELETE' })
      : await fetch(`/api/seller/orders/${id}/status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: target.action }),
        });
    if (response.status === 401 || response.status === 403) return 'notAllowed';
    if (response.status === 404)
      return deleting ? 'productMissing' : 'orderChanged';
    if (response.status === 429) return 'tryLater';
    if (!deleting && [400, 409].includes(response.status))
      return 'orderChanged';
    if (!response.ok) return deleting ? 'cannotDelete' : 'saveFailed';
    const saved = await response.json();
    if (deleting) return 'deleted';
    if (saved.id !== target.id) return 'saveFailed';
    if (saved.status === 'SHIPPED') return 'savedShipped';
    if (saved.status === 'DELIVERED') return 'savedDelivered';
    return 'saveFailed';
  } catch {
    return 'connectionFailed';
  }
}

type Result = { target: Target; message: Awaited<ReturnType<typeof save>> };

function Subject({ target }: { target: Target }) {
  const locale = useLocale();
  const t = useTranslations('orders');
  return target.action === 'delete' ? (
    <bdi lang={contentLang(target.title, locale)}>{target.title}</bdi>
  ) : (
    <>
      {t('orderNumber')} <OrderCode value={target.id} />
    </>
  );
}

// One dialog and one writer per list. Keep feedback outside the row because
// a successful change can remove it from the current filter or page.
export function SellerActions({ children }: { children: ReactNode }) {
  const t = useTranslations('seller');
  const router = useRouter();
  const [target, setTarget] = useState<Target | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [pending, startTransition] = useTransition();
  const trigger = useRef<HTMLButtonElement | null>(null);
  const writing = useRef(false);
  const feedback = useRef<HTMLDivElement>(null);
  const success =
    result &&
    ['deleted', 'savedShipped', 'savedDelivered'].includes(result.message);

  function confirm(target: Target) {
    if (writing.current) return;
    writing.current = true;
    startTransition(async () => {
      const message = await save(target);
      startTransition(() => {
        setResult({ target, message });
        setTarget(null);
        // A failed connection may also prevent a refresh. Keep the warning
        // available and let the seller reload before making another attempt.
        if (message !== 'connectionFailed') router.refresh();
      });
    });
  }

  return (
    <OpenDialog.Provider
      value={(selection, button) => {
        if (pending || writing.current) return;
        trigger.current = button;
        setResult(null);
        setTarget(selection);
      }}
    >
      {result && (
        <div
          ref={feedback}
          tabIndex={-1}
          role={success ? 'status' : 'alert'}
          className={`mb-5 rounded-panel p-4 ${success ? 'bg-success-surface text-success' : 'bg-warning-surface text-warning'}`}
        >
          <p className="font-bold">
            <Subject target={result.target} />
          </p>
          <p>{t(result.message)}</p>
          {result.message === 'connectionFailed' && (
            <Button
              className="mt-2"
              variant="outline"
              onClick={() => window.location.reload()}
            >
              {t('reload')}
            </Button>
          )}
        </div>
      )}
      {children}
      <Dialog
        open={!!target}
        onOpenChange={open => {
          if (!open && !writing.current) setTarget(null);
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="max-h-[90dvh] w-[calc(100%-2rem)] grid-cols-1 overflow-y-auto rounded-panel p-4 wrap-anywhere sm:rounded-panel"
          onCloseAutoFocus={event => {
            event.preventDefault();
            writing.current = false;
            (feedback.current ?? trigger.current)?.focus();
          }}
        >
          {target && (
            <>
              <DialogTitle className="text-intro leading-normal font-bold">
                {t(actionLabel(target.action))}
              </DialogTitle>
              <DialogDescription className="text-reading text-foreground">
                <strong className="mb-2 block">
                  <Subject target={target} />
                </strong>
                {t(
                  target.action === 'delete'
                    ? 'confirmDeleteProduct'
                    : target.action === 'mark_shipped'
                      ? target.pickup
                        ? 'confirmPickup'
                        : 'confirmShipped'
                      : 'confirmDelivered'
                )}
              </DialogDescription>
              <div className="flex flex-wrap justify-end gap-2">
                <DialogClose asChild>
                  <Button variant="outline" disabled={pending}>
                    {t('cancel')}
                  </Button>
                </DialogClose>
                <Button
                  variant={
                    target.action === 'delete' ? 'destructive' : 'default'
                  }
                  disabled={pending}
                  onClick={() => confirm(target)}
                >
                  {pending ? t('saving') : t(actionLabel(target.action))}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </OpenDialog.Provider>
  );
}
