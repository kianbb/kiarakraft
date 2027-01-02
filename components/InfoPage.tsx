import { publicContact } from '@/lib/public-contact';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';

export type PageProps = { params: Promise<{ locale: string }> };
type Topic =
  | 'credits'
  | 'about'
  | 'help'
  | 'contact'
  | 'terms'
  | 'privacy'
  | 'shipping'
  | 'refunds';

export async function pageText({ params }: PageProps, namespace: Topic) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace });
  return { locale, t };
}

export function pageMetadata(namespace: Topic) {
  return async (props: PageProps) => {
    const { t } = await pageText(props, namespace);
    return { title: t('title'), description: t('description') };
  };
}

export const infoLink =
  'font-semibold text-primary underline underline-offset-4 hover:text-primary-hover';

type Section = { id: string; title: string; body: ReactNode };

export function InfoPage({
  title,
  intro,
  contents,
  sections = [],
  numberClauses,
  children,
}: {
  title: string;
  intro: ReactNode;
  contents?: string;
  sections?: Section[];
  numberClauses?: Intl.NumberFormat;
  children?: ReactNode;
}) {
  return (
    <article className="mx-auto max-w-3xl space-y-8 px-gutter py-8 text-reading wrap-anywhere lg:space-y-10 lg:py-14">
      <header className="space-y-3">
        <h1 className="text-display font-extrabold">{title}</h1>
        <div className="space-y-2 text-intro text-muted-foreground">
          {intro}
        </div>
      </header>
      {contents && (
        <nav
          aria-label={contents}
          className="rounded-panel bg-muted p-5 sm:p-6"
        >
          <h2 className="mb-2 text-intro font-bold">{contents}</h2>
          <ul role="list" className="grid gap-x-6 sm:grid-cols-2">
            {sections.map(({ id, title }) => (
              <li key={id}>
                <a
                  className={
                    infoLink + ' inline-flex min-h-control items-center py-1'
                  }
                  href={'#' + id}
                >
                  {title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {sections.map(({ id, title, body }, index) => (
        <section key={id} className="space-y-4 border-t pt-6">
          <h2 id={id} tabIndex={-1} className="text-section font-bold">
            {numberClauses && id !== 'contact' && (
              <span>{numberClauses.format(index + 1)}. </span>
            )}
            {title}
          </h2>
          {body}
        </section>
      ))}
      {children}
    </article>
  );
}

export function Bullets({ items }: { items: string[] }) {
  return (
    <ul role="list" className="list-disc space-y-2 ps-6">
      {items.map(item => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

export function Definitions({
  items,
  labelLang,
}: {
  items: [string, ReactNode][];
  labelLang?: string;
}) {
  return (
    <dl className="space-y-3">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt lang={labelLang} className="font-semibold">
            {label}
          </dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function legalDates(
  locale: string,
  updated: string,
  lastUpdated: '2025-08-18' | '2027-01-02',
  effective?: string
) {
  const original = locale === 'fa' ? '۱۸ اوت ۲۰۲۵' : 'August 18, 2025';
  return (
    <p className="flex flex-wrap gap-x-6 text-caption">
      <span>
        {updated}{' '}
        <time dateTime={lastUpdated}>
          {lastUpdated === '2025-08-18'
            ? original
            : locale === 'fa'
              ? '۲ ژانویهٔ ۲۰۲۷'
              : 'January 2, 2027'}
        </time>
      </span>
      {effective && (
        <span>
          {effective} <time dateTime="2025-08-18">{original}</time>
        </span>
      )}
    </p>
  );
}

export function LegalContact({
  locale,
  link,
  emailLabel,
  phoneLabel,
  details,
}: {
  locale: string;
  link: string;
  emailLabel: string;
  phoneLabel: string;
  details: [string, ReactNode][];
}) {
  const { email, phone } = publicContact();
  const items: [string, ReactNode][] = [];
  if (email) items.push([emailLabel, <bdi key="email">{email}</bdi>]);
  if (phone)
    items.push([
      phoneLabel,
      <bdi key="phone" dir="ltr">
        {phone}
      </bdi>,
    ]);
  return (
    <>
      {!email && (
        <Link className={infoLink} href={`/${locale}/contact`}>
          {link}
        </Link>
      )}
      {!!items.length && <Definitions items={[...items, ...details]} />}
    </>
  );
}
