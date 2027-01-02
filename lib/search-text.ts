import { latinDigits } from './digits';

// Keep word boundaries for AND and spelling checks. Only the catalog lookup
// and query use this representation, never the text shown to the buyer.
export function normalizeSearchText(text: string) {
  return latinDigits(text.normalize('NFD'))
    .toLowerCase()
    .replace(/[\p{M}ـ]/gu, '')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[ةە]/g, 'ه')
    .replace(/[ٱٲٳٵ]/g, 'ا')
    .replace(/[\s\u200c\u200d]+/gu, ' ')
    .trim();
}

export function hasSearchText(text: string) {
  return /[\p{L}\p{N}]/u.test(text.replaceAll('ـ', ''));
}

export function searchWords(query: string) {
  if (!hasSearchText(query)) return [];
  const words = normalizeSearchText(query)
    // Detached plural suffixes and the written ezafe in کاسه‌ی.
    .replace(/(\p{Script=Arabic}) های?(?= |$)/gu, '$1')
    .replace(/ه ی(?= |$)/g, 'ه')
    .split(' ')
    .map(word => word.replace(/^(\p{Script=Arabic}{2,})های?$/u, '$1'));
  return [...new Set(words)];
}

// A partial match inside one word is fine. When crossing spaces, join
// whole words only, so "لباس بزرگ" cannot match "سبز". Field boundaries
// are newlines and can never be joined.
function containsWord(group: string, word: string) {
  if (group.includes(word)) return true;
  if (!group.replaceAll(' ', '').includes(word)) return false;
  for (const phrase of group.split(/[^\p{L}\p{N} ]+/u)) {
    const parts = phrase.trim().split(' ');
    for (let start = 0; start < parts.length - 1; start++) {
      let offset = 0;
      for (let i = start; i < parts.length; i++) {
        if (!word.startsWith(parts[i], offset)) break;
        offset += parts[i].length;
        if (offset === word.length) return true;
      }
    }
  }
  return false;
}

// A single insertion, deletion or substitution in a whole word. Never
// compare a typo with an arbitrary substring or relax numbers and prices.
function oneEdit(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length < b.length) return oneEdit(b, a);
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(a.length === b.length ? i + 1 : i);
}

function similarWord(group: string, word: string) {
  for (const [candidate] of group.matchAll(/[\p{L}\p{N}]+/gu)) {
    if (oneEdit(candidate, word) && /^\p{L}+$/u.test(candidate)) return true;
  }
  return false;
}

type Match = { id: string; rank: number };

// Rows already have the requested SQL order, including the unique tie-break.
// A stable sort only adds the weakest field needed to cover ALL words.
export function matchProducts<T extends { id: string }>(
  rows: T[],
  words: string[],
  fields: (row: T) => string[][],
  relevance: boolean
) {
  const exact: Match[] = [];
  const similar: Match[] = [];
  for (const row of rows) {
    // Separate fields even when checking joined spellings. A title ending
    // in one word and a tag starting with another cannot make a compound.
    const groups = fields(row).map(group =>
      group.map(normalizeSearchText).join('\n')
    );
    let rank = 0;
    let missing: string | undefined;
    for (const word of words) {
      const index = groups.findIndex(group => containsWord(group, word));
      if (index >= 0) {
        rank = Math.max(rank, index);
      } else if (missing || exact.length || !/^\p{L}{4,}$/u.test(word)) {
        rank = -1;
        break;
      } else {
        missing = word;
      }
    }
    if (rank < 0) continue;
    if (!missing) {
      exact.push({ id: row.id, rank });
    } else {
      const word = missing;
      const index = groups.findIndex(group => similarWord(group, word));
      if (index >= 0) similar.push({ id: row.id, rank: Math.max(rank, index) });
    }
  }
  const matches = exact.length ? exact : similar;
  if (relevance) matches.sort((a, b) => a.rank - b.rank);
  return { matches, similar: !exact.length && similar.length > 0 };
}
