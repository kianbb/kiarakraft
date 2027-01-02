import assert from 'node:assert/strict';
import {
  matchProducts,
  normalizeSearchText,
  searchWords,
} from '../lib/search-text';
import { parseExploreParams, exploreHref } from '../lib/explore-params';
import { untranslatedEnglish } from '../lib/persian-text';

for (const [normal, forms] of [
  ['ی', ['ي', 'ى', 'ی']],
  ['کاسه', ['كَـاسَة', 'کاسهٔ', 'کاسۀ', 'کاسه']],
  ['اب', ['آب', 'أب', 'إب', 'ٱب']],
  ['ترمه', [' تِرمه ', 'تــرمِه']],
  ['مینا کاری', ['مینا‌کاری', 'مينا  كاري']],
  ['0123456789', ['۰۱۲۳۴۵۶۷۸۹', '٠١٢٣٤٥٦٧٨٩']],
  ['cafe', ['CaFÉ', 'cafe\u0301']],
] as const) {
  for (const form of forms) {
    assert.equal(normalizeSearchText(form), normal, form);
    assert.equal(normalizeSearchText(normal), normal);
  }
}

for (const plural of [
  'کاسهٔ',
  'کاسه‌ی',
  'کاسه‌ها',
  'کاسه ها',
  'کاسهها',
  'کاسههای',
  'کاسه های',
]) {
  assert.deepEqual(searchWords(plural + ' سبز'), ['کاسه', 'سبز'], plural);
}
assert.deepEqual(searchWords('گلهای آبی'), ['گل', 'ابی']);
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
