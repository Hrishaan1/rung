import { WORDS } from './data/words';

/**
 * The bundled dictionary: 4 to 6 letter common English words, lower case,
 * one per line. It is split into shards by letter range in `data/words`, so no
 * single file is large; everything is local — no network calls at play time.
 */
export const DICTIONARY: readonly string[] = WORDS.split('\n')
  .map((word) => word.trim())
  .filter((word) => word.length > 0);

const byLength = new Map<number, string[]>();
const lengthSets = new Map<number, Set<string>>();
const wildcardIndex = new Map<number, Map<string, string[]>>();
const neighbourCache = new Map<string, string[]>();

for (const word of DICTIONARY) {
  const list = byLength.get(word.length);
  if (list) list.push(word);
  else byLength.set(word.length, [word]);
}

function setForLength(length: number): Set<string> {
  let set = lengthSets.get(length);
  if (!set) {
    set = new Set(byLength.get(length) ?? []);
    lengthSets.set(length, set);
  }
  return set;
}

function indexForLength(length: number): Map<string, string[]> {
  let index = wildcardIndex.get(length);
  if (index) return index;
  index = new Map<string, string[]>();
  for (const word of byLength.get(length) ?? []) {
    for (let position = 0; position < length; position += 1) {
      const stem = `${word.slice(0, position)}*${word.slice(position + 1)}`;
      const bucket = index.get(stem);
      if (bucket) bucket.push(word);
      else index.set(stem, [word]);
    }
  }
  wildcardIndex.set(length, index);
  return index;
}

export function isWord(word: string): boolean {
  return setForLength(word.length).has(word);
}

export function wordsOfLength(length: number): readonly string[] {
  return byLength.get(length) ?? [];
}

export function dictionarySize(): number {
  return DICTIONARY.length;
}

/**
 * Every word one letter away. The wildcard index is built once per word length,
 * so guesses, hints and BFS runs stay instant on a phone.
 */
export function neighbours(word: string): string[] {
  const cached = neighbourCache.get(word);
  if (cached) return cached;

  const index = indexForLength(word.length);
  const found = new Set<string>();
  for (let position = 0; position < word.length; position += 1) {
    const stem = `${word.slice(0, position)}*${word.slice(position + 1)}`;
    const bucket = index.get(stem);
    if (!bucket) continue;
    for (const candidate of bucket) {
      if (candidate !== word) found.add(candidate);
    }
  }
  const list = [...found];
  neighbourCache.set(word, list);
  return list;
}
