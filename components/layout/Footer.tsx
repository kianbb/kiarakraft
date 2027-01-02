import { useTranslations, useLocale, useFormatter } from 'next-intl';
import Link from 'next/link';
import Image from 'next/image';
import { Mail, Phone, MapPin } from 'lucide-react';

export default function Footer() {
  const locale = useLocale();
  const t = useTranslations('footer');
  const navigation = useTranslations('navigation');
  const format = useFormatter();
  const year = format.number(new Date().getFullYear(), { useGrouping: false });
  const tCategories = useTranslations('categories');

  const footerLinks = [
    {
      title: navigation('brand'),
      links: [
        { name: t('about'), href: `/${locale}/about` },
        { name: t('contact'), href: `/${locale}/contact` },
        { name: t('help'), href: `/${locale}/help` },
      ],
    },
    {
      title: t('legal'),
      links: [
        { name: t('terms'), href: `/${locale}/legal/terms` },
        { name: t('privacy'), href: `/${locale}/legal/privacy` },
        { name: t('refunds'), href: `/${locale}/legal/refunds` },
        { name: t('shipping'), href: `/${locale}/legal/shipping` },
      ],
    },
    {
      title: t('categories'),
      links: [
        {
          name: tCategories('ceramics'),
          href: `/${locale}/explore?category=ceramics`,
        },
        {
          name: tCategories('textiles'),
          href: `/${locale}/explore?category=textiles`,
        },
        {
          name: tCategories('jewelry'),
          href: `/${locale}/explore?category=jewelry`,
        },
        {
          name: tCategories('woodwork'),
          href: `/${locale}/explore?category=woodwork`,
        },
        {
          name: tCategories('painting'),
          href: `/${locale}/explore?category=painting`,
        },
      ],
    },
  ];

  return (
    <footer className="border-t border-border bg-muted text-[0.9375rem] text-muted-foreground">
      <div className="mx-auto max-w-page px-gutter pt-11 pb-7">
        <div className="grid grid-cols-pair gap-x-4 gap-y-7 lg:grid-cols-[1.6fr_1fr_1fr_1fr] lg:gap-x-7">
          <div className="min-w-0">
            <Link
              href={`/${locale}`}
              className="inline-flex min-h-control w-fit min-w-0 items-center gap-2.5 text-xl leading-tight font-extrabold text-foreground mb-2.5"
            >
              <Image
                src="/kk-logo.webp"
                alt=""
                width={36}
                height={36}
                unoptimized
                className="shrink-0 rounded-sm"
              />
              {navigation('brand')}
            </Link>
            <p className="mb-4 max-w-xs">{t('brandDescription')}</p>

            <ul className="space-y-2 text-caption">
              <li className="flex items-start gap-2">
                <Mail className="mt-1 size-4 shrink-0" aria-hidden="true" />
                <bdi className="[overflow-wrap:anywhere]">
                  info@
                  <wbr />
                  kiarakraft.com
                </bdi>
              </li>
              <li className="flex items-start gap-2">
                <Phone className="mt-1 size-4 shrink-0" aria-hidden="true" />
                <bdi dir="ltr">{t('phone')}</bdi>
              </li>
              <li className="flex items-start gap-2">
                <MapPin className="mt-1 size-4 shrink-0" aria-hidden="true" />
                <span>{t('address')}</span>
              </li>
            </ul>
          </div>

          {footerLinks.map(section => (
            <div key={section.title} className="min-w-0">
              <h3 className="mb-2 text-base font-semibold text-foreground">
                {section.title}
              </h3>
              <ul>
                {section.links.map(link => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="inline-flex min-h-control items-center py-1 transition-colors hover:text-primary hover:underline"
                    >
                      {link.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-7 border-t border-border pt-4 text-caption">
          <div className="flex flex-wrap justify-between gap-x-4 gap-y-2">
            <p>
              © {year} {navigation('brand')}. {t('allRightsReserved')}.
            </p>
            <p>{t('madeWith')}</p>
          </div>
          <p className="mt-2">{t('supportMessage')}</p>
        </div>
      </div>
    </footer>
  );
}
