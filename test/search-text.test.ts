import assert from 'node:assert/strict';
import {
  matchProducts,
  normalizeSearchText,
  searchWords,
} from '../lib/search-text';
import { parseExploreParams, exploreHref } from '../lib/explore-params';
import {
  englishProductTitle,
  makerName,
  untranslatedEnglish,
} from '../lib/persian-text';

for (const [normal, forms] of [
  ['ی', ['ي', 'ى', 'ی']],
  ['کاسه', ['كَـاسَة', 'کاسهٔ', 'کاسۀ', 'کاسه']],
  ['اب', ['آب', 'أب', 'إب', 'ٱب']],
  ['ترمه', [' تِرمه ', 'تــرمِه']],
  ['میناکاری', ['مینا‌کاری', 'ميناكاري']],
  ['مینا کاری', ['مينا  كاري']],
  ['0123456789', ['۰۱۲۳۴۵۶۷۸۹', '٠١٢٣٤٥٦٧٨٩']],
  ['cafe', ['CaFÉ', 'cafe\u0301']],
] as const) {
  for (const form of forms) {
    assert.equal(normalizeSearchText(form), normal, form);
    assert.equal(normalizeSearchText(normal), normal);
  }
}

assert.deepEqual(searchWords('دست‌بند دست بند'), ['دستبند', 'دست', 'بند']);
assert.deepEqual(searchWords('تنها بها گلهای آبی'), [
  'تنها',
  'بها',
  'گلهای',
  'ابی',
]);
for (const query of [' ', '% _ \\ " 🥣', 'ـِ‌']) {
  assert.deepEqual(searchWords(query), []);
  assert.equal(parseExploreParams({ q: query }).q, undefined);
}
const original = '  كاسهٔ‌  سبز 🥣  ';
const parsed = parseExploreParams({ q: original });
assert.equal(parsed.q, original);
assert.equal(
  new URL(
    exploreHref('fa', parsed),
    'https://example.invalid'
  ).searchParams.get('q'),
  original
);
assert.equal(untranslatedEnglish('Handmade سفال bowl', true), false);
assert.equal(untranslatedEnglish('Handmade سفال bowl', false), true);
assert.equal(untranslatedEnglish('ظرف سفالی', true), true);

function find(query: string, ...titles: string[]) {
  const rows = titles.map(id => ({ id }));
  const { matches, similar } = matchProducts(
    rows,
    searchWords(query),
    row => [[row.id]],
    true
  );
  return { titles: matches.map(match => match.id), similar };
}
for (const spelling of ['میناکاری', 'مینا‌کاری', 'مینا کاری']) {
  const titles = ['میناکاری', 'مینا‌کاری', 'مینا کاری'];
  assert.deepEqual(find(spelling, ...titles), { titles, similar: false });
}
assert.deepEqual(find('سبز', 'لباس بزرگ', 'کاسه سبز'), {
  titles: ['کاسه سبز'],
  similar: false,
});
assert.deepEqual(find('ترمه', 'سرمه', 'ترمه'), {
  titles: ['ترمه'],
  similar: false,
});
for (const typo of ['کاسح', 'کاسسه', 'سفلی']) {
  const title = 'کاسه سفالی';
  assert.deepEqual(find(typo, title, 'گلیم'), {
    titles: [title],
    similar: true,
  });
}
for (const query of ['سبح', 'کاسح سفلی', 'کاسح آبی', 'xاسح', '1235', 'casx']) {
  assert.deepEqual(find(query, 'کاسه سبز سفالی', '1234', 'showcase'), {
    titles: [],
    similar: false,
  });
}
assert.deepEqual(find('کاسح سبز', 'سبز کاسه'), {
  titles: ['سبز کاسه'],
  similar: true,
});

const slug = 'golden-pendant';
const fallback = englishProductTitle(slug, 'آویز', true);
const saved = englishProductTitle(slug, 'Handmade necklace', true);
assert.equal(fallback, 'Golden Pendant');
assert.equal(saved, 'Handmade necklace');
const maker = { handle: 'blue-pottery', displayName: 'مینا' };
const englishMaker = makerName(maker, 'en', maker.displayName);
assert.equal(englishMaker, 'Blue Pottery');

const examples: [
  query: string,
  text: string,
  expected: 'exact' | 'similar' | 'none',
][] = [
  ['دست‌بند', 'گردنبند دست‌ساز', 'none'],
  ['دست‌بند', 'دستبند', 'exact'],
  ['دست‌بند', 'دست‌بند', 'exact'],
  ['دست‌بند', 'دست بند', 'exact'],
  ['دست‌بند', 'بند دست', 'none'],
  ['دست بند', 'بند و دست', 'exact'],
  ['دست بند', 'گردنبند دست‌ساز', 'exact'],
  ['مینا کاری', 'میناکاری', 'exact'],
  ['کاری مینا', 'میناکاری', 'exact'],
  ['میناکاری', 'مینا کاری', 'exact'],
  ['میناکاری', 'مینا، کاری', 'none'],
  ['میناکازی', 'مینا‌کاری', 'similar'],
  ['میناکازی', 'مینا کاری', 'similar'],
  ['میناکازی', 'مینا روی کاشی', 'none'],
  ['گردنبند', 'گردن‌بندهای نقره', 'exact'],
  ['گردنبند', 'گردن بندهای نقره', 'exact'],
  ['گردن‌بندهای نقره', 'نقره گردنبند', 'exact'],
  ['گردنبند', 'دست‌بندهای نقره', 'none'],
  ['گلهای آبی', 'گل آبی', 'exact'],
  ['طلای ۱۸ عیار', 'طلا ۱۸ عیار', 'exact'],
  ['طلا ۱۸ عیار', 'طلای ۱۸ عیار', 'exact'],
  ['طلای ۱۸ عیار', 'طلا ۲۴ عیار', 'none'],
  ['چای', 'چای', 'exact'],
  ['چای', 'چادر', 'none'],
  ['چای', 'چا', 'none'],
  ['سفالی', 'ظرف سفالی', 'exact'],
  ['سفالی', 'سفالگری', 'none'],
  ['بوی', 'بوی گل', 'exact'],
  ['بوی', 'بوته', 'none'],
  ['بوی', 'بو', 'none'],
  ['تنها', 'تنها', 'exact'],
  ['تنها', 'تنور سفالی', 'none'],
  ['تنها', 'پارچه نخی و پنبه تنیده', 'none'],
  ['بها', 'بها', 'exact'],
  ['بها', 'بشقاب', 'none'],
  ['۲۰', '۱۲۰', 'none'],
  ['۲۰', '۲۰۰', 'none'],
  ['۲۰', '٢٠', 'exact'],
  ['۲۰', '۱۲۰سانتی‌متر', 'none'],
  ['20cm', '20 cm', 'exact'],
  ['20 cm', '۲۰cm', 'exact'],
  ['20cm', '120cm', 'none'],
  ['20cm', '20mm', 'none'],
  ['20', '2 0', 'none'],
  ['20%', 'تخفیف ۲۰%', 'exact'],
  ['20%', 'تخفیف ۱۲۰%', 'none'],
  ['rami', 'ceramics', 'exact'],
  ['سبز', 'لباس بزرگ', 'none'],
  ['golden pendant', fallback, 'exact'],
  ['golden pendant', saved, 'none'],
  ['blue pottery', englishMaker, 'exact'],
  ['blue pottery', makerName(maker, 'fa', maker.displayName), 'none'],
];
for (const plural of [
  'کاسهٔ',
  'کاسه‌ی',
  'کاسه‌ها',
  'کاسه ها',
  'کاسهها',
  'کاسههای',
  'کاسه های',
]) {
  examples.push(
    [plural + ' سبز', 'کاسه سبز', 'exact'],
    ['کاسه سبز', plural + ' سبز', 'exact']
  );
}
for (const [query, text, expected] of examples) {
  const result = find(query, text);
  const actual = !result.titles.length
    ? 'none'
    : result.similar
      ? 'similar'
      : 'exact';
  assert.equal(actual, expected, JSON.stringify({ query, text }));
}

// A final ی is significant even if a one-edit fallback would otherwise fit.
assert.deepEqual(find('سفالی', 'سفال', 'سفالی'), {
  titles: ['سفالی'],
  similar: false,
});

const ranked = matchProducts(
  [
    { id: 'description', fields: [['تنور'], ['تنها']] },
    { id: 'title', fields: [['تنها'], []] },
    { id: 'unrelated', fields: [['تنیده'], []] },
  ],
  searchWords('تنها'),
  row => row.fields,
  true
);
assert.deepEqual(ranked.matches, [
  { id: 'title', rank: 0 },
  { id: 'description', rank: 1 },
]);
for (const query of ['دست‌بند', 'میناکازی']) {
  const split = matchProducts(
    [{ id: 'separate' }],
    searchWords(query),
    () => [
      ['دست', 'بند'],
      ['مینا', 'کاری'],
    ],
    true
  );
  assert.deepEqual(split.matches, []);
}
