'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { Notice } from '@/components/checkout/PurchasePage';
import {
  AccountPage,
  AccountForm,
  EmailField,
  PasswordFields,
  accountLink,
  type AccountValues,
} from './AccountForm';

// The early script in the locale layout saves the email link before hydration.
const resetKey = 'kk.resetToken';

function storedToken() {
  try {
    return sessionStorage.getItem(resetKey);
  } catch {
    return null;
  }
}

function clearToken(token: string) {
  try {
    // A response for an older link must not clear its replacement.
    if (storedToken() === token) sessionStorage.removeItem(resetKey);
  } catch {
    // Storage can be disabled even after the page loaded.
  }
}

export default function RecoveryForm({ token }: { token?: string | null }) {
  const locale = useLocale();
  const t = useTranslations('auth');
  const reset = token !== undefined;
  const title = reset ? 'resetPassword' : 'forgotPassword';
  const form = useForm<AccountValues>({ shouldFocusError: false });
  const [check, setCheck] = useState(reset ? 'checking' : 'ready');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [verified, setVerified] = useState<{ email: string; token: string }>();

  useEffect(() => {
    if (!reset) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function validate() {
      const active = token ?? storedToken();
      if (!active) return setCheck('invalidTokenDescription');
      try {
        const response = await fetch(
          '/api/auth/reset-password?' + new URLSearchParams({ token: active }),
          { signal, redirect: 'error', cache: 'no-store' }
        );
        if (signal.aborted) return;
        if (response.status === 429) return setCheck('tooManyAttempts');
        const result = await response.json();
        if (signal.aborted) return;
        if (response.ok && result.valid === true) {
          setVerified({ email: result.email, token: active });
          setCheck('ready');
        } else if (response.status === 400 && result.valid === false) {
          clearToken(active);
          setCheck('invalidTokenDescription');
        } else setCheck('checkFailed');
      } catch {
        if (!signal.aborted) setCheck('checkFailed');
      }
    }
    void validate();
    return () => controller.abort();
  }, [reset, token]);

  async function onSubmit({ email, password, confirmPassword }: AccountValues) {
    setError('');
    try {
      const response = await fetch(
        reset ? '/api/auth/reset-password' : '/api/auth/forgot-password',
        {
          method: 'POST',
          redirect: 'error',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            verified
              ? { token: verified.token, password, confirmPassword }
              : { email, locale }
          ),
        }
      );
      if (response.status === 429) return setError(t('tooManyAttempts'));
      if (verified && response.status >= 500) return setUncertain(true);
      const result = await response.json();
      if (response.ok && result.success === true) {
        if (verified) clearToken(verified.token);
        return setDone(true);
      }
      if (response.status === 400) {
        if (verified && result.valid === false) {
          clearToken(verified.token);
          return setCheck(
            uncertain ? 'resetMayHaveWorked' : 'invalidTokenDescription'
          );
        }
        if (!reset)
          return form.setError('email', { message: t('invalidEmail') });
      }
      if (verified && response.ok) return setUncertain(true);
      setError(t('requestFailed'));
    } catch {
      if (verified) return setUncertain(true);
      setError(t('connectionFailed'));
    }
  }

  return (
    <AccountPage title={t(title)}>
      {done ? (
        <p
          role="status"
          className="rounded-panel bg-success-surface p-4 text-success"
        >
          {t(reset ? 'passwordResetSuccess' : 'passwordResetEmailSent')}
        </p>
      ) : check === 'checking' ? (
        <p role="status">{t('validatingToken')}</p>
      ) : check !== 'ready' ? (
        <>
          <Notice>{t(check)}</Notice>
          <Link className={accountLink} href={`/${locale}/forgot-password`}>
            {t('requestNewResetLink')}
          </Link>
        </>
      ) : (
        <AccountForm
          form={form}
          onSubmit={onSubmit}
          error={
            uncertain ? (
              <>
                {t('resetUncertain')} {error}
              </>
            ) : (
              error
            )
          }
          submit={t(reset ? 'resetPassword' : 'sendResetLink')}
          pending={t(reset ? 'resetting' : 'sending')}
        >
          {verified ? (
            <>
              <p>
                {t('resetPasswordFor')} <bdi dir="ltr">{verified.email}</bdi>
              </p>
              <PasswordFields form={form} mode="reset" />
            </>
          ) : (
            <>
              <p>{t('forgotPasswordDescription')}</p>
              <EmailField form={form} />
            </>
          )}
        </AccountForm>
      )}
      <p>
        <Link className={accountLink} href={`/${locale}/auth/login`}>
          {t(uncertain && !done ? 'signInNewPassword' : 'backToLogin')}
        </Link>
      </p>
    </AccountPage>
  );
}
