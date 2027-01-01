'use client';

import { useState, useEffect, Suspense } from 'react';
import { useTranslations } from 'next-intl';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Shield,
  Eye,
  EyeOff,
  CheckCircle,
  XCircle,
  ArrowLeft,
} from 'lucide-react';
import { toast } from 'sonner';

const resetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long')
      .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
      .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
      .regex(/[0-9]/, 'Password must contain at least one number')
      .refine(
        password => {
          // Check for common patterns
          const commonPatterns = [
            /(..)\1{2,}/, // 3+ repeated characters
            /123456|654321|qwerty|password|admin/i, // Common sequences
          ];
          return !commonPatterns.some(pattern => pattern.test(password));
        },
        {
          message: 'Password contains common patterns that are not secure',
        }
      ),
    confirmPassword: z.string().min(1, 'Password confirmation is required'),
  })
  .refine(data => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ['confirmPassword'],
  });

type ResetPasswordForm = z.infer<typeof resetPasswordSchema>;

interface TokenValidationResult {
  valid: boolean;
  email?: string;
  expiresAt?: string;
  error?: string;
}

function ResetPasswordContent() {
  const token = useSearchParams().get('token');
  return <ResetPasswordFormContent key={token} token={token} />;
}

function ResetPasswordFormContent({ token }: { token: string | null }) {
  const [tokenValid, setTokenValid] = useState<boolean | null>(
    token ? null : false
  );
  const [userEmail, setUserEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);

  const t = useTranslations('auth');
  const params = useParams();
  const router = useRouter();
  const locale = params.locale as string;

  const {
    register,
    handleSubmit,
    formState: { errors },
    control,
  } = useForm<ResetPasswordForm>({
    resolver: zodResolver(resetPasswordSchema),
  });

  const password = useWatch({ control, name: 'password', defaultValue: '' });

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const { signal } = controller;
    void fetch(`/api/auth/reset-password?token=${encodeURIComponent(token)}`, {
      signal,
    })
      .then(async response => {
        const result: TokenValidationResult = await response.json();
        if (signal.aborted) return;
        if (result.valid) {
          setTokenValid(true);
          setUserEmail(result.email || '');
        } else {
          setTokenValid(false);
          toast.error(result.error || 'Invalid or expired reset token');
        }
      })
      .catch(() => {
        if (signal.aborted) return;
        console.error('Token validation error');
        setTokenValid(false);
        toast.error('Error validating reset token');
      });

    return () => controller.abort();
  }, [token]);

  const onSubmit = async (data: ResetPasswordForm) => {
    if (!token) {
      toast.error('Reset token is missing');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          token,
          password: data.password,
          confirmPassword: data.confirmPassword,
        }),
      });

      const result = await response.json();

      if (response.ok) {
        setResetSuccess(true);
        toast.success(result.message);
      } else {
        toast.error(result.error || 'An error occurred. Please try again.');
      }
    } catch {
      console.error('Reset password error');
      toast.error('Network error. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleBackToLogin = () => {
    router.push(`/${locale}/auth/login`);
  };

  // Loading state while validating token
  if (tokenValid === null) {
    return (
      <div className="min-h-screen flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-md w-full space-y-8">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
            <p className="mt-4 text-sm text-gray-600">{t('validatingToken')}</p>
          </div>
        </div>
      </div>
    );
  }

  // Invalid token state
  if (tokenValid === false) {
    return (
      <div className="min-h-screen flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-md w-full space-y-8">
          <div className="text-center">
            <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-red-100">
              <XCircle className="h-8 w-8 text-red-600" />
            </div>
            <h2 className="mt-6 text-3xl font-bold text-gray-900">
              {t('invalidToken')}
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              {t('invalidTokenDescription')}
            </p>
          </div>

          <div className="space-y-4">
            <Button
              type="button"
              className="w-full"
              onClick={() => router.push(`/${locale}/forgot-password`)}
            >
              {t('requestNewResetLink')}
            </Button>

            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={handleBackToLogin}
            >
              <ArrowLeft className="h-4 w-4 me-2 rtl:rotate-180" />
              {t('backToLogin')}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // Success state
  if (resetSuccess) {
    return (
      <div className="min-h-screen flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-md w-full space-y-8">
          <div className="text-center">
            <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-green-100">
              <CheckCircle className="h-8 w-8 text-green-600" />
            </div>
            <h2 className="mt-6 text-3xl font-bold text-gray-900">
              {t('passwordResetSuccess')}
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              {t('passwordResetSuccessDescription')}
            </p>
          </div>

          <Button type="button" className="w-full" onClick={handleBackToLogin}>
            {t('signInNow')}
          </Button>
        </div>
      </div>
    );
  }

  // Reset password form
  return (
    <div className="min-h-screen flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-8">
        <div className="text-center">
          <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-blue-100">
            <Shield className="h-8 w-8 text-blue-600" />
          </div>
          <h2 className="mt-6 text-3xl font-bold text-gray-900">
            {t('resetPassword')}
          </h2>
          <p className="mt-2 text-sm text-gray-600">
            {t('resetPasswordFor')} <strong>{userEmail}</strong>
          </p>
        </div>

        <form className="mt-8 space-y-6" onSubmit={handleSubmit(onSubmit)}>
          <div className="space-y-4">
            <div>
              <Label htmlFor="password">{t('newPassword')}</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  className={`pr-10 ${errors.password ? 'border-red-500' : ''}`}
                  placeholder={t('enterNewPassword')}
                  {...register('password')}
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 pr-3 flex items-center"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4 text-gray-400" />
                  ) : (
                    <Eye className="h-4 w-4 text-gray-400" />
                  )}
                </button>
              </div>
              {errors.password && (
                <p className="mt-1 text-sm text-red-600">
                  {errors.password.message}
                </p>
              )}

              {/* Password requirements indicator */}
              {password && (
                <div className="mt-2 text-xs text-gray-600 space-y-1">
                  <p className="font-medium">{t('passwordRequirements')}:</p>
                  <div className="space-y-0.5">
                    <div
                      className={`flex items-center ${password.length >= 8 ? 'text-green-600' : 'text-red-500'}`}
                    >
                      <span className="mr-1">
                        {password.length >= 8 ? '✓' : '✗'}
                      </span>
                      {t('passwordMin8')}
                    </div>
                    <div
                      className={`flex items-center ${/[a-z]/.test(password) ? 'text-green-600' : 'text-red-500'}`}
                    >
                      <span className="mr-1">
                        {/[a-z]/.test(password) ? '✓' : '✗'}
                      </span>
                      {t('passwordLowercase')}
                    </div>
                    <div
                      className={`flex items-center ${/[A-Z]/.test(password) ? 'text-green-600' : 'text-red-500'}`}
                    >
                      <span className="mr-1">
                        {/[A-Z]/.test(password) ? '✓' : '✗'}
                      </span>
                      {t('passwordUppercase')}
                    </div>
                    <div
                      className={`flex items-center ${/[0-9]/.test(password) ? 'text-green-600' : 'text-red-500'}`}
                    >
                      <span className="mr-1">
                        {/[0-9]/.test(password) ? '✓' : '✗'}
                      </span>
                      {t('passwordNumber')}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div>
              <Label htmlFor="confirmPassword">{t('confirmPassword')}</Label>
              <div className="relative">
                <Input
                  id="confirmPassword"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  className={`pr-10 ${errors.confirmPassword ? 'border-red-500' : ''}`}
                  placeholder={t('confirmNewPassword')}
                  {...register('confirmPassword')}
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 pr-3 flex items-center"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-4 w-4 text-gray-400" />
                  ) : (
                    <Eye className="h-4 w-4 text-gray-400" />
                  )}
                </button>
              </div>
              {errors.confirmPassword && (
                <p className="mt-1 text-sm text-red-600">
                  {errors.confirmPassword.message}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <Button type="submit" disabled={loading} className="w-full">
              {loading ? t('resetting') : t('resetPassword')}
            </Button>

            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={handleBackToLogin}
            >
              <ArrowLeft className="h-4 w-4 me-2 rtl:rotate-180" />
              {t('backToLogin')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}
