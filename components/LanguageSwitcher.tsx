'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { requestNavigation } from '@/components/useUnsavedChanges';

export default function LanguageSwitcher({
  onChange,
}: {
  onChange?: () => void;
}) {
  const locale = useLocale();
  const t = useTranslations('common');
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const switchLanguage = (newLocale: string) => {
    // Extract the path without the current locale prefix
    const pathSegments = pathname.split('/').filter(Boolean);

    // Remove the first segment if it's a locale
    if (pathSegments.length > 0 && ['fa', 'en'].includes(pathSegments[0])) {
      pathSegments.shift();
    }

    // Reconstruct the path with the new locale
    const newPath = `/${newLocale}${pathSegments.length > 0 ? '/' + pathSegments.join('/') : ''}`;

    // The router can still hold the original recovery URL after history was scrubbed.
    const queryString =
      pathSegments[0] === 'reset-password' ? '' : searchParams.toString();
    const fullPath = queryString ? `${newPath}?${queryString}` : newPath;

    requestNavigation(() => {
      router.push(fullPath);
      onChange?.();
    });
  };

  return (
    <select
      value={locale}
      onChange={e => switchLanguage(e.target.value)}
      className="min-h-control w-fit cursor-pointer rounded-control border border-input bg-background px-2 text-caption"
      aria-label={t('language')}
      title={t('language')}
    >
      <option value="fa" lang="fa">
        فارسی
      </option>
      <option value="en" lang="en">
        English
      </option>
    </select>
  );
}
