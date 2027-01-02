import { latinDigits } from './digits';

// A half-space joins one word. Real spaces separate independent search terms,
// except for a detached Persian suffix. Split a measurement into number and unit.
export function normalizeSearchText(text: string) {
  return latinDigits(text.normalize('NFD'))
    .toLowerCase()
    .replace(/[\p{M}ـ]/gu, '')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[ةە]/g, 'ه')
    .replace(/[ٱٲٳٵ]/g, 'ا')
    .replace(/\s+/gu, ' ')
    .replace(/ه[ \u200c]ی(?= |$)/g, 'ه')
    .replace(/[\u200c\u200d]/g, '')
    .replace(/(\p{Script=Arabic}) (های?)(?= |$)/gu, '$1$2')
    .replace(/\p{L}(?=\p{N})|\p{N}(?=\p{L})/gu, '$& ')
    .trim();
}

export function hasSearchText(text: string) {
  return /[\p{L}\p{N}]/u.test(text.replaceAll('ـ', ''));
}

export function searchWords(query: string) {
  if (!hasSearchText(query)) return [];
  return [...new Set(normalizeSearchText(query).split(' '))];
}

// Apply the same alternatives to query words and catalog words. Only the
// original spelling can match a substring. For example, تنها may have the
// form تن, but that form must not match the middle of another word.
function forms(word: string) {
  const plural = /^(\p{Script=Arabic}{2,})های?$/u.exec(word);
  if (plural) return [word, plural[1]];
  // Written ezafe after a vowel, as in طلای. Keep short words like چای intact.
  if (/^\p{Script=Arabic}{2,}[او]ی$/u.test(word))
    return [word, word.slice(0, -1)];
  return [word];
}

function prepareGroup(fields: string[]) {
  const text = fields.map(normalizeSearchText).join('\n');
  // Retain literal tokens such as 20% alongside their component words.
  const words = new Set(text.split(/\s+/u));
  // Only adjoining whole words can form a compound, never fragments,
  // numbers, or words from different fields.
  for (const phrase of text.split(/[^\p{L}\p{N} ]+/u)) {
    let previous = '';
    for (const word of phrase.trim().split(' ')) {
      if (!word) continue;
      if (/^\p{N}/u.test(word)) {
        words.add(word);
        previous = '';
        continue;
      }
      for (const form of forms(word)) words.add(form);
      if (previous) {
        for (const form of forms(previous + word)) words.add(form);
      }
      previous = word;
    }
  }
  return { text, words };
}

type Group = ReturnType<typeof prepareGroup>;

// Preparing text is most of the work of a search and depends on nothing but
// the text, so an edited product simply has another key. Start again when
// full: about 1,000 products with four groups each.
const prepared = new Map<string, Group>();
const PREPARED_LIMIT = 4000;

function catalogGroup(fields: string[]) {
  const key = JSON.stringify(fields);
  let group = prepared.get(key);
  if (!group) {
    group = prepareGroup(fields);
    if (prepared.size >= PREPARED_LIMIT) prepared.clear();
    prepared.set(key, group);
  }
  return group;
}

function matchesWord(group: Group, variants: string[]) {
  const original = variants[0];
  return (
    (!/\p{N}/u.test(original) && group.text.includes(original)) ||
    variants.some(form => group.words.has(form))
  );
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

function similarWord(group: Group, word: string) {
  for (const candidate of group.words) {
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
  const terms = words.map(forms);
  const exact: Match[] = [];
  const similar: Match[] = [];
  for (const row of rows) {
    const groups = fields(row).map(catalogGroup);
    let rank = 0;
    let missing: string | undefined;
    for (const term of terms) {
      const index = groups.findIndex(group => matchesWord(group, term));
      if (index >= 0) {
        rank = Math.max(rank, index);
      } else if (missing || exact.length || !/^\p{L}{4,}$/u.test(term[0])) {
        rank = -1;
        break;
      } else {
        missing = term[0];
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
