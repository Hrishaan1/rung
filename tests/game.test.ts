import { describe, expect, it } from 'vitest';
import { isWord, dictionarySize, wordsOfLength } from '../src/dictionary';
import {
  changedIndex,
  checkStep,
  countSteps,
  differingPositions,
  distance,
  distancesFrom,
  firstWrongPosition,
  isOneLetterApart,
  isSolved,
  nextOptimalStep,
  pickPracticePair,
  shortestPath,
} from '../src/game';
import { PUZZLES } from '../src/data/puzzles';
import { PRACTICE_POOL } from '../src/data/practice';

describe('dictionary', () => {
  it('bundles a 4 to 6 letter word list', () => {
    expect(dictionarySize()).toBeGreaterThan(20000);
    for (const letterCount of [4, 5, 6]) {
      expect(wordsOfLength(letterCount).length).toBeGreaterThan(1000);
    }
    const stray = wordsOfLength(5).filter((word) => !/^[a-z]{5}$/.test(word));
    expect(stray).toEqual([]);
  });

  it('knows everyday words and refuses nonsense', () => {
    expect(isWord('stone')).toBe(true);
    expect(isWord('heart')).toBe(true);
    expect(isWord('STONE')).toBe(false);
    expect(isWord('zzzzz')).toBe(false);
    expect(isWord('stone ')).toBe(false);
  });
});

describe('one letter changes', () => {
  it('accepts a single letter change in place', () => {
    expect(isOneLetterApart('stone', 'shone')).toBe(true);
    expect(changedIndex('stone', 'shone')).toBe(1);
    expect(differingPositions('stone', 'shone')).toEqual([1]);
  });

  it('refuses words that change two letters or none', () => {
    expect(isOneLetterApart('stone', 'shame')).toBe(false);
    expect(isOneLetterApart('stone', 'stone')).toBe(false);
    expect(changedIndex('stone', 'shame')).toBe(-1);
  });

  it('refuses words of a different length', () => {
    expect(isOneLetterApart('stone', 'stonex')).toBe(false);
    expect(checkStep('stone', 'ston')).toBe('length');
  });
});

describe('word validation for a step', () => {
  it('accepts a known word one letter away', () => {
    expect(checkStep('stone', 'shone')).toBeNull();
  });

  it('refuses an unknown word', () => {
    expect(checkStep('stone', 'stone')).toBe('same');
    expect(checkStep('stone', 'stxne')).toBe('unknown');
    expect(checkStep('stone', 'xxone')).toBe('unknown');
  });

  it('refuses a jump of more than one letter', () => {
    expect(checkStep('stone', 'atone')).toBeNull();
    expect(checkStep('stone', 'alone')).toBe('many');
  });
});

describe('step counting', () => {
  it('counts rungs, not words', () => {
    expect(countSteps(['stone'])).toBe(0);
    expect(countSteps(['stone', 'shone'])).toBe(1);
    expect(countSteps(['stone', 'shone', 'shine', 'whine', 'white'])).toBe(4);
  });

  it('recognises the target', () => {
    expect(isSolved(['stone', 'shone', 'shine', 'whine', 'white'], 'white')).toBe(true);
    expect(isSolved(['stone'], 'white')).toBe(false);
  });

  it('suggests the first letter that is still wrong', () => {
    expect(firstWrongPosition('stone', 'white')).toBe(0);
    expect(firstWrongPosition('whine', 'white')).toBe(3);
    expect(firstWrongPosition('white', 'white')).toBe(0);
  });
});

describe('shortest paths', () => {
  it('measures distance with breadth-first search', () => {
    expect(distance('stone', 'stone')).toBe(0);
    expect(distance('white', 'white')).toBe(0);
    const d = distance('stone', 'white');
    expect(d).toBe(4);
  });

  it('builds a legal ladder of the measured length', () => {
    const path = shortestPath('stone', 'white');
    expect(path).not.toBeNull();
    const ladder = path as string[];
    expect(ladder[0]).toBe('stone');
    expect(ladder[ladder.length - 1]).toBe('white');
    expect(countSteps(ladder)).toBe(distance('stone', 'white'));
    for (let i = 1; i < ladder.length; i += 1) {
      expect(checkStep(ladder[i - 1], ladder[i])).toBeNull();
    }
  });

  it('offers a hint that is one step of an optimal ladder', () => {
    const step = nextOptimalStep('stone', 'white');
    expect(step).not.toBeNull();
    const word = step as string;
    expect(checkStep('stone', word)).toBeNull();
    expect(distance(word, 'white')).toBe(distance('stone', 'white') - 1);
    expect(nextOptimalStep('white', 'white')).toBeNull();
  });

  it('agrees with its own distance map', () => {
    const map = distancesFrom('stone');
    expect(map.get('stone')).toBe(0);
    expect(map.get('shone')).toBe(1);
    expect(map.get('white')).toBe(4);
  });
});

describe('daily puzzles', () => {
  it('ships a list of pairs', () => {
    expect(PUZZLES.length).toBeGreaterThanOrEqual(30);
    const seen = new Set<string>();
    for (const puzzle of PUZZLES) {
      const key = `${puzzle.start}-${puzzle.target}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      expect(puzzle.start).toMatch(/^[a-z]{5}$/);
      expect(puzzle.target).toMatch(/^[a-z]{5}$/);
      expect(puzzle.start).not.toBe(puzzle.target);
    }
  });

  it('uses start and target words that are in the dictionary', () => {
    for (const puzzle of PUZZLES) {
      expect(isWord(puzzle.start), puzzle.start).toBe(true);
      expect(isWord(puzzle.target), puzzle.target).toBe(true);
    }
  });

  it('has a solvable ladder for every daily puzzle', () => {
    for (const puzzle of PUZZLES) {
      const path = shortestPath(puzzle.start, puzzle.target);
      expect(path, `${puzzle.start} to ${puzzle.target}`).not.toBeNull();
      const ladder = path as string[];
      for (let i = 1; i < ladder.length; i += 1) {
        expect(checkStep(ladder[i - 1], ladder[i])).toBeNull();
      }
    }
  });

  it('states the correct par for every daily puzzle', () => {
    for (const puzzle of PUZZLES) {
      expect(distance(puzzle.start, puzzle.target), `${puzzle.start} to ${puzzle.target}`).toBe(
        puzzle.par,
      );
    }
  });
});

describe('practice ladders', () => {
  it('finds a random pair that needs a real ladder', () => {
    const pair = pickPracticePair(PRACTICE_POOL, () => 0.42);
    expect(pair).not.toBeNull();
    if (!pair) return;
    expect(isWord(pair.start)).toBe(true);
    expect(isWord(pair.target)).toBe(true);
    expect(pair.par).toBe(distance(pair.start, pair.target));
    expect(pair.par).toBeGreaterThanOrEqual(3);
    expect(pair.par).toBeLessThanOrEqual(6);
  });

  it('returns a pair for many different random seeds', () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 5; i += 1) {
      const pair = pickPracticePair(PRACTICE_POOL, random);
      expect(pair).not.toBeNull();
      if (pair) expect(pair.par).toBe(distance(pair.start, pair.target));
    }
  });
});
