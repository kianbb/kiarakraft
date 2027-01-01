import { getTranslations } from 'next-intl/server';
import { contentLang } from '@/lib/persian-text';
import { factNames, productFacts, type FactRow } from '@/lib/product-fields';

export async function ProductFacts({
  attributes,
  locale,
  heading: Heading = 'h2',
}: {
  attributes: FactRow[];
  locale: string;
  heading?: 'h2' | 'h3';
}) {
  const facts = productFacts(attributes);
  if (!Object.keys(facts).length) return null;
  const t = await getTranslations({ locale, namespace: 'productFacts' });

  return (
    <div className="min-w-0 wrap-anywhere">
      <Heading className="mb-2 text-intro font-bold">{t('heading')}</Heading>
      <dl className="divide-y border-y">
        {factNames.map(name => {
          const value = facts[name];
          return value ? (
            <div key={name} className="flex flex-wrap gap-x-4 gap-y-1 py-2">
              <dt className="basis-36 font-semibold">{t(name)}</dt>
              <dd
                className="min-w-0 grow basis-48 text-start whitespace-pre-line"
                dir="auto"
                lang={contentLang(value, locale)}
              >
                {value}
              </dd>
            </div>
          ) : null;
        })}
      </dl>
    </div>
  );
}
