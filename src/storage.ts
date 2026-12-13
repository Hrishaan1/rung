export interface DayRecord {
  steps: number;
  par: number;
  hints: number;
  seconds?: number;
  path: string[];
}

export interface Store {
  version: 1;
  streak: number;
  best: number | null;
  played: number;
  hintsTotal: number;
  practiceSolved: number;
  lastDaily: string | null;
  daily: Record<string, DayRecord>;
}

const KEY = 'rung:v1';
const DAY_MS = 86_400_000;

export function emptyStore(): Store {
  return {
    version: 1,
    streak: 0,
    best: null,
    played: 0,
    hintsTotal: 0,
    practiceSolved: 0,
    lastDaily: null,
    daily: {},
  };
}

export function loadStore(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<Store>;
    return { ...emptyStore(), ...parsed, daily: parsed.daily ?? {} };
  } catch {
    return emptyStore();
  }
}

export function saveStore(store: Store): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* storage may be blocked; the game still plays */
  }
}

export function dateKeyOf(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function previousDateKey(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setTime(date.getTime() - DAY_MS);
  return dateKeyOf(date);
}

export interface SolveInput {
  dateKey: string;
  steps: number;
  par: number;
  hints: number;
  seconds: number;
  path: string[];
}

/** Keep only today and yesterday of daily records; the log stays small. */
function trimDaily(daily: Record<string, DayRecord>, today: string): Record<string, DayRecord> {
  const yesterday = previousDateKey(today);
  const kept: Record<string, DayRecord> = {};
  for (const [key, value] of Object.entries(daily)) {
    if (key === today || key === yesterday) kept[key] = value;
  }
  return kept;
}

export function recordDailySolve(store: Store, input: SolveInput): Store {
  const already = store.daily[input.dateKey];
  const next: Store = { ...store, daily: { ...store.daily } };
  next.daily[input.dateKey] = {
    steps: input.steps,
    par: input.par,
    hints: input.hints,
    seconds: input.seconds,
    path: input.path,
  };
  next.daily = trimDaily(next.daily, input.dateKey);

  if (already) return next;

  next.played += 1;
  next.hintsTotal += input.hints;
  next.best = next.best === null ? input.steps : Math.min(next.best, input.steps);
  next.streak =
    store.lastDaily === previousDateKey(input.dateKey)
      ? store.streak + 1
      : store.lastDaily === input.dateKey
        ? store.streak
        : 1;
  next.lastDaily = input.dateKey;
  return next;
}

export function recordPracticeSolve(store: Store, hints: number): Store {
  return {
    ...store,
    practiceSolved: store.practiceSolved + 1,
    hintsTotal: store.hintsTotal + hints,
  };
}
