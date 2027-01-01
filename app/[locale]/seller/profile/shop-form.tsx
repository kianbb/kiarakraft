'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Notice, summaryPanel } from '@/components/checkout/PurchasePage';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  shopChanges,
  shopFields,
  shopLimits,
  shopValues,
  type ShopField,
  type ShopValues,
} from '@/lib/shop-details';
import { useHydrated } from '@/lib/use-hydrated';
import { Picture, type PictureField } from './picture';

type Errors = Partial<Record<ShopField, string>>;
const pair = 'flex flex-wrap gap-5 [&>*]:grow [&>*]:basis-56';

export function ShopForm({
  initial,
  userId,
  email,
}: {
  initial: ShopValues;
  userId: string;
  email: string;
}) {
  const t = useTranslations('seller');
  const locale = useLocale();
  const ready = useHydrated();
  const [stored, setStored] = useState(initial);
  const [values, setValues] = useState(initial);
  const [editingHandle, setEditingHandle] = useState(false);
  const [pending, setPending] = useState({
    avatarUrl: false,
    bannerUrl: false,
  });
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const changed = shopFields.filter(field => values[field] !== stored[field]);
  const uploading = pending.avatarUrl || pending.bannerUrl;
  const dirty = uploading || changed.length > 0;
  const path = `/${locale}/shop/${encodeURIComponent(stored.handle)}`;

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function change(field: ShopField, value: string) {
    setValues(current => ({ ...current, [field]: value }));
    setErrors(current => ({ ...current, [field]: undefined }));
    setSaved(false);
    setMessage('');
  }

  function invalid(field: ShopField) {
    switch (field) {
      case 'avatarUrl':
      case 'bannerUrl':
        return t('invalidPhoto');
      case 'handle':
        return t('handleError', { max: shopLimits.handle });
      case 'website':
        return t('websiteError', { max: shopLimits.website });
      case 'phone':
        return t('phoneError', { max: shopLimits.phone });
      case 'name':
      case 'displayName':
      case 'shopName':
        return t('shopNameError', { max: shopLimits[field] });
      default:
        return t('tooLong', { max: shopLimits[field] });
    }
  }

  function showErrors(fields: unknown[], taken = false) {
    const next: Errors = {};
    const invalidFields = shopFields.filter(field => fields.includes(field));
    for (const field of invalidFields)
      next[field] = taken ? t('handleTaken') : invalid(field);
    setErrors(next);
    const first = invalidFields[0];
    if (first)
      requestAnimationFrame(() => document.getElementById(first)?.focus());
    else setMessage(t('productSaveFailed'));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || writing.current || uploading || !dirty) return;
    setMessage('');
    const patch = Object.fromEntries(
      changed.map(field => [
        field,
        (field === 'avatarUrl' || field === 'bannerUrl') && !values[field]
          ? null
          : values[field],
      ])
    );
    const parsed = shopChanges.safeParse(patch);
    if (!parsed.success)
      return showErrors(parsed.error.issues.map(issue => issue.path[0]));

    writing.current = true;
    setSaving(true);
    try {
      const response = await fetch('/api/seller/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedUserId: userId, ...parsed.data }),
      });
      if (response.status === 409) return showErrors(['handle'], true);
      if (response.status === 400)
        return showErrors((await response.json()).fields ?? []);
      if (!response.ok) {
        setMessage(
          t(
            response.status === 429
              ? 'tryLater'
              : [401, 403].includes(response.status)
                ? 'notAllowed'
                : 'productSaveFailed'
          )
        );
        return;
      }
      const result = await response.json();
      if (result.id !== userId || !result.sellerProfile) throw new Error();
      for (const field of changed) {
        const value =
          field === 'name' ? result.name : result.sellerProfile[field];
        if (value !== parsed.data[field]) throw new Error();
      }
      const current = shopValues(result);
      setStored(current);
      setValues(current);
      setEditingHandle(false);
      setErrors({});
      setSaved(true);
    } catch {
      setMessage(t('productSaveFailed'));
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  function field(key: keyof typeof shopLimits) {
    const props = {
      id: key,
      value: values[key],
      required: ['name', 'shopName', 'displayName', 'handle'].includes(key),
      disabled: saving,
      dir: ['phone', 'website', 'handle'].includes(key) ? 'ltr' : 'auto',
      'aria-invalid': !!errors[key],
      'aria-describedby':
        [key === 'handle' && 'handle-warning', errors[key] && key + '-error']
          .filter(Boolean)
          .join(' ') || undefined,
    };
    return (
      <div className="min-w-0 space-y-1">
        <label className="block font-semibold" htmlFor={key}>
          {t(
            key === 'name' ? 'fullName' : key === 'handle' ? 'newHandle' : key
          )}
        </label>
        {key === 'bio' || key === 'address' ? (
          <textarea
            {...props}
            rows={key === 'bio' ? 5 : 3}
            onChange={event => change(key, event.target.value)}
            className="block w-full rounded-control border border-input bg-background px-3 py-2 aria-invalid:border-destructive"
          />
        ) : (
          <Input
            {...props}
            type={key === 'phone' ? 'tel' : key === 'website' ? 'url' : 'text'}
            onChange={event => change(key, event.target.value)}
          />
        )}
        {errors[key] && (
          <p
            id={key + '-error'}
            className="text-caption font-semibold text-destructive"
          >
            {errors[key]}
          </p>
        )}
      </div>
    );
  }

  function picture(key: PictureField) {
    return (
      <Picture
        field={key}
        value={values[key]}
        userId={userId}
        disabled={saving || !ready}
        error={errors[key]}
        onChange={value => change(key, value)}
        onPending={active => {
          setPending(current => ({ ...current, [key]: active }));
          setSaved(false);
        }}
      />
    );
  }

  return (
    <form
      method="post"
      noValidate
      onSubmit={submit}
      className="grid grid-cols-1 gap-7"
    >
      <section className="min-w-0 space-y-5">
        <header>
          <h2 className="text-intro font-bold">{t('publicDetails')}</h2>
          <p className="text-muted-foreground">{t('buyersSee')}</p>
        </header>
        <div className={pair}>
          {picture('avatarUrl')}
          {picture('bannerUrl')}
        </div>
        <div className={pair}>
          {field('shopName')}
          {field('displayName')}
        </div>
        {field('bio')}
        <div className={pair}>
          {field('city')}
          {field('province')}
        </div>
        {field('website')}
        <div className="space-y-2">
          <h3 className="font-semibold">{t('shopHandle')}</h3>
          <a
            href={path}
            dir="ltr"
            className="block min-h-control text-primary underline underline-offset-4"
          >
            {ready ? window.location.origin : ''}
            {path}
          </a>
          {editingHandle && (
            <>
              <p
                id="handle-warning"
                className="rounded-control bg-warning-surface p-3 text-warning"
              >
                {t('handleWarning')}
              </p>
              {field('handle')}
            </>
          )}
          <Button
            type="button"
            variant="outline"
            className="max-w-full"
            disabled={saving}
            aria-expanded={editingHandle}
            onClick={() => {
              if (editingHandle) change('handle', stored.handle);
              else
                requestAnimationFrame(() =>
                  document.getElementById('handle')?.focus()
                );
              setEditingHandle(!editingHandle);
            }}
          >
            {t(editingHandle ? 'cancelHandle' : 'changeHandle')}
          </Button>
        </div>
      </section>
      <section className={summaryPanel}>
        <header>
          <h2 className="text-intro font-bold">{t('privateDetails')}</h2>
          <p className="text-muted-foreground">{t('onlyKiara')}</p>
        </header>
        <div className={pair}>
          {field('name')}
          {field('phone')}
        </div>
        {field('address')}
        <div className="space-y-1">
          <label htmlFor="email" className="block font-semibold">
            {t('email')}
          </label>
          <Input id="email" dir="ltr" value={email} readOnly />
        </div>
      </section>
      <div className="space-y-3">
        {message && <Notice>{message}</Notice>}
        <p role="status" className="font-semibold">
          {saved ? t('profileUpdated') : dirty && t('unsaved')}
        </p>
        <Button
          type="submit"
          className="w-full"
          disabled={!ready || !dirty || saving || uploading}
        >
          {t(saving ? 'saving' : 'updateProfile')}
        </Button>
      </div>
    </form>
  );
}
