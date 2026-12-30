// Digits and punctuation give no language evidence, and an English text may
// include a Persian craft term.
export function mainlyPersian(value: string) {
  const letters = value.match(/\p{L}/gu) ?? [];
  const persian = letters.filter(letter => /\p{Script=Arabic}/u.test(letter));
  return persian.length > letters.length / 2;
}
