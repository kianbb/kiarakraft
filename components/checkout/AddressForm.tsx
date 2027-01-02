'use client';

import { useRef, useState, type SubmitEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { displayDigits, latinDigits } from '@/lib/digits';
import type { Address } from '@/types/database';
import { Notice } from './PurchasePage';

const fields = [
  ['fullName', 'fullName', 'name'],
  ['phone', 'phone', 'tel'],
  ['line1', 'addressLine1', 'address-line1'],
  ['line2', 'addressLine2', 'address-line2'],
  ['city', 'city', 'address-level2'],
  ['province', 'province', 'address-level1'],
  ['postal', 'postalCode', 'postal-code'],
] as const;

export function AddressForm({
  address,
  onSave,
  onCancel,
}: {
  address: Address | null;
  onSave: (saved: Address) => void;
  onCancel?: () => void;
}) {
  const locale = useLocale();
  const t = useTranslations('checkout');
  const common = useTranslations('common');
  const lock = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    const form = new FormData(event.currentTarget);
    for (const name of ['phone', 'postal'])
      form.set(name, latinDigits(String(form.get(name))));
    const isDefault = form.has('isDefault');
    const defaultOnly =
      address &&
      fields.every(([name]) => {
        const saved = address[name] ?? '';
        return (
          form.get(name) ===
          (name === 'phone' || name === 'postal' ? latinDigits(saved) : saved)
        );
      });
    setSaving(true);
    setError('');
    try {
      const response = await fetch(
        address ? `/api/addresses/${address.id}` : '/api/addresses',
        {
          method: address ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            defaultOnly
              ? { isDefault }
              : {
                  ...Object.fromEntries(form),
                  country: address?.country ?? 'IR',
                  isDefault,
                }
          ),
        }
      );
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(
          response.status === 409
            ? t('addressLocked')
            : typeof data?.error === 'string' &&
                data.error.startsWith('Maximum of ')
              ? t('addressLimit')
              : t('addressSaveFailed')
        );
        return;
      }
      onSave(await response.json());
    } catch {
      setError(t('addressNetworkError'));
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <h3 className="font-bold">
        {address ? t('editAddress') : t('addNewAddress')}
      </h3>
      <fieldset
        disabled={saving}
        className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2"
      >
        {fields.map(([name, label, autoComplete]) => (
          <div
            key={name}
            className={
              name === 'line1' || name === 'line2'
                ? 'min-w-0 sm:col-span-2'
                : 'min-w-0'
            }
          >
            <label
              htmlFor={name}
              className="mb-1 block text-caption font-semibold"
            >
              {t(label)}
            </label>
            <Input
              id={name}
              name={name}
              autoComplete={autoComplete}
              className="min-w-0"
              type={name === 'phone' ? 'tel' : 'text'}
              dir={name === 'phone' || name === 'postal' ? 'ltr' : undefined}
              inputMode={
                name === 'phone'
                  ? 'tel'
                  : name === 'postal'
                    ? 'numeric'
                    : 'text'
              }
              required={name !== 'line2' && name !== 'postal'}
              defaultValue={
                name === 'phone' || name === 'postal'
                  ? displayDigits(address?.[name] ?? '', locale)
                  : (address?.[name] ?? '')
              }
            />
          </div>
        ))}
        <label className="flex min-h-control cursor-pointer items-center gap-3 sm:col-span-2">
          <input
            className="size-5 shrink-0 accent-primary"
            type="checkbox"
            name="isDefault"
            defaultChecked={address?.isDefault}
          />
          {t('setAsDefault')}
        </label>
      </fieldset>
      {error && <Notice>{error}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={saving}>
          {saving
            ? t('savingAddress')
            : address
              ? t('updateAddress')
              : t('addAddress')}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={onCancel}
          >
            {common('cancel')}
          </Button>
        )}
      </div>
    </form>
  );
}
