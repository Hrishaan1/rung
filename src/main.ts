import './style.css';
import { PUZZLES } from './data/puzzles';
import { PRACTICE_POOL } from './data/practice';
import { ADSENSE_CLIENT, ADSENSE_SLOT } from './config';
import {
  checkStep,
  countSteps,
  firstWrongPosition,
  isSolved,
  nextOptimalStep,
  pickPracticePair,
  WORD_LENGTH,
  type PracticePair,
  type StepProblem,
} from './game';
import { buildShareText, copyText, formatDateShort } from './share';
import { initAccount, recordDailyResult } from './account';
import {
  dateKeyOf,
  loadStore,
  recordDailySolve,
  recordPracticeSolve,
  saveStore,
  type Store,
} from './storage';

const DAY_MS = 86_400_000;
const LAUNCH_UTC = Date.UTC(2026, 0, 1);
const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');

type Mode = 'daily' | 'practice';

interface Session {
  mode: Mode;
  dateKey: string;
  issue: number;
  start: string;
  target: string;
  par: number;
  path: string[];
  hintRows: Set<number>;
  hints: number;
  selected: number;
  solved: boolean;
  fresh: number | null;
  startedAt: number;
}

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Rung: missing #${id}`);
  return node as T;
}

const el = {
  issueDate: byId('issue-date'),
  puzzleNo: byId('puzzle-no'),
  targetWord: byId('target-word'),
  parNote: byId('par-note'),
  ladder: byId<HTMLOListElement>('ladder'),
  ladderScroll: byId('ladder-scroll'),
  status: byId('status'),
  undo: byId<HTMLButtonElement>('undo'),
  hint: byId<HTMLButtonElement>('hint'),
  share: byId<HTMLButtonElement>('share'),
  shareAgain: byId<HTMLButtonElement>('share-again'),
  again: byId<HTMLButtonElement>('again'),
  result: byId('result'),
  verdict: byId('verdict'),
  compare: byId('compare'),
  keys: byId('keys'),
  dock: byId('dock'),
  slotNote: byId('slot-note'),
  modes: Array.from(document.querySelectorAll<HTMLButtonElement>('.mode')),
  statStreak: byId('stat-streak'),
  statBest: byId('stat-best'),
  statPlayed: byId('stat-played'),
  statHints: byId('stat-hints'),
  statPractice: byId('stat-practice'),
  adSlot: byId('ad-slot'),
  adBox: byId('ad-box'),
};

let store: Store = loadStore();
let session: Session = dailySession();

function localDayIndex(date: Date): number {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}

function issueNumberFor(date: Date): number {
  return localDayIndex(date) - LAUNCH_UTC / DAY_MS + 1;
}

function dailySession(now = new Date()): Session {
  const index = ((localDayIndex(now) % PUZZLES.length) + PUZZLES.length) % PUZZLES.length;
  const puzzle = PUZZLES[index];
  const dateKey = dateKeyOf(now);
  const saved = store.daily[dateKey];
  const base: Session = {
    mode: 'daily',
    dateKey,
    issue: issueNumberFor(now),
    start: puzzle.start,
    target: puzzle.target,
    par: puzzle.par,
    path: [puzzle.start],
    hintRows: new Set<number>(),
    hints: 0,
    selected: firstWrongPosition(puzzle.start, puzzle.target),
    solved: false,
    fresh: null,
    startedAt: Date.now(),
  };
  if (saved && saved.path && saved.path[0] === puzzle.start) {
    const path = saved.path.filter((word) => word.length === WORD_LENGTH);
    if (path.length > 0) {
      base.path = path;
      base.hints = saved.hints;
      base.solved = path[path.length - 1] === puzzle.target;
      base.selected = firstWrongPosition(path[path.length - 1], puzzle.target);
    }
  }
  return base;
}

function practiceSession(pair: PracticePair): Session {
  return {
    mode: 'practice',
    dateKey: dateKeyOf(new Date()),
    issue: 0,
    start: pair.start,
    target: pair.target,
    par: pair.par,
    path: [pair.start],
    hintRows: new Set<number>(),
    hints: 0,
    selected: firstWrongPosition(pair.start, pair.target),
    solved: false,
    fresh: null,
    startedAt: Date.now(),
  };
}

function currentWord(): string {
  return session.path[session.path.length - 1];
}

function stepsTaken(): number {
  return countSteps(session.path);
}

function setStatus(message: string, isError = false): void {
  el.status.textContent = message;
  el.status.classList.toggle('is-error', isError);
}

const PROBLEM_TEXT: Record<StepProblem, string> = {
  length: 'Words here are five letters.',
  unknown: 'That word is not in the dictionary.',
  same: 'That letter is already in place.',
  many: 'Change one letter at a time.',
};

function reject(problem: StepProblem, word: string): void {
  const label = word.toUpperCase();
  setStatus(
    problem === 'unknown' ? `“${label}” is not in the dictionary.` : PROBLEM_TEXT[problem],
    true,
  );
  const live = el.ladder.querySelector('.is-live');
  if (live) {
    live.classList.remove('is-shaking');
    void (live as HTMLElement).offsetWidth;
    live.classList.add('is-shaking');
    window.setTimeout(() => live.classList.remove('is-shaking'), 260);
  }
}

function applyLetter(letter: string): void {
  if (session.solved) {
    setStatus('This ladder is finished. Check the result below.');
    return;
  }
  const from = currentWord();
  const to = from.slice(0, session.selected) + letter + from.slice(session.selected + 1);
  if (to === from) {
    setStatus('That letter is already there.');
    return;
  }
  const problem = checkStep(from, to);
  if (problem) {
    reject(problem, to);
    return;
  }
  commitStep(to, false);
}

function commitStep(word: string, fromHint: boolean): void {
  session.path.push(word);
  session.fresh = session.path.length - 1;
  if (fromHint) {
    session.hints += 1;
    session.hintRows.add(session.path.length - 1);
  }
  const finished = isSolved(session.path, session.target);
  if (finished) {
    session.solved = true;
    finish();
  } else {
    session.selected = firstWrongPosition(word, session.target);
    setStatus(fromHint ? 'One rung of an optimal ladder, inked in.' : '');
  }
  render();
}

function finish(): void {
  const steps = stepsTaken();
  const seconds = Math.max(1, Math.round((Date.now() - session.startedAt) / 1000));
  if (session.mode === 'daily') {
    store = recordDailySolve(store, {
      dateKey: session.dateKey,
      steps,
      par: session.par,
      hints: session.hints,
      seconds,
      path: session.path,
    });
    recordDailyResult({
      dateKey: session.dateKey,
      steps,
      par: session.par,
      hints: session.hints,
      seconds,
    });
  } else {
    store = recordPracticeSolve(store, session.hints);
  }
  saveStore(store);
  setStatus(`Solved in ${steps} ${steps === 1 ? 'step' : 'steps'}.`);
}

function undoStep(): void {
  if (session.solved) return;
  if (session.path.length <= 1) {
    setStatus('You are at the start word.');
    return;
  }
  session.path.pop();
  session.hintRows.delete(session.path.length);
  session.selected = firstWrongPosition(currentWord(), session.target);
  session.fresh = null;
  setStatus('One rung pulled back.');
  render();
}

function takeHint(): void {
  if (session.solved) return;
  const step = nextOptimalStep(currentWord(), session.target);
  if (!step) {
    setStatus('No ladder from this word. Pull back a rung.', true);
    return;
  }
  commitStep(step, true);
}

async function shareResult(): Promise<void> {
  if (!session.solved) return;
  const text = buildShareText({
    dateKey: session.dateKey,
    steps: stepsTaken(),
    par: session.par,
    hints: session.hints,
    practice: session.mode === 'practice',
  });
  const ok = await copyText(text);
  if (ok) {
    setStatus('Result copied. Paste it where you like.');
    return;
  }
  setStatus('Copy failed. Select the text below and copy it.', true);
  const box = document.createElement('textarea');
  box.value = text;
  box.className = 'share-fallback';
  box.rows = 5;
  el.result.append(box);
  box.select();
}

function compareLine(steps: number, par: number): string {
  if (steps === par) return 'Level with par.';
  if (steps < par) return `${par - steps} under par. Fine printing.`;
  return `${steps - par} over par.`;
}

function renderStats(): void {
  el.statStreak.textContent = String(store.streak);
  el.statBest.textContent = store.best === null ? '—' : String(store.best);
  el.statPlayed.textContent = String(store.played);
  el.statHints.textContent = String(store.hintsTotal);
  el.statPractice.textContent = String(store.practiceSolved);
}

function makeTile(letter: string, ghostLetter: string | null, live: boolean, position: number): HTMLElement {
  const tile = document.createElement(live ? 'button' : 'span');
  tile.className = 'tile';
  if (live) {
    const button = tile as HTMLButtonElement;
    button.type = 'button';
    button.setAttribute('aria-pressed', String(position === session.selected));
    button.setAttribute(
      'aria-label',
      `Letter ${position + 1}: ${letter.toUpperCase()}. Select this position.`,
    );
    if (position === session.selected) tile.classList.add('is-active');
    button.addEventListener('click', () => {
      session.selected = position;
      render();
      const next = el.ladder.querySelector<HTMLButtonElement>('.row.is-live .tile.is-active');
      next?.focus();
    });
  }
  if (ghostLetter) {
    const ghost = document.createElement('span');
    ghost.className = 'ghost';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.textContent = ghostLetter.toUpperCase();
    tile.append(ghost);
  }
  const glyph = document.createElement('span');
  glyph.className = 'glyph';
  glyph.textContent = letter.toUpperCase();
  tile.append(glyph);
  return tile;
}

function renderLadder(): void {
  const fragment = document.createDocumentFragment();
  session.path.forEach((word, index) => {
    const row = document.createElement('li');
    const live = !session.solved && index === session.path.length - 1;
    row.className = 'row';
    if (live) row.classList.add('is-live');
    if (index === 0) row.classList.add('is-first');
    if (session.solved && index === session.path.length - 1) row.classList.add('is-target');
    if (session.fresh === index) row.classList.add('is-fresh');

    const no = document.createElement('span');
    no.className = 'no';
    no.textContent = String(index).padStart(2, '0');
    no.setAttribute('aria-hidden', 'true');
    row.append(no);

    const tiles = document.createElement('div');
    tiles.className = 'tiles';
    const previous = index > 0 ? session.path[index - 1] : null;
    for (let position = 0; position < word.length; position += 1) {
      const ghost =
        previous && previous[position] !== word[position] ? previous[position] : null;
      tiles.append(makeTile(word[position], ghost, live, position));
    }
    row.append(tiles);

    const tag = document.createElement('span');
    tag.className = 'row-tag';
    if (session.hintRows.has(index)) tag.textContent = 'hint';
    else if (index === 0) tag.textContent = 'start';
    if (tag.textContent) row.append(tag);

    fragment.append(row);
  });

  if (!session.solved) {
    const next = document.createElement('li');
    next.className = 'row is-next';
    next.setAttribute('aria-hidden', 'true');
    const no = document.createElement('span');
    no.className = 'no';
    no.textContent = '··';
    next.append(no);
    const tiles = document.createElement('div');
    tiles.className = 'tiles';
    for (let position = 0; position < WORD_LENGTH; position += 1) {
      const slot = document.createElement('span');
      slot.className = 'tile is-empty';
      tiles.append(slot);
    }
    next.append(tiles);
    fragment.append(next);
  }

  el.ladder.replaceChildren(fragment);
  el.ladderScroll.scrollTop = el.ladderScroll.scrollHeight;
  session.fresh = null;
}

function render(): void {
  const daily = session.mode === 'daily';
  el.issueDate.textContent = formatDateShort(new Date());
  el.puzzleNo.textContent = daily ? String(session.issue).padStart(3, '0') : 'practice';
  el.modes.forEach((button) => {
    const on = button.dataset.mode === session.mode;
    button.classList.toggle('is-current', on);
    button.setAttribute('aria-pressed', String(on));
  });

  el.targetWord.textContent = session.target.toUpperCase();
  el.parNote.textContent = `par ${session.par}`;
  el.slotNote.textContent = `Position ${session.selected + 1} of ${WORD_LENGTH}`;

  renderLadder();
  renderStats();

  const steps = stepsTaken();
  el.undo.disabled = session.solved || session.path.length <= 1;
  el.hint.disabled = session.solved;
  el.share.disabled = !session.solved;
  el.shareAgain.disabled = !session.solved;

  el.result.hidden = !session.solved;
  el.dock.hidden = session.solved;
  if (session.solved) {
    el.verdict.textContent = `${steps} ${steps === 1 ? 'step' : 'steps'}, par ${session.par}.`;
    el.compare.textContent = compareLine(steps, session.par);
  }
  el.again.hidden = !(session.mode === 'practice' && session.solved);
}

function moveSelection(delta: number): void {
  session.selected = (session.selected + delta + WORD_LENGTH) % WORD_LENGTH;
  render();
}

function flashKey(letter: string): void {
  const key = el.keys.querySelector<HTMLButtonElement>(`.key[data-letter="${letter}"]`);
  if (!key) return;
  key.classList.add('is-down');
  window.setTimeout(() => key.classList.remove('is-down'), 120);
}

function buildKeys(): void {
  const fragment = document.createDocumentFragment();
  for (const letter of LETTERS) {
    const key = document.createElement('button');
    key.type = 'button';
    key.className = 'key';
    key.dataset.letter = letter;
    key.textContent = letter.toUpperCase();
    key.setAttribute('aria-label', `Letter ${letter.toUpperCase()}`);
    key.addEventListener('click', () => {
      applyLetter(letter);
      flashKey(letter);
    });
    fragment.append(key);
  }
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'key';
  del.dataset.slot = 'note';
  del.textContent = 'Del';
  del.setAttribute('aria-label', 'Delete the last rung');
  del.addEventListener('click', undoStep);
  fragment.append(del);
  el.keys.replaceChildren(fragment);
}

function bindControls(): void {
  el.undo.addEventListener('click', undoStep);
  el.hint.addEventListener('click', takeHint);
  el.share.addEventListener('click', () => void shareResult());
  el.shareAgain.addEventListener('click', () => void shareResult());

  el.again.addEventListener('click', () => {
    const pair = pickPracticePair(PRACTICE_POOL) ?? {
      start: PUZZLES[0].start,
      target: PUZZLES[0].target,
      par: PUZZLES[0].par,
    };
    session = practiceSession(pair);
    setStatus('');
    render();
  });

  el.modes.forEach((button) => {
    button.addEventListener('click', () => {
      const next = button.dataset.mode;
      if (next === session.mode) return;
      if (next === 'practice') {
        const pair = pickPracticePair(PRACTICE_POOL) ?? {
          start: PUZZLES[0].start,
          target: PUZZLES[0].target,
          par: PUZZLES[0].par,
        };
        session = practiceSession(pair);
        setStatus('Practice ladder. It does not touch your streak.');
      } else {
        session = dailySession();
        setStatus('');
      }
      render();
    });
  });

  window.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key;
    if (/^[a-zA-Z]$/.test(key)) {
      event.preventDefault();
      const letter = key.toLowerCase();
      applyLetter(letter);
      flashKey(letter);
    } else if (key === 'Backspace') {
      event.preventDefault();
      undoStep();
    } else if (key === 'ArrowRight' || key === 'ArrowLeft') {
      event.preventDefault();
      moveSelection(key === 'ArrowRight' ? 1 : -1);
    }
  });
}

function setupAd(): void {
  if (!ADSENSE_CLIENT) return;
  el.adSlot.hidden = false;
  const unit = document.createElement('ins');
  unit.className = 'adsbygoogle';
  unit.style.display = 'block';
  unit.dataset.adClient = ADSENSE_CLIENT;
  unit.dataset.adSlot = ADSENSE_SLOT;
  unit.dataset.adFormat = 'auto';
  unit.dataset.fullWidthResponsive = 'true';
  el.adBox.append(unit);

  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;
  document.head.append(script);

  try {
    const queue = ((window as unknown as { adsbygoogle?: unknown[] }).adsbygoogle ??= []);
    queue.push({});
  } catch {
    /* blocked by a privacy tool; the reserved space stays empty */
  }
}

function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* offline support is optional */
    });
  });
}

buildKeys();
bindControls();
setupAd();
render();
registerServiceWorker();
void initAccount();
