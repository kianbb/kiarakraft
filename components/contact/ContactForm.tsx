'use client';

import { useRef, useState, type SubmitEvent } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { Field } from '@/components/auth/AccountForm';
import { Notice } from '@/components/checkout/PurchasePage';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/lib/use-hydrated';

type Message = { name: string; email: string; message: string };

export default function ContactForm() {
  const t = useTranslations('contact');
  const auth = useTranslations('auth');
  const hydrated = useHydrated();
  const lock = useRef(false);
  const [failure, setFailure] = useState('');
  const [sent, setSent] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<Message>();
  const invalid = {
    name: t('invalidName'),
    email: auth('invalidEmail'),
    message: t('invalidMessage'),
  };

  async function send(values: Message) {
    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
        signal: AbortSignal.timeout(30000),
      });
      if (response.status === 429) return setFailure(auth('tooManyAttempts'));
      const result = await response.json();
      if (response.ok && result?.ok === true) {
        const current = getValues();
        if (
          current.name === values.name &&
          current.email === values.email &&
          current.message === values.message
        )
          reset();
        setSent(true);
        return;
      }
      if (result?.error === 'INVALID_FIELDS' && Array.isArray(result.fields)) {
        let first = true;
        for (const key of ['name', 'email', 'message'] as const) {
          if (!result.fields.includes(key)) continue;
          setError(key, { message: invalid[key] }, { shouldFocus: first });
          first = false;
        }
        if (!first) return;
      }
      setFailure(t('errorMessage'));
    } catch {
      setFailure(t('noAnswer'));
    }
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setSent(false);
    setFailure('');
    try {
      await handleSubmit(send)(event);
    } finally {
      lock.current = false;
    }
  }

  return (
    <form
      method="post"
      noValidate
      onSubmit={submit}
      onChange={() => setSent(false)}
    >
      <fieldset disabled={!hydrated} className="min-w-0 space-y-5">
        <Field
          label={t('name')}
          autoComplete="name"
          field={register('name', {
            validate: value =>
              (!!value.trim() && value.length <= 100) || invalid.name,
          })}
          error={errors.name?.message}
        />
        <Field
          label={t('email')}
          type="email"
          autoComplete="email"
          field={register('email', {
            validate: value =>
              /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) || invalid.email,
          })}
          error={errors.email?.message}
        />
        <div className="space-y-1">
          <label className="block font-semibold" htmlFor="message">
            {t('message')}
          </label>
          <textarea
            {...register('message', {
              validate: value =>
                (!!value.trim() &&
                  value.length >= 10 &&
                  value.length <= 2000) ||
                invalid.message,
            })}
            id="message"
            dir="auto"
            required
            rows={6}
            aria-invalid={!!errors.message}
            aria-describedby={errors.message ? 'message-error' : undefined}
            className="block w-full rounded-control border border-input bg-background px-3 py-2 aria-invalid:border-destructive"
          />
          {errors.message && (
            <p
              role="alert"
              id="message-error"
              className="text-caption text-destructive"
            >
              {errors.message.message}
            </p>
          )}
        </div>
        {failure && <Notice>{failure}</Notice>}
        <Button
          type="submit"
          disabled={!hydrated || isSubmitting}
          className="w-full sm:w-auto"
        >
          {isSubmitting ? t('sending') : t('send')}
        </Button>
      </fieldset>
      <p role="status" className="font-semibold text-success mt-3">
        {sent && t('successMessage')}
      </p>
    </form>
  );
}
