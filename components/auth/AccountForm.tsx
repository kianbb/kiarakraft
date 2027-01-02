'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import {
  useFormState,
  type UseFormReturn,
  type UseFormRegisterReturn,
} from 'react-hook-form';
import { isValidFormEmail } from '@/lib/valid-email';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/Notice';
import { useHydrated } from '@/lib/use-hydrated';
import { failedPasswordRules, passwordRules } from '@/lib/password-rules';

export type AccountValues = {
  inviteCode?: string;
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
  role: 'BUYER' | 'SELLER';
  shopName: string;
  displayName: string;
  region: string;
  bio: string;
};

type Form = UseFormReturn<AccountValues>;

export const accountLink =
  'font-semibold text-primary underline underline-offset-4 hover:text-primary-hover';

export function AccountPage({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-page px-gutter py-8 text-reading wrap-anywhere lg:py-14">
      <div className="mx-auto max-w-md space-y-6">
        <h1 className="text-display font-extrabold">{title}</h1>
        {children}
      </div>
    </div>
  );
}

export function AccountForm({
  form,
  onSubmit,
  children,
  error,
  submit,
  pending,
}: {
  form: Form;
  onSubmit: (values: AccountValues) => Promise<void>;
  children: ReactNode;
  error: ReactNode;
  submit: string;
  pending: string;
}) {
  const hydrated = useHydrated();
  const element = useRef<HTMLFormElement>(null);
  const { isSubmitting, submitCount } = useFormState({ control: form.control });
  // Conditional fields can register out of document order.
  useEffect(() => {
    if (submitCount)
      element.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [submitCount]);
  const disabled = !hydrated || isSubmitting;
  return (
    <form
      ref={element}
      method="post"
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
    >
      <fieldset disabled={!hydrated} className="min-w-0 space-y-5">
        {children}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" className="w-full" disabled={disabled}>
          {isSubmitting ? pending : submit}
        </Button>
      </fieldset>
    </form>
  );
}

export function Field({
  label,
  field,
  error,
  type = 'text',
  autoComplete,
  help,
  optional = false,
  readOnly,
}: {
  label: string;
  field: UseFormRegisterReturn;
  error?: string;
  type?: string;
  autoComplete?: string;
  help?: string;
  optional?: boolean;
  readOnly?: boolean;
}) {
  const id = field.name;
  const props = {
    ...field,
    id,
    autoComplete,
    required: !optional,
    readOnly,
    'aria-invalid': !!error,
    'aria-describedby':
      [error && id + '-error', help].filter(Boolean).join(' ') || undefined,
  };
  return (
    <div className="space-y-1">
      <label className="block font-semibold" htmlFor={id}>
        {label}
      </label>
      {id === 'bio' ? (
        <textarea
          {...props}
          rows={4}
          dir="auto"
          className="block w-full rounded-control border border-input bg-background px-3 py-2 aria-invalid:border-destructive"
        />
      ) : (
        <Input
          {...props}
          type={type}
          autoCapitalize={
            type === 'email' || id === 'inviteCode' ? 'none' : undefined
          }
          spellCheck={
            type === 'email' || id === 'inviteCode' ? false : undefined
          }
          dir={
            type === 'email' || autoComplete?.endsWith('password')
              ? 'ltr'
              : 'auto'
          }
        />
      )}
      {error && (
        <p
          id={id + '-error'}
          role="alert"
          className="text-caption text-destructive"
        >
          {error}
        </p>
      )}
    </div>
  );
}

export function EmailField({ form }: { form: Form }) {
  const t = useTranslations('auth');
  const { errors } = useFormState({ control: form.control });
  return (
    <Field
      label={t('email')}
      type="email"
      autoComplete="email"
      field={form.register('email', {
        setValueAs: (value: string) => value.trim(),
        validate: value => isValidFormEmail(value) || t('invalidEmail'),
      })}
      error={errors.email?.message}
    />
  );
}

export function PasswordFields({
  form,
  mode,
}: {
  form: Form;
  mode: 'login' | 'register' | 'reset';
}) {
  const t = useTranslations('auth');
  const [shown, setShown] = useState(false);
  const fresh = mode !== 'login';
  const type = shown ? 'text' : 'password';
  const { errors } = useFormState({ control: form.control });
  return (
    <div className="space-y-3">
      <Field
        label={t(mode === 'reset' ? 'newPassword' : 'password')}
        type={type}
        autoComplete={fresh ? 'new-password' : 'current-password'}
        field={form.register('password', {
          required: t('passwordRequired'),
          validate: value => {
            const first = fresh && failedPasswordRules(value)[0];
            return first ? t(first.key) : true;
          },
        })}
        error={errors.password?.message}
        help={fresh ? 'password-rules' : undefined}
      />
      {fresh && (
        <>
          <ul
            id="password-rules"
            role="list"
            className="list-disc ps-5 text-caption text-muted-foreground"
          >
            {passwordRules
              .filter(rule => rule.key !== 'passwordBytes')
              .map(rule => (
                <li key={rule.key}>{t(rule.key)}</li>
              ))}
          </ul>
          <Field
            label={t(
              mode === 'reset' ? 'confirmNewPassword' : 'confirmPassword'
            )}
            type={type}
            autoComplete="new-password"
            field={form.register('confirmPassword', {
              validate: (value, values) =>
                value === values.password || t('passwordsNotMatch'),
            })}
            error={errors.confirmPassword?.message}
          />
        </>
      )}
      <label className="flex min-h-control cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          className="size-6 shrink-0 accent-primary"
          checked={shown}
          onChange={event => setShown(event.target.checked)}
        />
        {t('showPassword')}
      </label>
    </div>
  );
}
