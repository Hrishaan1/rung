import { currentSession, supabaseFetch } from './supabase';

export interface PendingResult {
  dateKey: string;
  steps: number;
  par: number;
  hints: number;
  seconds: number;
}

export interface LeaderboardRow {
  puzzle_date: string;
  user_id: string;
  display_name: string | null;
  steps: number;
  par: number;
  hints: number;
  seconds: number;
}

export interface BoardRow {
  rank: number;
  name: string;
  steps: number;
  par: number;
  isYou: boolean;
}

export interface BoardView {
  rows: BoardRow[];
  rank: number | null;
  total: number;
}

const QUEUE_KEY = 'rung:queue:v1';
const SELECT = 'puzzle_date,user_id,display_name,steps,par,hints,seconds';

export function loadQueue(): PendingResult[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PendingResult[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry) =>
        typeof entry?.dateKey === 'string' &&
        Number.isFinite(entry.steps) &&
        Number.isFinite(entry.par),
    );
  } catch {
    return [];
  }
}

export function saveQueue(queue: PendingResult[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  } catch {
    /* storage may be blocked; the game still plays */
  }
}

/**
 * One entry per puzzle date. A replay replaces the earlier entry, so the queue
 * can never hold two rows for the same player and day.
 */
export function enqueueResult(queue: PendingResult[], entry: PendingResult): PendingResult[] {
  const next = queue.filter((item) => item.dateKey !== entry.dateKey);
  next.push(entry);
  next.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  return next;
}

/** The upsert that keeps one row per player per day. */
export function buildUpsertRequest(
  entry: PendingResult,
  userId: string,
): { path: string; headers: Record<string, string>; body: string } {
  return {
    path: '/rest/v1/daily_results?on_conflict=user_id,puzzle_date',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({
      user_id: userId,
      puzzle_date: entry.dateKey,
      steps: entry.steps,
      par: entry.par,
      hints: entry.hints,
      seconds: entry.seconds,
    }),
  };
}

/** Sends queued results. Anything that fails stays queued for the next try. */
export async function flushQueue(): Promise<number> {
  const queue = loadQueue();
  if (queue.length === 0) return 0;
  const session = await currentSession();
  if (!session) return 0;

  const remaining: PendingResult[] = [];
  let sent = 0;
  for (const entry of queue) {
    try {
      const request = buildUpsertRequest(entry, session.user.id);
      const response = await supabaseFetch(
        request.path,
        { method: 'POST', headers: request.headers, body: request.body },
        session.accessToken,
      );
      if (response.ok) sent += 1;
      else remaining.push(entry);
    } catch {
      remaining.push(entry);
    }
  }
  saveQueue(remaining);
  return sent;
}

export function toBoardRows(rows: LeaderboardRow[], userId: string | null): BoardRow[] {
  return rows.map((row, index) => ({
    rank: index + 1,
    name: row.display_name?.trim() || 'player',
    steps: row.steps,
    par: row.par,
    isYou: userId !== null && row.user_id === userId,
  }));
}

async function countRows(dateKey: string, extra = ''): Promise<number | null> {
  const session = await currentSession();
  const response = await supabaseFetch(
    `/rest/v1/daily_leaderboard?select=user_id&puzzle_date=eq.${dateKey}${extra}`,
    { headers: { Prefer: 'count=exact', Range: '0-0' } },
    session?.accessToken ?? null,
  );
  if (!response.ok) return null;
  const range = response.headers.get('content-range') ?? '';
  const total = Number(range.split('/')[1]);
  return Number.isFinite(total) ? total : null;
}

/** Fallback rank when the count header is not readable in the browser. */
async function rankFromList(dateKey: string, userId: string): Promise<number | null> {
  const session = await currentSession();
  const response = await supabaseFetch(
    `/rest/v1/daily_leaderboard?select=user_id&puzzle_date=eq.${dateKey}&order=steps.asc,seconds.asc&limit=1000`,
    {},
    session?.accessToken ?? null,
  );
  if (!response.ok) return null;
  const list = (await response.json()) as { user_id: string }[];
  const index = list.findIndex((row) => row.user_id === userId);
  return index >= 0 ? index + 1 : null;
}

/**
 * Today's top 25, ordered by steps then seconds, plus the player's own rank
 * when they sit outside the top 25.
 */
export async function fetchBoard(dateKey: string, userId: string | null): Promise<BoardView> {
  const session = await currentSession();
  const response = await supabaseFetch(
    `/rest/v1/daily_leaderboard?select=${SELECT}&puzzle_date=eq.${dateKey}&order=steps.asc,seconds.asc&limit=25`,
    {},
    session?.accessToken ?? null,
  );
  if (!response.ok) throw new Error('The leaderboard could not be read.');
  const rows = (await response.json()) as LeaderboardRow[];
  const boardRows = toBoardRows(rows, userId);

  let rank: number | null = null;
  const own = boardRows.find((row) => row.isYou);
  if (own) rank = own.rank;

  let total = rows.length;
  if (rows.length >= 25) {
    total = (await countRows(dateKey)) ?? rows.length;
  }

  if (rank === null && userId) {
    const mine = rows.find((row) => row.user_id === userId);
    if (!mine) {
      const ownResponse = await supabaseFetch(
        `/rest/v1/daily_leaderboard?select=steps,seconds&puzzle_date=eq.${dateKey}&user_id=eq.${encodeURIComponent(userId)}`,
        {},
        session?.accessToken ?? null,
      );
      if (ownResponse.ok) {
        const ownRows = (await ownResponse.json()) as { steps: number; seconds: number }[];
        const row = ownRows[0];
        if (row) {
          const better = await countRows(
            dateKey,
            `&or=(steps.lt.${row.steps},and(steps.eq.${row.steps},seconds.lt.${row.seconds}))`,
          );
          rank = better === null ? await rankFromList(dateKey, userId) : better + 1;
          if (rank !== null && total < rank) total = rank;
        }
      }
    }
  }

  return { rows: boardRows, rank, total };
}
