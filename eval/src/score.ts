import {
  countWords,
  draftSchema,
  draftShape,
  withinDescriptionLimit,
  type Item,
} from './schema.js';

const glossary: Record<string, string[]> = {
  khatam: ['خاتم', 'خاتم‌کاری', 'khatam kari', 'khatamkari'],
  minakari: ['مینا', 'میناکاری', 'meena kari', 'meenakari', 'meenakaari'],
  termeh: ['ترمه', 'terme'],
  ghalamkar: ['قلمکار', 'قلم‌کاری', 'qalamkar', 'kalamkari'],
  ghalamzani: ['قلم‌زنی', 'qalamzani', 'ghalam zani'],
  kilim: ['گلیم', 'gelim', 'ghelim', 'kelim'],
  sofal: ['سفال', 'سفالی', 'pottery', 'earthenware'],
};

export function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(new RegExp('[\\p{M}\\p{Cf}ـ]', 'gu'), '')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) & 15))
    .replace(/٫/g, '.')
    .replace(/×/g, ' x ')
    .replace(new RegExp('[^\\p{L}\\p{N}.]+', 'gu'), ' ')
    .trim();
}

const letter = '[\\p{L}\\p{N}]';
const negationBefore =
  /(?:\b(?:not|no|without|rather than|instead of|unconfirmed|unknown) (?:made of |made in |from )?|(?:بدون|فاقد|نه) )$/;
const negationAfter =
  /^(?:\s+|\. +)(?:نیست|نبوده|نامشخص|تایید نشده|مشخص نیست|ذکر نشده|(?:is |was )?(?:not (?:known|specified|stated|confirmed)|unknown|unconfirmed))(?:[ .]|$)/;

function asserted(pattern: string, texts: string[]): boolean {
  const regex = new RegExp(`(?<!${letter})(?:${pattern})(?!${letter})`, 'gu');
  return texts.some(text =>
    Array.from(text.matchAll(regex)).some(match => {
      const before = text.slice(0, match.index);
      const after = text.slice(match.index + match[0].length);
      return !negationBefore.test(before) && !negationAfter.test(after);
    })
  );
}

type Fact = Item['reference']['craftType'];

function mentions(fact: Fact, texts: string[]): boolean {
  const aliases = fact.aliases.flatMap(alias => [
    alias,
    ...(Object.hasOwn(glossary, alias) ? glossary[alias] : []),
  ]);
  const pattern = aliases
    .map(normalize)
    .map(alias => {
      const literal = alias
        .replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
        .replace(/ /g, ' *');
      // Normalization joins a Persian half-space before attached suffixes.
      return /[آ-ی]$/.test(alias) ? `${literal}(?:هایی|های|ها|ای|ی)?` : literal;
    })
    .filter(Boolean)
    .join('|');
  return Boolean(pattern) && asserted(pattern, texts);
}

const sizePattern =
  '\\d+(?:\\.\\d+)? *(?:cm|mm|metres?|meters?|inches|inch|feet|foot|سانتی *متر|سانت|میلی *متر|متر|اینچ)';

export function scoreDraft(output: unknown, reference: Item['reference']) {
  const validity = draftSchema.safeParse(output);
  const shape = draftShape.safeParse(output);
  const draft = shape.success ? shape.data : null;
  const prose = draft
    ? [draft.titleFa, draft.titleEn, draft.descriptionFa, draft.descriptionEn]
    : [];
  const published = draft ? [...prose, ...draft.tagsFa, ...draft.tagsEn] : [];
  const supportedText = prose.map(normalize);
  const claimedText = [
    ...published,
    ...Object.values(draft?.attributes ?? {}).flatMap(attribute =>
      attribute.uncertain || attribute.value === null ? [] : [attribute.value]
    ),
  ].map(normalize);
  const factGroups = [
    { facts: [reference.craftType], value: null },
    ...(['material', 'technique', 'region', 'dimensions'] as const).map(
      field => ({
        facts: [reference[field]].flat().filter(fact => fact !== null),
        value: draft?.attributes[field].uncertain
          ? null
          : draft?.attributes[field].value,
      })
    ),
  ];
  const missingFacts = factGroups.flatMap(({ facts, value }) =>
    facts
      .filter(
        fact =>
          !mentions(
            fact,
            value ? [...supportedText, normalize(value)] : supportedText
          )
      )
      .map(fact => fact.label)
  );
  const forbiddenClaims = reference.mustNotClaim
    .filter(fact =>
      mentions(fact, [
        ...claimedText,
        ...(draft?.photoTips ?? []).map(normalize),
      ])
    )
    .map(fact => fact.label);
  const dimensions = draft?.attributes.dimensions;
  const numericAttribute =
    dimensions?.value &&
    !dimensions.uncertain &&
    /\d/.test(normalize(dimensions.value));
  if (
    !reference.dimensions &&
    (numericAttribute || asserted(sizePattern, claimedText))
  ) {
    forbiddenClaims.push('Unlisted numeric dimensions');
  }
  const categoryCorrect = draft?.category === reference.category;
  const unsupportedClaims = draft?.unsupportedClaims ?? [];

  return {
    valid: validity.success,
    schemaIssues: validity.success
      ? []
      : validity.error.issues.map(issue => ({
          field: issue.path.join('.'),
          code: issue.code,
        })),
    faithful:
      draft !== null &&
      missingFacts.length === 0 &&
      forbiddenClaims.length === 0 &&
      categoryCorrect &&
      unsupportedClaims.length === 0,
    categoryCorrect,
    missingFacts,
    forbiddenClaims,
    unsupportedClaims,
    descriptionFaWords: draft ? countWords(draft.descriptionFa) : null,
    descriptionLengthOk:
      draft !== null && withinDescriptionLimit(draft.descriptionFa),
    tagCountsOk:
      draft !== null && draft.tagsFa.length <= 8 && draft.tagsEn.length <= 8,
    photoTipsCountOk: draft !== null && draft.photoTips.length <= 3,
  };
}
