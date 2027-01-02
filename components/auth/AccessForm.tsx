'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { getCsrfToken, getSession } from 'next-auth/react';
import { useLocale, useTranslations } from 'next-intl';
import { useForm, useFormState, useWatch } from 'react-hook-form';
import { useHydrated } from '@/lib/use-hydrated';
import { returnPath } from '@/lib/return-path';
import {
  AccountPage,
  AccountForm,
  EmailField,
  Field,
  PasswordFields,
  accountLink,
  type AccountValues,
} from './AccountForm';

// Use the same credentials POST as Auth.js. Its signIn helper navigates away
// on a failed provider lookup even with redirect:false, losing the form.
async function signIn(
  email: string,
  password: string,
  locale: string,
  destination: string | null
) {
  const csrfToken = await getCsrfToken();
  if (!csrfToken) return 'connectionFailed';
  const response = await fetch('/api/auth/callback/credentials', {
    method: 'POST',
    redirect: 'error',
    headers: { 'X-Auth-Return-Redirect': '1' },
    body: new URLSearchParams({
      csrfToken,
      email,
      password,
      callbackUrl: `/${locale}`,
    }),
  });
  if (response.status === 429) return 'tooManyAttempts';
  if (response.status >= 500) return 'connectionFailed';
  const { url } = await response.json();
  const params = new URL(url).searchParams;
  if (params.get('error') === 'CredentialsSignin')
    return params.get('code') === 'rate_limited'
      ? 'tooManyAttempts'
      : 'invalidCredentials';
  if (!response.ok || params.has('error')) return 'loginFailed';
  // The credentials POST succeeded. Session data only refines the default destination.
  const session = await getSession().catch(() => null);
  const seller =
    session?.user?.role === 'SELLER' &&
    session.user.email?.toLowerCase() === email.toLowerCase();
  window.location.assign(destination ?? `/${locale}${seller ? '/seller' : ''}`);
}

export default function AccessForm({
  mode,
  seller,
  registration = 'open',
  registered,
  cartLogin,
  callbackUrl,
}: {
  mode: 'register' | 'login';
  seller?: boolean;
  registration?: 'open' | 'invite' | 'closed';
  registered?: boolean;
  cartLogin?: boolean;
  callbackUrl?: string;
}) {
  const t = useTranslations('auth');
  const locale = useLocale();
  const registering = mode === 'register';
  const form = useForm<AccountValues>({
    shouldFocusError: false,
    defaultValues: { role: seller ? 'SELLER' : 'BUYER' },
  });
  const { register, setError, setValue } = form;
  useEffect(() => {
    if (registration !== 'invite') return;
    function readInvite() {
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      const invite = fragment.get('invite');
      if (invite === null) return;
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + window.location.search
      );
      setValue('inviteCode', invite);
    }
    readInvite();
    window.addEventListener('hashchange', readInvite);
    return () => window.removeEventListener('hashchange', readInvite);
  }, [registration, setValue]);
  const { errors } = useFormState({ control: form.control });
  const role = useWatch({ control: form.control, name: 'role' });
  const [created, setCreated] = useState(false);
  const [failure, setFailure] = useState('');
  const hydrated = useHydrated();
  const destination =
    hydrated && typeof callbackUrl === 'string'
      ? returnPath(callbackUrl, window.location.origin)
      : null;
  const query = destination
    ? '?' + new URLSearchParams({ callbackUrl: destination })
    : '';
  const login = `/${locale}/auth/login${query}`;

  async function onSubmit({
    inviteCode,
    email,
    password,
    name,
    role,
    shopName,
    displayName,
    region,
    bio,
  }: AccountValues) {
    setFailure('');
    if (registering) {
      try {
        const response = await fetch('/api/auth/register', {
          method: 'POST',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            inviteCode,
            name,
            email,
            password,
            role,
            ...(role === 'SELLER' && { shopName, displayName, region, bio }),
          }),
        });
        if (response.status === 429) return setFailure(t('tooManyAttempts'));
        const result = await response.json();
        if (!response.ok) {
          switch (result.code) {
            case 'REGISTRATION_CLOSED':
              return setFailure(t('registrationClosed'));
            case 'INVALID_INVITE':
              return setError('inviteCode', { message: t('invalidInvite') });
            case 'EMAIL_TAKEN':
            case 'INVALID_EMAIL':
              return setError('email', {
                message: t(
                  result.code === 'EMAIL_TAKEN' ? 'emailTaken' : 'invalidEmail'
                ),
              });
            case 'INVALID_PASSWORD':
              return setError('password', { message: t('invalidPassword') });
            case 'HUMAN_CHECK':
              return setFailure(t('humanCheck'));
            case 'INVALID_INPUT':
              return setFailure(t('invalidInput'));
            default:
              return setFailure(t('uncertain'));
          }
        }
        if (!result.user?.id) return setFailure(t('uncertain'));
      } catch {
        return setFailure(t('uncertain'));
      }
    }

    try {
      const error = await signIn(email, password, locale, destination);
      if (!error) return;
      if (!registering) return setFailure(t(error));
      if (error === 'invalidCredentials' || error === 'tooManyAttempts') {
        window.location.replace(login + (query ? '&' : '?') + 'registered=1');
        return;
      }
    } catch {
      if (!registering) return setFailure(t('connectionFailed'));
    }
    setCreated(true);
  }

  if (registration === 'closed')
    return (
      <AccountPage title={t(mode)}>
        <p>{t('registrationClosed')}</p>
        <Link className={accountLink} href={login}>
          {t('login')}
        </Link>
      </AccountPage>
    );

  if (created) {
    return (
      <AccountPage title={t(mode)}>
        <p
          role="status"
          tabIndex={-1}
          ref={node => node?.focus()}
          className="rounded-panel bg-success-surface p-4 text-success"
        >
          {t('accountReady')}
        </p>
        <Link className={accountLink} href={login}>
          {t('login')}
        </Link>
      </AccountPage>
    );
  }

  function textField(
    id: 'name' | 'shopName' | 'displayName' | 'region' | 'bio'
  ) {
    const optional = id === 'bio' || id === 'region';
    const limit = id === 'bio' ? 500 : 100;
    return (
      <Field
        label={t(id)}
        optional={optional}
        help={id === 'name' ? 'private' : 'public'}
        autoComplete={id === 'name' ? 'name' : 'off'}
        error={errors[id]?.message}
        field={register(id, {
          validate: value => {
            if (!optional && !value.trim()) return t(`${id}Required`);
            return value.trim().length <= limit || t('tooLong', { limit });
          },
        })}
      />
    );
  }

  return (
    <AccountPage title={t(mode)}>
      {cartLogin && <p>{t('cartLogin')}</p>}
      {registered && (
        <p
          role="status"
          className="rounded-panel bg-success-surface p-4 text-success"
        >
          {t('accountReady')}
        </p>
      )}
      <AccountForm
        form={form}
        onSubmit={onSubmit}
        submit={t(mode)}
        pending={t(registering ? 'creating' : 'signingIn')}
        error={
          failure && (
            <>
              {failure}{' '}
              {registering && (
                <Link className={accountLink} href={login}>
                  {t('login')}
                </Link>
              )}
            </>
          )
        }
      >
        {registering && (
          <>
            {registration === 'invite' && (
              <div className="space-y-1">
                <Field
                  label={t('inviteCode')}
                  help="invite-help"
                  autoComplete="off"
                  field={register('inviteCode', {
                    required: t('invalidInvite'),
                  })}
                  error={errors.inviteCode?.message}
                />
                <p
                  id="invite-help"
                  className="text-caption text-muted-foreground"
                >
                  {t('inviteHelp')}
                </p>
              </div>
            )}
            <fieldset className="min-w-0 space-y-2">
              <legend className="mb-2 font-semibold">{t('role')}</legend>
              {(['BUYER', 'SELLER'] as const).map(value => (
                <label
                  key={value}
                  className="flex min-h-control cursor-pointer items-center gap-3 rounded-control border border-input p-3 has-checked:border-primary has-checked:bg-muted has-checked:font-semibold"
                >
                  <input
                    type="radio"
                    {...register('role')}
                    value={value}
                    defaultChecked={value === (seller ? 'SELLER' : 'BUYER')}
                    className="size-6 shrink-0 accent-primary"
                  />
                  {t(value === 'BUYER' ? 'buyer' : 'seller')}
                </label>
              ))}
            </fieldset>
            <p id="private" className="text-caption text-muted-foreground">
              {t('private')}
            </p>
            {textField('name')}
          </>
        )}
        <EmailField form={form} />
        {registering && role === 'SELLER' && (
          <>
            <div className="space-y-1 border-t pt-5">
              <h2 className="text-section font-bold">{t('shop')}</h2>
              <p id="public" className="text-caption text-muted-foreground">
                {t('public')}
              </p>
            </div>
            {textField('shopName')}
            {textField('displayName')}
            {textField('region')}
            {textField('bio')}
          </>
        )}
        <PasswordFields form={form} mode={mode} />
        {!registering && (
          <p>
            <Link className={accountLink} href={`/${locale}/forgot-password`}>
              {t('forgotPassword')}
            </Link>
          </p>
        )}
      </AccountForm>
      <p className="border-t pt-5">
        {t(registering ? 'alreadyHaveAccount' : 'dontHaveAccount')}{' '}
        <Link
          className={accountLink}
          href={registering ? login : `/${locale}/auth/register${query}`}
        >
          {t(registering ? 'login' : 'register')}
        </Link>
      </p>
    </AccountPage>
  );
}
