import { isWord, neighbours } from './dictionary';

export const WORD_LENGTH = 5;

export type StepProblem = 'length' | 'unknown' | 'same' | 'many';

export function normalize(input: string): string {
  return input.trim().toLowerCase();
}

/** Positions where two words differ. */
export function differingPositions(a: string, b: string): number[] {
  const out: number[] = [];
  const limit = Math.min(a.length, b.length);
  for (let i = 0; i < limit; i += 1) {
    if (a[i] !== b[i]) out.push(i);
  }
  if (a.length !== b.length) out.push(-1);
  return out;
}

export function isOneLetterApart(a: string, b: string): boolean {
  return a.length === b.length && differingPositions(a, b).length === 1;
}

/** The index of the single changed letter, or -1. */
export function changedIndex(a: string, b: string): number {
  const diff = differingPositions(a, b);
  return diff.length === 1 && diff[0] >= 0 ? diff[0] : -1;
}

/**
 * Why a step is refused, or null when the step is allowed.
 * A step must be a known word and differ from the previous rung by one letter.
 */
export function checkStep(from: string, to: string): StepProblem | null {
  if (to.length !== from.length) return 'length';
  if (!isWord(to)) return 'unknown';
  const diff = differingPositions(from, to).length;
  if (diff === 0) return 'same';
  if (diff > 1) return 'many';
  return null;
}

/** A ladder of words has one fewer step than it has words. */
export function countSteps(path: readonly string[]): number {
  return Math.max(0, path.length - 1);
}

export function isSolved(path: readonly string[], target: string): boolean {
  return path.length > 0 && path[path.length - 1] === target;
}

/** Breadth-first distances from a word, over the bundled dictionary. */
export function distancesFrom(origin: string): Map<string, number> {
  const dist = new Map<string, number>([[origin, 0]]);
  if (!isWord(origin)) return dist;
  const queue: string[] = [origin];
  for (let head = 0; head < queue.length; head += 1) {
    const word = queue[head];
    const next = (dist.get(word) ?? 0) + 1;
    for (const n of neighbours(word)) {
      if (!dist.has(n)) {
        dist.set(n, next);
        queue.push(n);
      }
    }
  }
  return dist;
}

/** Shortest number of single-letter steps, or -1 when no ladder exists. */
export function distance(from: string, to: string): number {
  if (!isWord(from) || !isWord(to)) return -1;
  if (from === to) return 0;
  const dist = distancesFrom(from);
  return dist.get(to) ?? -1;
}

export function shortestPath(from: string, to: string): string[] | null {
  if (!isWord(from) || !isWord(to)) return null;
  if (from === to) return [from];
  const origin: string[] = [from];
  const prev = new Map<string, string>();
  const seen = new Set<string>([from]);
  for (let head = 0; head < origin.length; head += 1) {
    const word = origin[head];
    for (const n of neighbours(word)) {
      if (seen.has(n)) continue;
      seen.add(n);
      prev.set(n, word);
      if (n === to) {
        const path = [n];
        let cursor = n;
        while (cursor !== from) {
          cursor = prev.get(cursor) as string;
          path.unshift(cursor);
        }
        return path;
      }
      origin.push(n);
    }
  }
  return null;
}

/**
 * One step of an optimal path from `from` towards `to`.
 * Prefers the candidate that already shares the most letters with the target,
 * so the revealed word reads like a real rung rather than a dictionary quirk.
 */
export function nextOptimalStep(from: string, to: string): string | null {
  if (from === to) return null;
  const dist = distancesFrom(to);
  const here = dist.get(from);
  if (here === undefined || here === 0) return null;
  let best: string | null = null;
  let bestScore = -1;
  for (const candidate of neighbours(from)) {
    if (dist.get(candidate) !== here - 1) continue;
    let score = 0;
    for (let i = 0; i < candidate.length; i += 1) {
      if (candidate[i] === to[i]) score += 1;
    }
    if (score > bestScore || (score === bestScore && best !== null && candidate < best)) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

/** The letter position a player most likely wants next: the first wrong one. */
export function firstWrongPosition(word: string, target: string): number {
  const diff = differingPositions(word, target);
  return diff.length > 0 && diff[0] >= 0 ? diff[0] : 0;
}

export interface PracticePair {
  start: string;
  target: string;
  par: number;
}

/** A random pair from a pool of everyday words, far enough apart to be a puzzle. */
export function pickPracticePair(
  pool: readonly string[],
  random: () => number = Math.random,
  minPar = 3,
  maxPar = 6,
): PracticePair | null {
  const usable = pool.filter((word) => isWord(word) && word.length === WORD_LENGTH);
  if (usable.length < 2) return null;
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const start = usable[Math.floor(random() * usable.length)];
    const dist = distancesFrom(start);
    const candidates = usable.filter((word) => {
      if (word === start) return false;
      const d = dist.get(word);
      return d !== undefined && d >= minPar && d <= maxPar;
    });
    if (candidates.length > 0) {
      const target = candidates[Math.floor(random() * candidates.length)];
      return { start, target, par: dist.get(target) as number };
    }
  }
  return null;
}
