'use client';

import { useUnsavedChanges } from '@/components/useUnsavedChanges';
import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Notice } from '@/components/checkout/PurchasePage';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  factNames,
  type ProductFacts,
  isListingText,
  parseProductNumber,
  parseTags,
  PRODUCT_INPUT_LIMITS as limits,
} from '@/lib/product-fields';
import { useHydrated } from '@/lib/use-hydrated';
import { formatPrice } from '@/lib/utils';
import { ProductPhotos, usePhotos, type Photo } from './product-photos';
import { ListingDraft, type DraftReview } from './listing-draft';

const labels = {
  title: 'productTitle',
  description: 'productDescription',
  category: 'category',
  price: 'productPrice',
  stock: 'productStock',
  tags: 'productTags',
} as const;
const fields = [
  'title',
  'description',
  'category',
  ...factNames,
  'price',
  'stock',
  'tags',
] as const;
type Field = (typeof fields)[number];
type Values = Record<keyof typeof labels, string> & ProductFacts;
type Errors = Partial<Record<Field | 'images', string>>;

function isBaseField(name: Field): name is keyof typeof labels {
  return Object.hasOwn(labels, name);
}

export function ProductForm({
  id,
  userId,
  commaTags,
  approved,
  categories,
  initial,
  images,
}: {
  id?: string;
  userId: string;
  commaTags: string[];
  approved: boolean;
  categories: { slug: string; label: string }[];
  initial: Values;
  images: Photo[];
}) {
  const staging = process.env.NEXT_PUBLIC_KK_STAGING === 'true';
  const t = useTranslations('seller');
  const details = useTranslations('productFacts');
  const locale = useLocale();
  const router = useRouter();
  const ready = useHydrated();
  const [removed, setRemoved] = useState<number[]>([]);
  const [values, setValues] = useState(initial);
  const [draft, setDraft] = useState<DraftReview>();
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const [saved, setSaved] = useState(false);
  const photos = usePhotos(images);
  const price = parseProductNumber(values.price);
  const stock = parseProductNumber(values.stock);
  const changed = (field: Field) =>
    (values[field] ?? '') !== (initial[field] ?? '') ||
    (field === 'tags' && removed.length > 0);
  const fieldsChanged = fields.some(changed);
  const dirty =
    fieldsChanged || (!id && photos.items.length > 0) || photos.pending;

  const leaveDialog = useUnsavedChanges(dirty && !saved, router.push);

  const shortFactError = t('factError', { max: limits.fact });
  const invalid = {
    images: photos.waiting.length ? t('resolveUploads') : t('photoRequired'),
    title: t('nameError', { max: limits.title }),
    description: t('descriptionError', {
      min: limits.descriptionMin,
      max: limits.description,
    }),
    category: t('selectCategory'),
    material: shortFactError,
    technique: shortFactError,
    region: shortFactError,
    dimensions: shortFactError,
    care: t('factError', { max: limits.care }),
    price: t('priceError'),
    stock: t('stockError'),
    tags: t('tagsError', { count: limits.tags, max: limits.tag }),
  };

  function showErrors(next: Errors) {
    setErrors(next);
    const first = next.images ? 'images' : fields.find(key => next[key]);
    if (first)
      requestAnimationFrame(() => {
        const control = document.getElementById(first);
        if (control?.matches(':disabled'))
          document.getElementById('photo-error')?.focus();
        else control?.focus();
      });
    return !!first;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      !ready ||
      writing.current ||
      photos.busy ||
      photos.dialog ||
      photos.accessDenied
    )
      return;
    setMessage('');
    const next: Errors = {};
    const tags = parseTags(values.tags);
    const keepCommaTags = commaTags.filter(
      (_, index) => !removed.includes(index)
    );
    if ((!staging && !photos.items.length) || photos.waiting.length)
      next.images = invalid.images;
    if (!values.title.trim() || values.title.length > limits.title)
      next.title = invalid.title;
    if (
      values.description.trim().length < limits.descriptionMin ||
      values.description.length > limits.description
    )
      next.description = invalid.description;
    if (!values.category) next.category = invalid.category;
    const facts: ProductFacts = {};
    for (const name of factNames) {
      if (!changed(name)) continue;
      const value = values[name] ?? '';
      if (value.length > (name === 'care' ? limits.care : limits.fact))
        next[name] = invalid[name];
      else if (!isListingText(value)) next[name] = t('plainText');
      facts[name] = value;
    }
    if (price === null || price < limits.priceMin) next.price = invalid.price;
    if (stock === null) next.stock = invalid.stock;
    if (
      (!id || changed('tags')) &&
      (values.tags.length > limits.tagsText ||
        tags.length + keepCommaTags.length > limits.tags ||
        tags.some(tag => tag.length > limits.tag))
    )
      next.tags = invalid.tags;
    for (const field of ['title', 'description', 'tags'] as const)
      // An older listing may hold text this check would refuse today.
      if ((!id || changed(field)) && !isListingText(values[field]))
        next[field] = t('plainText');
    if (showErrors(next)) return;

    let committed = false;
    writing.current = true;
    setSaving(true);
    const body = id
      ? {
          title: changed('title') || !fieldsChanged ? values.title : undefined,
          description: changed('description') ? values.description : undefined,
          category: changed('category') ? values.category : undefined,
          tags: changed('tags') ? tags : undefined,
          keepCommaTags:
            changed('tags') && commaTags.length ? keepCommaTags : undefined,
          // Avoid overwriting sales that happened while editing another field.
          priceToman: changed('price') ? price : undefined,
          stock: changed('stock') ? stock : undefined,
        }
      : {
          name: values.title,
          description: values.description,
          category: values.category,
          tags,
          price,
          stock,
          images: photos.items.map(({ url, alt }, sortOrder) => ({
            url,
            alt: alt || undefined,
            sortOrder,
          })),
        };
    try {
      const response = await fetch(
        '/api/seller/products' + (id ? '/' + encodeURIComponent(id) : ''),
        {
          method: id ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...body,
            expectedUserId: userId,
            tagLocale: locale,
            draftId: draft?.draftId,
            draftActions: draft?.actions,
            facts: Object.keys(facts).length ? facts : undefined,
            useAI: false,
          }),
        }
      );
      if (response.status === 400) {
        const { fields } = await response.json();
        for (const path of Object.keys(fields ?? {})) {
          const [root, child] = path.split('.');
          const key = root === 'facts' ? child : root;
          const field =
            key === 'name' ? 'title' : key === 'priceToman' ? 'price' : key;
          if (Object.hasOwn(invalid, field))
            next[field as keyof Errors] = invalid[field as keyof Errors];
        }
        if (showErrors(next)) return;
      }
      if (!response.ok) {
        setMessage(
          t(
            response.status === 429
              ? 'tryLater'
              : [401, 403].includes(response.status)
                ? 'notAllowed'
                : response.status === 404
                  ? 'productMissing'
                  : 'productSaveFailed'
          )
        );
        return;
      }
      const result = await response.json();
      if (!result.id || (id && result.id !== id)) throw new Error();
      committed = true;
      setSaved(true);
      router.push('/' + locale + '/seller/products');
      router.refresh();
    } catch {
      // The answer was lost, so a new product may already exist.
      setMessage(t(id ? 'productSaveFailed' : 'productMaybeCreated'));
    } finally {
      if (!committed) {
        writing.current = false;
        setSaving(false);
      }
    }
  }

  function change(field: Field, value: string) {
    setValues(current => ({ ...current, [field]: value }));
    setErrors(current => ({ ...current, [field]: undefined }));
  }

  function field(name: Exclude<Field, 'category'>, help: string) {
    const numeric = name === 'price' || name === 'stock';
    const props = {
      id: name,
      value: values[name] ?? '',
      required: name !== 'tags' && isBaseField(name),
      disabled: saving,
      'aria-invalid': !!errors[name],
      'aria-describedby': name + '-hint',
      dir: numeric ? 'ltr' : 'auto',
    };
    return (
      <div key={name} className="min-w-0 space-y-1">
        <label className="block font-semibold" htmlFor={name}>
          {isBaseField(name) ? t(labels[name]) : details(name)}
        </label>
        {name === 'description' || name === 'care' ? (
          <textarea
            {...props}
            rows={name === 'care' ? 3 : 5}
            onChange={event => change(name, event.target.value)}
            className="block w-full rounded-control border border-input bg-background px-3 py-2 aria-invalid:border-destructive"
          />
        ) : (
          <Input
            {...props}
            type="text"
            inputMode={numeric ? 'numeric' : undefined}
            onChange={event => change(name, event.target.value)}
          />
        )}
        <div id={name + '-hint'} className="text-caption">
          <p className="text-muted-foreground">{help}</p>
          {errors[name] && (
            <p className="font-semibold text-destructive">{errors[name]}</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <form
      method="post"
      noValidate
      onSubmit={submit}
      className="grid grid-cols-1 gap-6"
    >
      {staging ? (
        <p className="rounded-panel bg-muted p-4">{t('previewPhotos')}</p>
      ) : (
        <ProductPhotos
          id={id}
          userId={userId}
          photos={photos}
          saving={saving}
          error={errors.images}
          clearError={() =>
            setErrors(current => ({ ...current, images: undefined }))
          }
        />
      )}
      {field('title', t('nameHelp'))}
      {field(
        'description',
        t('descriptionHelp', { min: limits.descriptionMin })
      )}
      <ListingDraft
        userId={userId}
        productId={id}
        values={values}
        photos={photos.items.map(photo => photo.url)}
        categories={categories}
        disabled={saving || photos.busy || photos.accessDenied}
        review={draft}
        setReview={setDraft}
        change={change}
      />
      <fieldset
        className="min-w-0"
        aria-describedby={errors.category ? 'category-error' : undefined}
      >
        <legend className="mb-2 font-semibold">{t('category')}</legend>
        <div className="flex flex-wrap gap-2">
          {categories.map(({ slug, label }, index) => (
            <label
              key={slug}
              className="flex min-h-control max-w-full items-center gap-2 rounded-control border border-input px-3 py-2 has-checked:border-primary has-checked:bg-muted"
            >
              <input
                type="radio"
                name="category"
                id={index === 0 ? 'category' : undefined}
                value={slug}
                checked={values.category === slug}
                required
                disabled={saving}
                aria-describedby={
                  errors.category ? 'category-error' : undefined
                }
                onChange={() => change('category', slug)}
                className="size-5 shrink-0 accent-primary"
              />
              <span className="min-w-0">{label}</span>
            </label>
          ))}
        </div>
        {errors.category && (
          <p
            id="category-error"
            className="mt-1 text-caption font-semibold text-destructive"
          >
            {errors.category}
          </p>
        )}
      </fieldset>
      <fieldset className="min-w-0 space-y-4 border-t pt-4 wrap-anywhere">
        <legend className="max-w-full pe-3 font-bold">
          {details('heading')}{' '}
          <span className="font-normal text-muted-foreground">
            {t('factsOptional')}
          </span>
        </legend>
        {factNames.map(name => field(name, t(`factExamples.${name}`)))}
      </fieldset>
      <div className="flex flex-wrap gap-5 [&>*]:grow [&>*]:basis-56">
        {field('price', price ? formatPrice(price, locale) : t('priceHelp'))}
        {field('stock', t('stockHelp'))}
      </div>
      <div className="min-w-0 space-y-2">
        {field('tags', t('tagsHelpText'))}
        {commaTags.length > 0 && (
          <fieldset className="min-w-0">
            <legend className="text-caption">{t('keepCommaTags')}</legend>
            {commaTags.map((tag, index) => (
              <label
                key={index}
                className="flex min-h-control items-center gap-2"
              >
                <input
                  type="checkbox"
                  disabled={saving}
                  checked={!removed.includes(index)}
                  onChange={event => {
                    setRemoved(
                      event.target.checked
                        ? removed.filter(i => i !== index)
                        : [...removed, index]
                    );
                    setErrors(current => ({ ...current, tags: undefined }));
                  }}
                />
                <bdi>{tag}</bdi>
              </label>
            ))}
          </fieldset>
        )}
      </div>
      <div className="space-y-4 border-t pt-5">
        {approved && (
          <p className="rounded-panel bg-muted p-4">{t('approvedChanges')}</p>
        )}
        {message && <Notice>{message}</Notice>}
        <Button
          type="submit"
          disabled={!ready || saving || photos.busy || photos.accessDenied}
          className="w-full"
        >
          {t(saving ? 'saving' : id ? 'updateProduct' : 'createProduct')}
        </Button>
      </div>
      {leaveDialog}
    </form>
  );
}
