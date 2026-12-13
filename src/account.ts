import { dateKeyOf } from './storage';
import { fetchDisplayName, saveDisplayName, validateDisplayName } from './profile';
import {
  enqueueResult,
  fetchBoard,
  flushQueue,
  loadQueue,
  saveQueue,
  type BoardView,
  type PendingResult,
} from './results';
import {
  handleAuthRedirect,
  loadSession,
  sendMagicLink,
  signInAnonymously,
  signOut,
  type AuthSession,
} from './supabase';

type FormName = 'none' | 'name' | 'email';
type BoardState = 'idle' | 'loading' | 'ready' | 'error';

function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Rung: missing #${id}`);
  return node as T;
}

const el = {
  panels: byId('panels'),
  scrim: byId('scrim'),
  playerPanel: byId('player-panel'),
  boardPanel: byId('board-panel'),
  playerName: byId('player-name'),
  playerNote: byId('player-note'),
  playerActions: byId('player-actions'),
  nameForm: byId<HTMLFormElement>('name-form'),
  nameInput: byId<HTMLInputElement>('name-input'),
  nameError: byId('name-error'),
  emailForm: byId<HTMLFormElement>('email-form'),
  emailInput: byId<HTMLInputElement>('email-input'),
  emailError: byId('email-error'),
  boardList: byId<HTMLOListElement>('board-list'),
  boardEmpty: byId('board-empty'),
  boardNote: byId('board-note'),
  boardRank: byId('board-rank'),
  openBoard: byId<HTMLButtonElement>('open-board'),
  openPlayer: byId<HTMLButtonElement>('open-player'),
};

let session: AuthSession | null = null;
let displayName: string | null = null;
let board: BoardView | null = null;
let boardState: BoardState = 'idle';
let openForm: FormName = 'none';
let nameError = '';
let emailError = '';
let notice = '';

function noteText(): string {
  if (notice) return notice;
  if (!session) return 'Sign in with an email link to join the daily board.';
  if (session.user.isAnonymous) {
    return 'Saved on this device. Add an email to keep your record on other devices.';
  }
  return session.user.email ?? 'Signed in.';
}

function actionButton(label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'act';
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

function renderPlayer(): void {
  el.playerName.textContent = displayName ?? (session ? 'player' : 'Guest');
  el.playerNote.textContent = noteText();

  const actions: HTMLButtonElement[] = [];
  if (session) {
    actions.push(
      actionButton('Change name', () => {
        openForm = openForm === 'name' ? 'none' : 'name';
        nameError = '';
        renderPlayer();
        if (openForm === 'name') el.nameInput.focus();
      }),
    );
    if (session.user.isAnonymous) {
      actions.push(
        actionButton('Save your name', () => {
          openForm = openForm === 'email' ? 'none' : 'email';
          emailError = '';
          renderPlayer();
          if (openForm === 'email') el.emailInput.focus();
        }),
      );
    } else {
      actions.push(
        actionButton('Sign out', () => {
          void signOut().then(() => {
            session = null;
            displayName = null;
            notice = 'Signed out. Your record stays on this device.';
            openForm = 'none';
            renderPlayer();
            void refreshBoard();
          });
        }),
      );
    }
  } else {
    actions.push(
      actionButton('Sign in with email', () => {
        openForm = openForm === 'email' ? 'none' : 'email';
        emailError = '';
        renderPlayer();
        if (openForm === 'email') el.emailInput.focus();
      }),
    );
  }
  el.playerActions.replaceChildren(...actions);

  el.nameForm.hidden = openForm !== 'name';
  el.emailForm.hidden = openForm !== 'email';
  el.nameError.textContent = nameError;
  el.emailError.textContent = emailError;
  if (openForm === 'name' && document.activeElement !== el.nameInput) {
    el.nameInput.value = displayName ?? '';
  }
}

function renderBoard(): void {
  el.boardList.replaceChildren();
  const rows = board?.rows ?? [];
  for (const row of rows) {
    const item = document.createElement('li');
    if (row.isYou) item.classList.add('is-you');

    const rank = document.createElement('span');
    rank.className = 'rank';
    rank.textContent = String(row.rank).padStart(2, '0');

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = row.name;

    const score = document.createElement('span');
    score.className = 'score';
    score.textContent = `${row.steps} / par ${row.par}`;

    item.append(rank, name, score);
    el.boardList.append(item);
  }

  el.boardEmpty.hidden = !(boardState === 'ready' && rows.length === 0);
  if (boardState === 'loading') {
    el.boardNote.textContent = 'Reading the ledger…';
  } else if (boardState === 'error') {
    el.boardNote.textContent = 'The board is offline. Your result is saved.';
  } else if (rows.length > 0) {
    el.boardNote.textContent = 'Top 25 · steps, then time.';
  } else {
    el.boardNote.textContent = '';
  }

  const rank = board?.rank ?? null;
  if (rank !== null && rank > 25) {
    const total = board?.total ?? rank;
    el.boardRank.textContent = `Your rank: ${rank} of ${total}.`;
    el.boardRank.hidden = false;
  } else {
    el.boardRank.hidden = true;
    el.boardRank.textContent = '';
  }
}

async function refreshBoard(): Promise<void> {
  boardState = 'loading';
  renderBoard();
  try {
    board = await fetchBoard(dateKeyOf(new Date()), session?.user.id ?? null);
    boardState = 'ready';
  } catch {
    boardState = 'error';
  }
  renderBoard();
}

function openPanel(which: 'board' | 'player'): void {
  el.panels.classList.add('is-open');
  el.scrim.hidden = false;
  el.boardPanel.classList.toggle('is-open', which === 'board');
  el.playerPanel.classList.toggle('is-open', which === 'player');
  if (which === 'board') void refreshBoard();
  const panel = which === 'board' ? el.boardPanel : el.playerPanel;
  panel.querySelector<HTMLButtonElement>('.panel-close')?.focus();
}

function closePanels(): void {
  el.panels.classList.remove('is-open');
  el.scrim.hidden = true;
  el.boardPanel.classList.remove('is-open');
  el.playerPanel.classList.remove('is-open');
}

function bindForms(): void {
  el.nameForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void submitName();
  });

  el.emailForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void submitEmail();
  });

  el.openBoard.addEventListener('click', () => openPanel('board'));
  el.openPlayer.addEventListener('click', () => openPanel('player'));
  el.scrim.addEventListener('click', closePanels);
  for (const button of document.querySelectorAll<HTMLButtonElement>('.panel-close')) {
    button.addEventListener('click', closePanels);
  }
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closePanels();
  });
}

async function submitName(): Promise<void> {
  if (!session) {
    nameError = 'Sign in first, then save a name.';
    renderPlayer();
    return;
  }
  const check = validateDisplayName(el.nameInput.value);
  if (!check.ok) {
    nameError = check.error;
    renderPlayer();
    return;
  }
  nameError = '';
  const result = await saveDisplayName(session.user.id, check.value);
  if (result.ok) {
    displayName = result.name;
    openForm = 'none';
    notice = 'Name saved.';
    renderPlayer();
    void refreshBoard();
    return;
  }
  nameError = result.error;
  renderPlayer();
}

async function submitEmail(): Promise<void> {
  const email = el.emailInput.value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    emailError = 'Enter an email address.';
    renderPlayer();
    return;
  }
  emailError = '';
  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const result = await sendMagicLink(email, redirectTo);
  if (result.ok) {
    openForm = 'none';
    notice = 'Check your email for the sign-in link.';
    emailError = '';
  } else {
    emailError = result.error ?? 'The link could not be sent.';
  }
  renderPlayer();
}

/** Called once on load: restore the session, then read the board. */
export async function initAccount(): Promise<void> {
  bindForms();
  session = loadSession();

  const redirected = await handleAuthRedirect();
  if (redirected === 'signed-in') {
    session = loadSession();
    notice = 'Signed in.';
  } else if (redirected === 'failed') {
    notice = 'That link did not work. Ask for a new one.';
  }

  if (!session) {
    const result = await signInAnonymously();
    if (result === 'ok') {
      session = loadSession();
    } else if (result === 'disabled') {
      notice = 'Sign in with an email link to join the daily board.';
    } else {
      notice = 'Offline. You can play now; your result is saved on this device.';
    }
  }

  if (session) {
    displayName = await fetchDisplayName(session.user.id);
    if (!displayName) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      displayName = await fetchDisplayName(session.user.id);
    }
  }

  renderPlayer();
  renderBoard();
  void flushQueue().finally(() => {
    void refreshBoard();
  });

  window.addEventListener('online', () => {
    void flushQueue().finally(() => {
      void refreshBoard();
    });
  });
}

/** A solved daily ladder: queue it, then send it when the network allows. */
export function recordDailyResult(entry: PendingResult): void {
  saveQueue(enqueueResult(loadQueue(), entry));
  void flushQueue().finally(() => {
    void refreshBoard();
  });
}
