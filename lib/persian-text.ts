// Digits and punctuation give no language evidence, and an English text may
// include a Persian craft term.
export function mainlyPersian(value: string) {
  const letters = value.match(/\p{L}/gu) ?? [];
  const persian = letters.filter(letter => /\p{Script=Arabic}/u.test(letter));
  return persian.length > letters.length / 2;
}

// Marks Persian content on an English page, for the font and screen readers.
export function contentLang(value: string) {
  return mainlyPersian(value) ? 'fa' : undefined;
}

// English pages show the Latin shop handle when the maker's name is Persian.
export function makerName(
  seller: { displayName: string; handle: string | null },
  locale: string,
  publicName: string
) {
  return locale === 'en' &&
    seller.handle &&
    /[\u0600-\u06FF]/.test(seller.displayName)
    ? seller.handle
        .split('-')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ')
    : publicName;
}
