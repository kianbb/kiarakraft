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

export default function RecoveryForm({ token }: { token?: string | null }) {
  const locale = useLocale();
  const t = useTranslations('auth');
  const reset = token !== undefined;
  const title = reset ? 'resetPassword' : 'forgotPassword';
  const form = useForm<AccountValues>({ shouldFocusError: false });
  const [check, setCheck] = useState(
    reset ? (token ? 'checking' : 'invalidTokenDescription') : 'ready'
  );
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [email, setEmail] = useState('');

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function validate(token: string) {
      try {
        const response = await fetch(
          '/api/auth/reset-password?' + new URLSearchParams({ token }),
          { signal, redirect: 'error', cache: 'no-store' }
        );
        if (response.status === 429) return setCheck('tooManyAttempts');
        const result = await response.json();
        if (signal.aborted) return;
        if (response.ok && result.valid === true) {
          setEmail(result.email);
          setCheck('ready');
        } else
          setCheck(
            response.status === 400 ? 'invalidTokenDescription' : 'checkFailed'
          );
      } catch {
        if (!signal.aborted) setCheck('checkFailed');
      }
    }
    void validate(token);
    return () => controller.abort();
  }, [token]);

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
            reset ? { token, password, confirmPassword } : { email, locale }
          ),
        }
      );
      if (response.status === 429) return setError(t('tooManyAttempts'));
      const result = await response.json();
      if (response.ok && result.success === true) return setDone(true);
      if (response.status === 400) {
        if (result.valid === false) return setCheck('invalidTokenDescription');
        if (!reset)
          return form.setError('email', { message: t('invalidEmail') });
      }
      setError(t('requestFailed'));
    } catch {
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
          error={error}
          submit={t(reset ? 'resetPassword' : 'sendResetLink')}
          pending={t(reset ? 'resetting' : 'sending')}
        >
          {reset ? (
            <>
              <p>
                {t('resetPasswordFor')} <bdi dir="ltr">{email}</bdi>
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
          {t('backToLogin')}
        </Link>
      </p>
    </AccountPage>
  );
}
