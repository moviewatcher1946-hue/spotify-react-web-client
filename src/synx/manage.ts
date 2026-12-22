// Removing songs from your Synx drive. Needs a music key with send permission, or your Synx sign-in.
import { SYNX, getKey } from './client';

export type DeleteResult = { deleted: number; skipped: { id: string; reason: string }[] };

export async function deleteSongs(ids: string[]): Promise<DeleteResult> {
  const key = getKey();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${SYNX}/api/music/delete`, {
    method: 'POST',
    headers,
    credentials: 'same-origin',
    body: JSON.stringify({ ids }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Synx returned ${res.status}`);
  return body as DeleteResult;
}
