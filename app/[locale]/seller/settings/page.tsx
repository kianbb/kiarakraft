'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslations, useLocale } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowLeft, Settings, Save, Info } from 'lucide-react';
import { formatDate } from '@/lib/utils';

interface SellerProfileData {
  createdAt: string;
  sellerProfile: {
    handle: string;
    shopName: string;
    displayName: string;
    bio: string | null;
    avatarUrl: string | null;
    bannerUrl: string | null;
    phone: string | null;
    address: string | null;
    website: string | null;
  } | null;
}

const settingsSchema = z.object({
  handle: z
    .string()
    .regex(
      /^[a-z0-9-]{3,30}$/,
      'Handle must be 3-30 characters, lowercase letters, numbers, and hyphens only'
    )
    .optional(),
  shopName: z.string().min(1, 'Shop name is required').max(100),
  displayName: z.string().min(1, 'Display name is required').max(100),
  bio: z.string().max(500, 'Bio must be less than 500 characters').optional(),
  avatarUrl: z
    .string()
    .optional()
    .refine(
      val => !val || val === '' || /^https?:\/\/.+/.test(val),
      'Must be a valid URL'
    ),
  bannerUrl: z
    .string()
    .optional()
    .refine(
      val => !val || val === '' || /^https?:\/\/.+/.test(val),
      'Must be a valid URL'
    ),
  phone: z.string().optional(),
  address: z.string().optional(),
  website: z
    .string()
    .optional()
    .refine(
      val => !val || val === '' || /^https?:\/\/.+/.test(val),
      'Must be a valid URL'
    ),
});

type SettingsForm = z.infer<typeof settingsSchema>;

export default function SellerSettingsPage() {
  const locale = useLocale();
  const { data: session, status } = useSession();
  const router = useRouter();

  const t = useTranslations('seller');

  const [updating, setUpdating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<SellerProfileData | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<SettingsForm>({
    resolver: zodResolver(settingsSchema),
  });

  const fetchProfile = useCallback(
    (signal?: AbortSignal) => {
      return fetch('/api/seller/profile', { signal })
        .then(async response => {
          if (signal?.aborted) return;
          if (response.ok) {
            const profileData: SellerProfileData = await response.json();
            if (signal?.aborted) return;
            setProfile(profileData);

            const shop = profileData.sellerProfile;
            reset({
              handle: shop?.handle ?? '',
              shopName: shop?.shopName ?? '',
              displayName: shop?.displayName ?? '',
              bio: shop?.bio ?? '',
              avatarUrl: shop?.avatarUrl ?? '',
              bannerUrl: shop?.bannerUrl ?? '',
              phone: shop?.phone ?? '',
              address: shop?.address ?? '',
              website: shop?.website ?? '',
            });
          }
        })
        .catch(error => {
          if (signal?.aborted) return;
          console.error('Error fetching profile:', error);
        })
        .finally(() => {
          if (!signal?.aborted) setLoading(false);
        });
    },
    [reset]
  );

  useEffect(() => {
    if (status === 'loading') return;

    if (!session) {
      router.push(`/${locale}/auth/login`);
      return;
    }

    if (session.user?.role !== 'SELLER') {
      router.push(`/${locale}/`);
      return;
    }

    const controller = new AbortController();
    void fetchProfile(controller.signal);
    return () => controller.abort();
  }, [session, status, router, fetchProfile, locale]);

  if (status === 'loading' || loading) {
    return (
      <div className="min-h-screen py-8">
        <div className="container mx-auto px-4">
          <div className="animate-pulse">
            <div className="bg-gray-200 h-8 rounded mb-8"></div>
            <div className="bg-gray-200 h-96 rounded"></div>
          </div>
        </div>
      </div>
    );
  }

  if (!session || session.user?.role !== 'SELLER' || !profile) {
    return null;
  }

  const onSubmit = async (data: SettingsForm) => {
    setUpdating(true);
    try {
      const response = await fetch('/api/seller/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...data,
          avatarUrl: data.avatarUrl?.trim() || null,
          bannerUrl: data.bannerUrl?.trim() || null,
          website: data.website?.trim() || null,
        }),
      });

      if (response.ok) {
        const updatedProfile = await response.json();
        setProfile(updatedProfile);
        alert(t('profileUpdated'));
      } else {
        alert(t('errorUpdatingProfile'));
      }
    } catch (error) {
      console.error('Error updating profile:', error);
      alert(t('errorUpdatingProfile'));
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="min-h-screen py-8">
      <div className="container mx-auto px-4 max-w-4xl">
        <div className="mb-8">
          <Link
            href={`/${locale}/seller`}
            className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground mb-4"
          >
            <ArrowLeft className="h-4 w-4" />
            {t('backToDashboard')}
          </Link>

          <div className="flex items-center gap-3">
            <Settings className="h-8 w-8 text-primary" />
            <div>
              <h1 className="text-3xl font-bold">{t('shopSettings')}</h1>
              <p className="text-muted-foreground">
                {t('manageYourStorefront')}
              </p>
            </div>
          </div>
        </div>

        {/* V3-S1 Preview Notice */}
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-8">
          <div className="flex items-start gap-3">
            <Info className="h-5 w-5 text-blue-600 mt-0.5" />
            <div>
              <h3 className="font-medium text-blue-900">
                V3-S1 Foundation Preview
              </h3>
              <p className="text-sm text-blue-700 mt-1">
                This is the foundation for V3-S1 Seller Storefronts. The full
                implementation with public shop pages will be available after
                database migration includes: shop handles, banner images, and
                public storefront URLs.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-8">
          {/* Shop Identity */}
          <div className="bg-white rounded-lg border p-6">
            <h2 className="text-xl font-semibold mb-4">{t('shopIdentity')}</h2>
            <div className="space-y-4">
              {/* Handle - V3-S1 Feature */}
              <div>
                <Label htmlFor="handle">Shop Handle (V3-S1) 🆕</Label>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-gray-500">
                    kiarakraft.com/shop/
                  </span>
                  <Input
                    id="handle"
                    {...register('handle')}
                    placeholder="your-shop-name"
                    className="flex-1"
                  />
                </div>
                {errors.handle && (
                  <p className="text-sm text-destructive mt-1">
                    {errors.handle.message}
                  </p>
                )}
                <p className="text-sm text-gray-500 mt-1">
                  Your unique shop URL. Once set, customers can visit
                  kiarakraft.com/shop/your-handle
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="shopName">{t('shopName')}</Label>
                  <Input
                    id="shopName"
                    {...register('shopName')}
                    placeholder="My Artisan Shop"
                  />
                  {errors.shopName && (
                    <p className="text-sm text-destructive mt-1">
                      {errors.shopName.message}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="displayName">{t('displayName')}</Label>
                  <Input
                    id="displayName"
                    {...register('displayName')}
                    placeholder="John Doe"
                  />
                  {errors.displayName && (
                    <p className="text-sm text-destructive mt-1">
                      {errors.displayName.message}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <Label htmlFor="bio">{t('bio')}</Label>
                <textarea
                  id="bio"
                  {...register('bio')}
                  placeholder={t('bioPlaceholder')}
                  className="w-full min-h-[120px] px-3 py-2 border border-input rounded-md resize-none"
                  maxLength={500}
                />
                {errors.bio && (
                  <p className="text-sm text-destructive mt-1">
                    {errors.bio.message}
                  </p>
                )}
                <p className="text-sm text-gray-500 mt-1">
                  This will be displayed on your public shop page (coming in
                  V3-S1)
                </p>
              </div>
            </div>
          </div>

          {/* Visual Branding */}
          <div className="bg-white rounded-lg border p-6">
            <h2 className="text-xl font-semibold mb-4">
              {t('visualBranding')}
            </h2>
            <div className="space-y-4">
              <div>
                <Label htmlFor="avatarUrl">{t('profileImage')}</Label>
                <Input
                  id="avatarUrl"
                  {...register('avatarUrl')}
                  placeholder="https://example.com/avatar.jpg"
                  type="url"
                />
                {errors.avatarUrl && (
                  <p className="text-sm text-destructive mt-1">
                    {errors.avatarUrl.message}
                  </p>
                )}
                <p className="text-sm text-gray-500 mt-1">
                  Profile image for your shop. Recommended size: 200x200px
                </p>
              </div>

              {/* Banner URL - V3-S1 Feature */}
              <div>
                <Label htmlFor="bannerUrl">Shop Banner (V3-S1) 🆕</Label>
                <Input
                  id="bannerUrl"
                  {...register('bannerUrl')}
                  placeholder="https://example.com/banner.jpg"
                  type="url"
                />
                {errors.bannerUrl && (
                  <p className="text-sm text-destructive mt-1">
                    {errors.bannerUrl.message}
                  </p>
                )}
                <p className="text-sm text-gray-500 mt-1">
                  Header banner for your shop page. Recommended size: 1200x400px
                </p>
              </div>

              <div className="bg-green-50 rounded-lg p-4 border border-green-200">
                <h3 className="font-medium text-green-700 mb-2">
                  ✅ V3-S1 Features Now Available:
                </h3>
                <ul className="text-sm text-green-600 space-y-1">
                  <li>• ✅ Shop banner images (above)</li>
                  <li>• ✅ Custom shop handles (above)</li>
                  <li>• ✅ Public storefront pages (/shop/your-handle)</li>
                </ul>
                <p className="text-sm text-green-600 mt-2">
                  Your shop is now accessible at:{' '}
                  <code className="bg-green-100 px-1 rounded">
                    kiarakraft.com/shop/
                    {profile.sellerProfile?.handle || 'your-handle'}
                  </code>
                </p>
              </div>
            </div>
          </div>

          {/* Contact Information */}
          <div className="bg-white rounded-lg border p-6">
            <h2 className="text-xl font-semibold mb-4">{t('contactInfo')}</h2>
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="phone">{t('phone')}</Label>
                  <Input
                    id="phone"
                    {...register('phone')}
                    placeholder="+98 912 345 6789"
                  />
                  {errors.phone && (
                    <p className="text-sm text-destructive mt-1">
                      {errors.phone.message}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="website">{t('website')}</Label>
                  <Input
                    id="website"
                    {...register('website')}
                    placeholder="https://example.com"
                  />
                  {errors.website && (
                    <p className="text-sm text-destructive mt-1">
                      {errors.website.message}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <Label htmlFor="address">{t('address')}</Label>
                <Input
                  id="address"
                  {...register('address')}
                  placeholder={t('addressPlaceholder')}
                />
                {errors.address && (
                  <p className="text-sm text-destructive mt-1">
                    {errors.address.message}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Account Info */}
          <div className="bg-white rounded-lg border p-6">
            <h3 className="font-semibold mb-4">{t('accountInfo')}</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 bg-gray-50 rounded-lg">
                <div className="text-sm text-muted-foreground">
                  {t('email')}
                </div>
                <div className="font-medium">{session.user?.email}</div>
              </div>
              <div className="p-4 bg-gray-50 rounded-lg">
                <div className="text-sm text-muted-foreground">
                  {t('memberSince')}
                </div>
                <div className="font-medium">
                  {formatDate(profile.createdAt)}
                </div>
              </div>
            </div>
          </div>

          {/* Form Actions */}
          <div className="flex gap-4 pt-6 border-t">
            <Link href={`/${locale}/seller`} className="flex-1">
              <Button variant="outline" className="w-full">
                {t('cancel')}
              </Button>
            </Link>
            <Button type="submit" disabled={updating} className="flex-1">
              <Save className="h-4 w-4 mr-2" />
              {updating ? t('updating') : t('saveSettings')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
