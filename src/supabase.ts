import { SUPABASE_KEY, SUPABASE_URL } from './config';

export interface AuthUser {
  id: string;
  email: string | null;
  isAnonymous: boolean;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  user: AuthUser;
}

const SESSION_KEY = 'rung:auth:v1';
const PKCE_KEY = 'rung:pkce:v1';

interface TokenPayload {
  access_token: string;
  refresh_token: string;
  expires_in?: number;
  user?: { id: string; email?: string | null; is_anonymous?: boolean };
}

function toSession(payload: TokenPayload): AuthSession {
  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresAt: Date.now() + (payload.expires_in ?? 3600) * 1000,
    user: {
      id: payload.user?.id ?? '',
      email: payload.user?.email ?? null,
      isAnonymous: payload.user?.is_anonymous ?? false,
    },
  };
}

export function loadSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed.accessToken || !parsed.user?.id) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(session: AuthSession | null): void {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage may be blocked; the game still plays */
  }
}

export async function supabaseFetch(
  path: string,
  init: RequestInit = {},
  token?: string | null,
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('apikey', SUPABASE_KEY);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return fetch(`${SUPABASE_URL}${path}`, { ...init, headers });
}

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function createPkce(): Promise<{ verifier: string; challenge: string }> {
  const random = new Uint8Array(32);
  crypto.getRandomValues(random);
  const verifier = base64Url(random);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

/**
 * Anonymous sign-in needs the provider switched on in the Supabase project.
 * When it is off the call fails cleanly and the caller shows the email path.
 */
export async function signInAnonymously(): Promise<'ok' | 'disabled' | 'error'> {
  try {
    const response = await supabaseFetch('/auth/v1/signup', { method: 'POST', body: '{}' });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error_code?: string;
        msg?: string;
      };
      const disabled =
        body.error_code === 'anonymous_provider_disabled' ||
        /anonymous/i.test(body.msg ?? '');
      return disabled ? 'disabled' : 'error';
    }
    const payload = (await response.json()) as TokenPayload;
    if (!payload.access_token || !payload.user?.id) return 'error';
    saveSession(toSession(payload));
    return 'ok';
  } catch {
    return 'error';
  }
}

export async function sendMagicLink(
  email: string,
  redirectTo: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { verifier, challenge } = await createPkce();
    const response = await supabaseFetch(
      `/auth/v1/otp?redirect_to=${encodeURIComponent(redirectTo)}`,
      {
        method: 'POST',
        body: JSON.stringify({
          email,
          create_user: true,
          code_challenge: challenge,
          code_challenge_method: 's256',
          gotrue_meta_security: {},
        }),
      },
    );
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        msg?: string;
        error_description?: string;
      };
      return {
        ok: false,
        error: body.msg ?? body.error_description ?? 'The link could not be sent.',
      };
    }
    try {
      localStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, at: Date.now() }));
    } catch {
      /* the link still works if the verifier is lost; the player can ask again */
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'No connection. Try again when you are online.' };
  }
}

function readPkce(): string | null {
  try {
    const raw = localStorage.getItem(PKCE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { verifier?: string };
    return parsed.verifier ?? null;
  } catch {
    return null;
  }
}

function clearPkce(): void {
  try {
    localStorage.removeItem(PKCE_KEY);
  } catch {
    /* ignore */
  }
}

async function sessionFromToken(token: string, refreshToken: string, expiresIn: number) {
  const response = await supabaseFetch('/auth/v1/user', {}, token);
  if (!response.ok) return null;
  const user = (await response.json()) as {
    id: string;
    email?: string | null;
    is_anonymous?: boolean;
  };
  const session: AuthSession = {
    accessToken: token,
    refreshToken,
    expiresAt: Date.now() + expiresIn * 1000,
    user: { id: user.id, email: user.email ?? null, isAnonymous: user.is_anonymous ?? false },
  };
  saveSession(session);
  return session;
}

/**
 * Reads the magic-link return. Supabase can hand back a PKCE code, a token
 * hash, or implicit tokens in the fragment; all three are handled here.
 */
export async function handleAuthRedirect(): Promise<'signed-in' | 'none' | 'failed'> {
  if (typeof window === 'undefined') return 'none';
  const url = new URL(window.location.href);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  const hasAuth =
    url.searchParams.has('code') ||
    url.searchParams.has('token_hash') ||
    hash.has('access_token') ||
    url.searchParams.has('error') ||
    url.searchParams.has('error_description');
  if (!hasAuth) return 'none';

  const clean = () => {
    const params = new URLSearchParams(url.search);
    for (const key of ['code', 'token_hash', 'type', 'error', 'error_code', 'error_description']) {
      params.delete(key);
    }
    const search = params.toString();
    window.history.replaceState({}, '', `${url.pathname}${search ? `?${search}` : ''}`);
  };

  try {
    const code = url.searchParams.get('code');
    if (code) {
      const verifier = readPkce();
      if (verifier) {
        const response = await supabaseFetch('/auth/v1/token?grant_type=pkce', {
          method: 'POST',
          body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
        });
        if (response.ok) {
          const payload = (await response.json()) as TokenPayload;
          saveSession(toSession(payload));
          clearPkce();
          clean();
          return 'signed-in';
        }
      }
      clean();
      return 'failed';
    }

    const tokenHash = url.searchParams.get('token_hash');
    const type = url.searchParams.get('type');
    if (tokenHash && type) {
      const response = await supabaseFetch(
        `/auth/v1/verify?token=${encodeURIComponent(tokenHash)}&type=${encodeURIComponent(type)}`,
        { method: 'POST', body: '{}' },
      );
      if (response.ok) {
        const payload = (await response.json()) as TokenPayload;
        saveSession(toSession(payload));
        clean();
        return 'signed-in';
      }
      clean();
      return 'failed';
    }

    const accessToken = hash.get('access_token');
    if (accessToken) {
      const session = await sessionFromToken(
        accessToken,
        hash.get('refresh_token') ?? '',
        Number(hash.get('expires_in') ?? 3600),
      );
      clean();
      return session !== null ? 'signed-in' : 'failed';
    }
  } catch {
    clean();
    return 'failed';
  }

  clean();
  return 'failed';
}

let refreshing: Promise<AuthSession | null> | null = null;

async function refreshSession(session: AuthSession): Promise<AuthSession | null> {
  try {
    const response = await supabaseFetch('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: session.refreshToken }),
    });
    if (!response.ok) {
      saveSession(null);
      return null;
    }
    const payload = (await response.json()) as TokenPayload;
    const next = toSession(payload);
    saveSession(next);
    return next;
  } catch {
    return session;
  }
}

/** The current session, refreshed when it is close to expiry. */
export async function currentSession(): Promise<AuthSession | null> {
  const session = loadSession();
  if (!session) return null;
  if (session.expiresAt - 60_000 > Date.now()) return session;
  if (!refreshing) {
    refreshing = refreshSession(session).finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

export async function signOut(): Promise<void> {
  const session = loadSession();
  saveSession(null);
  if (!session) return;
  try {
    await supabaseFetch('/auth/v1/logout', { method: 'POST' }, session.accessToken);
  } catch {
    /* signing out locally is enough */
  }
}
