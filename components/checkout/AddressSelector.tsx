'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from '@/components/ui/dialog';
import { displayCountry } from '@/lib/country';
import { displayDigits } from '@/lib/digits';
import type { DeliveryAddress } from '@/lib/checkout-review';
import type { Address } from '@/types/database';
import { AddressForm } from './AddressForm';
import { AddressSkeleton, Notice } from './PurchasePage';

export function AddressDetails({ address }: { address: DeliveryAddress }) {
  const locale = useLocale();
  const separator = locale === 'fa' ? '، ' : ', ';
  return (
    <span className="block text-caption text-muted-foreground">
      <bdi className="block text-reading font-bold text-foreground">
        {displayDigits(address.fullName, locale)}
      </bdi>
      <bdi dir="ltr">{address.phone}</bdi>
      <span className="block">
        {displayDigits(
          [address.line1, address.line2].filter(Boolean).join(separator),
          locale
        )}
      </span>
      <span className="block">
        {displayDigits(
          [
            address.city,
            address.province,
            displayCountry(address.country, locale),
          ].join(separator),
          locale
        )}{' '}
        {address.postal && <bdi dir="ltr">{address.postal}</bdi>}
      </span>
    </span>
  );
}

export function AddressSelector({
  selected,
  onSelect,
  children,
}: {
  selected: DeliveryAddress | null;
  onSelect: (address: Address | null) => void;
  children: ReactNode;
}) {
  const t = useTranslations('checkout');
  const common = useTranslations('common');
  const cart = useTranslations('cart');
  const locale = useLocale();
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<Address | 'new' | null>(null);
  const [target, setTarget] = useState<Address | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const preferredId = useRef(selected?.id);
  const trigger = useRef<HTMLButtonElement>(null);
  const section = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);

  useEffect(() => {
    // Activity reconnects effects when the buyer returns. Only an explicit
    // reload (after a mutation) should replace an existing draft or choice.
    if (addresses) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const response = await fetch('/api/addresses', {
          signal,
          cache: 'no-store',
        });
        if (!response.ok) throw new Error();
        const data: Address[] = await response.json();
        if (signal.aborted) return;
        if (!Array.isArray(data)) throw new Error();
        setAddresses(data);
        onSelect(
          data.find(a => a.id === preferredId.current) ??
            data.find(a => a.isDefault) ??
            data[0] ??
            null
        );
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [addresses, attempt, onSelect]);

  // Both mutations can change defaults, and other tabs can edit the list.
  // Keep Next unavailable until the server confirms the remaining choices.
  function reload(preferred?: string) {
    preferredId.current = preferred;
    onSelect(null);
    moveFocus.current = true;
    setAddresses(null);
    setEditing(null);
    setAttempt(current => current + 1);
  }

  function focusSelection() {
    section.current
      ?.querySelector<HTMLInputElement>('input:checked, input[name="fullName"]')
      ?.focus();
  }
  useEffect(() => {
    if (addresses && moveFocus.current) {
      moveFocus.current = false;
      focusSelection();
    }
  }, [editing, addresses]);

  if (failed)
    return (
      <Notice>
        <p>{t('addressLoadFailed')}</p>
        <Button
          variant="outline"
          onClick={() => {
            setFailed(false);
            setAttempt(attempt + 1);
          }}
        >
          {cart('retry')}
        </Button>
      </Notice>
    );
  if (!addresses)
    return (
      <div role="status">
        <span className="sr-only">{common('loading')}</span>
        <AddressSkeleton />
      </div>
    );

  async function remove(address: Address) {
    if (deleting || !addresses) return;
    setDeleting(true);
    setDeleteError('');
    try {
      const response = await fetch(`/api/addresses/${address.id}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        setDeleteError(
          response.status === 400 ? t('addressInUse') : t('deleteFailed')
        );
        return;
      }
      reload(selected?.id === address.id ? undefined : selected?.id);
      trigger.current = null;
      setTarget(null);
    } catch {
      setDeleteError(t('deleteFailed'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div ref={section} className="space-y-4">
      {!addresses.length || editing ? (
        <AddressForm
          address={editing === 'new' ? null : editing}
          onSave={saved => reload(saved.id)}
          onCancel={
            addresses.length
              ? () => {
                  moveFocus.current = true;
                  setEditing(null);
                }
              : undefined
          }
        />
      ) : (
        <>
          <fieldset className="min-w-0 space-y-3">
            <legend className="sr-only">{t('shippingAddress')}</legend>
            {addresses.map(address => {
              const name = displayDigits(
                `${address.fullName} — ${address.line1}, ${address.city}`,
                locale
              );
              return (
                <div
                  key={address.id}
                  className="relative rounded-panel border border-input hover:border-primary has-checked:border-primary has-checked:bg-muted"
                >
                  <label className="flex cursor-pointer items-start gap-3 p-4 pb-0 before:absolute before:inset-0">
                    <input
                      className="relative mt-1 size-5 shrink-0 accent-primary"
                      type="radio"
                      name="address"
                      value={address.id}
                      checked={selected?.id === address.id}
                      onChange={() => onSelect(address)}
                    />
                    <span className="relative min-w-0">
                      <AddressDetails address={address} />
                      {address.isDefault && (
                        <span className="mt-2 inline-block rounded-full bg-success-surface px-2 text-caption font-semibold text-success">
                          {t('default')}
                        </span>
                      )}
                    </span>
                  </label>
                  <div className="flex flex-wrap justify-end gap-1 px-2 pb-2">
                    <Button
                      variant="ghost"
                      className="relative"
                      size="icon"
                      aria-label={t('editAddress') + ' — ' + name}
                      onClick={() => {
                        moveFocus.current = true;
                        setEditing(address);
                      }}
                    >
                      <Pencil aria-hidden="true" className="size-5" />
                    </Button>
                    <Button
                      variant="ghost"
                      className="relative text-destructive hover:text-destructive"
                      size="icon"
                      aria-label={t('deleteAddress') + ' — ' + name}
                      onClick={event => {
                        trigger.current = event.currentTarget;
                        setDeleteError('');
                        setTarget(address);
                      }}
                    >
                      <Trash2 aria-hidden="true" className="size-5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </fieldset>
          <Button
            variant="outline"
            className="max-w-full min-w-0 gap-2"
            onClick={() => {
              moveFocus.current = true;
              setEditing('new');
            }}
          >
            <Plus aria-hidden="true" className="size-5 shrink-0" />
            {t('addAddress')}
          </Button>
          {children}
        </>
      )}
      <Dialog
        open={!!target}
        onOpenChange={open => {
          if (!open && !deleting) setTarget(null);
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="max-h-[90dvh] w-[calc(100%-2rem)] grid-cols-1 overflow-y-auto rounded-panel p-4 wrap-anywhere sm:rounded-panel"
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (trigger.current) trigger.current.focus();
            else focusSelection();
          }}
        >
          <DialogTitle className="text-intro">{t('deleteAddress')}</DialogTitle>
          <DialogDescription className="text-reading">
            {t('confirmDeleteAddress')}
          </DialogDescription>
          {target && <AddressDetails address={target} />}
          {deleteError && <Notice>{deleteError}</Notice>}
          <div className="flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline" disabled={deleting}>
                {common('cancel')}
              </Button>
            </DialogClose>
            <Button
              variant="destructive"
              disabled={deleting}
              onClick={() => target && remove(target)}
            >
              {t('deleteAddress')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
