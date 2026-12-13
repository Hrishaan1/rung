import { currentSession, supabaseFetch } from './supabase';

export const NAME_MIN = 2;
export const NAME_MAX = 20;

const ALLOWED = /^[\p{L}\p{N}][\p{L}\p{N} ._'’-]*$/u;

export type NameCheck = { ok: true; value: string } | { ok: false; error: string };

/** Display names: 2 to 20 characters, trimmed, letters and numbers first. */
export function validateDisplayName(raw: string): NameCheck {
  const value = raw.trim().replace(/\s+/g, ' ');
  if (value.length < NAME_MIN) return { ok: false, error: 'Use at least 2 characters.' };
  if (value.length > NAME_MAX) return { ok: false, error: 'Use 20 characters or fewer.' };
  if (!ALLOWED.test(value)) {
    return { ok: false, error: 'Use letters, numbers, spaces, - _ . or ’.' };
  }
  return { ok: true, value };
}

export async function fetchDisplayName(userId: string): Promise<string | null> {
  const session = await currentSession();
  if (!session) return null;
  try {
    const response = await supabaseFetch(
      `/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=display_name`,
      {},
      session.accessToken,
    );
    if (!response.ok) return null;
    const rows = (await response.json()) as { display_name?: string }[];
    return rows[0]?.display_name ?? null;
  } catch {
    return null;
  }
}

export type SaveNameResult =
  | { ok: true; name: string }
  | { ok: false; error: string; taken: boolean };

/**
 * One row per player: the trigger makes the profile, this upsert renames it.
 * A duplicate name comes back as a unique violation (23505) and is reported
 * inline rather than thrown.
 */
export async function saveDisplayName(userId: string, raw: string): Promise<SaveNameResult> {
  const check = validateDisplayName(raw);
  if (!check.ok) return { ok: false, error: check.error, taken: false };

  const session = await currentSession();
  if (!session) {
    return { ok: false, error: 'Sign in first, then save a name.', taken: false };
  }

  try {
    const response = await supabaseFetch(
      '/rest/v1/profiles?on_conflict=id',
      {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify({ id: userId, display_name: check.value }),
      },
      session.accessToken,
    );
    if (response.ok) return { ok: true, name: check.value };

    const body = (await response.json().catch(() => ({}))) as { code?: string; message?: string };
    if (body.code === '23505' || response.status === 409) {
      return { ok: false, error: 'That name is taken. Try another.', taken: true };
    }
    return { ok: false, error: 'The name could not be saved. Try again.', taken: false };
  } catch {
    return { ok: false, error: 'No connection. Try again when you are online.', taken: false };
  }
}
