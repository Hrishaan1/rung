import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validateDisplayName } from '../src/profile';
import {
  buildUpsertRequest,
  enqueueResult,
  flushQueue,
  loadQueue,
  saveQueue,
  toBoardRows,
  type LeaderboardRow,
  type PendingResult,
} from '../src/results';

class MemoryStorage {
  private map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }
}

const entry = (dateKey: string, steps = 4): PendingResult => ({
  dateKey,
  steps,
  par: 5,
  hints: 1,
  seconds: 42,
});

function signedInSession(): string {
  return JSON.stringify({
    accessToken: 'token-1',
    refreshToken: 'refresh-1',
    expiresAt: Date.now() + 3_600_000,
    user: { id: 'user-1', email: null, isAnonymous: true },
  });
}

describe('display names', () => {
  it('accepts 2 to 20 characters and trims the edges', () => {
    expect(validateDisplayName('  Ada  ')).toEqual({ ok: true, value: 'Ada' });
    expect(validateDisplayName('player-123456')).toEqual({ ok: true, value: 'player-123456' });
    expect(validateDisplayName('Zoë')).toEqual({ ok: true, value: 'Zoë' });
    expect(validateDisplayName('a b')).toEqual({ ok: true, value: 'a b' });
    expect(validateDisplayName('x'.repeat(20))).toEqual({ ok: true, value: 'x'.repeat(20) });
  });

  it('refuses names that are too short or too long', () => {
    expect(validateDisplayName('a').ok).toBe(false);
    expect(validateDisplayName('   ').ok).toBe(false);
    expect(validateDisplayName('x'.repeat(21)).ok).toBe(false);
  });

  it('refuses markup and stray symbols', () => {
    expect(validateDisplayName('<script>').ok).toBe(false);
    expect(validateDisplayName('bad/name').ok).toBe(false);
    expect(validateDisplayName('name@host').ok).toBe(false);
    expect(validateDisplayName('-leading').ok).toBe(false);
  });

  it('collapses runs of spaces', () => {
    expect(validateDisplayName('Ada   Lovelace')).toEqual({ ok: true, value: 'Ada Lovelace' });
  });
});

describe('one row per player per day', () => {
  it('replaces the queued entry for the same date', () => {
    const first = enqueueResult([], entry('2026-12-12', 6));
    const second = enqueueResult(first, entry('2026-12-12', 4));
    expect(second).toHaveLength(1);
    expect(second[0].steps).toBe(4);
  });

  it('keeps one entry per date and sorts them', () => {
    let queue = enqueueResult([], entry('2026-12-12'));
    queue = enqueueResult(queue, entry('2026-12-10'));
    queue = enqueueResult(queue, entry('2026-12-11'));
    expect(queue.map((item) => item.dateKey)).toEqual([
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
    ]);
  });

  it('builds an upsert on user_id and puzzle_date', () => {
    const request = buildUpsertRequest(entry('2026-12-12'), 'user-1');
    expect(request.path).toContain('on_conflict=user_id,puzzle_date');
    expect(request.headers.Prefer).toContain('resolution=merge-duplicates');
    const body = JSON.parse(request.body) as Record<string, unknown>;
    expect(body).toEqual({
      user_id: 'user-1',
      puzzle_date: '2026-12-12',
      steps: 4,
      par: 5,
      hints: 1,
      seconds: 42,
    });
    expect(body).not.toHaveProperty('id');
  });
});

describe('flushing the queue', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    localStorage.setItem('rung:auth:v1', signedInSession());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends one upsert for a replayed day and clears the queue', async () => {
    saveQueue(enqueueResult(enqueueResult([], entry('2026-12-12', 6)), entry('2026-12-12', 4)));
    const fetchMock = vi.fn(async () => new Response('', { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    const sent = await flushQueue();

    expect(sent).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/rest/v1/daily_results?on_conflict=user_id,puzzle_date');
    expect(new Headers(init.headers).get('Prefer')).toContain('merge-duplicates');
    expect(JSON.parse(String(init.body)).steps).toBe(4);
    expect(loadQueue()).toEqual([]);
  });

  it('keeps the entry when the network fails', async () => {
    saveQueue([entry('2026-12-12')]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );

    const sent = await flushQueue();

    expect(sent).toBe(0);
    expect(loadQueue()).toHaveLength(1);
  });

  it('keeps the entry when the server refuses it', async () => {
    saveQueue([entry('2026-12-12')]);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 403 })));

    expect(await flushQueue()).toBe(0);
    expect(loadQueue()).toHaveLength(1);
  });

  it('does nothing without a session', async () => {
    localStorage.removeItem('rung:auth:v1');
    saveQueue([entry('2026-12-12')]);
    const fetchMock = vi.fn(async () => new Response('', { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);

    expect(await flushQueue()).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(loadQueue()).toHaveLength(1);
  });
});

describe('leaderboard rows', () => {
  const rows: LeaderboardRow[] = [
    {
      puzzle_date: '2026-12-12',
      user_id: 'user-2',
      display_name: 'Ada',
      steps: 3,
      par: 5,
      hints: 0,
      seconds: 31,
    },
    {
      puzzle_date: '2026-12-12',
      user_id: 'user-1',
      display_name: null,
      steps: 4,
      par: 5,
      hints: 1,
      seconds: 42,
    },
  ];

  it('numbers the rows and marks the player', () => {
    const view = toBoardRows(rows, 'user-1');
    expect(view).toEqual([
      { rank: 1, name: 'Ada', steps: 3, par: 5, isYou: false },
      { rank: 2, name: 'player', steps: 4, par: 5, isYou: true },
    ]);
  });

  it('marks nobody when signed out', () => {
    expect(toBoardRows(rows, null).every((row) => !row.isYou)).toBe(true);
  });
});
