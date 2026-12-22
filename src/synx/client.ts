// Talks to Synx, the server that holds the music. The player is served from the same Synx site,
// so requests go to the same origin and carry the Synx sign-in cookie. A pasted music key is a fallback
// for a player running somewhere else.

export const SYNX = ((import.meta.env.VITE_SYNX_URL as string) || '').replace(/\/$/, ''); // empty = same site
const KEY_STORAGE = 'synx_music_key';

export type Song = { id: string; name: string; size: number; mime: string; modified?: string; art?: string };
export type Album = { id: string; name: string; artist: string | null; songs: Song[] };
export type Library = { albums: Album[]; artists: { name: string; albums: string[] }[] };
export type Playlist = { id: string; name: string; songs: string[] };

export const getKey = (): string | null => localStorage.getItem(KEY_STORAGE);
export const setKey = (key: string) => localStorage.setItem(KEY_STORAGE, key.trim());
export const clearKey = () => localStorage.removeItem(KEY_STORAGE);

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = getKey();
  const headers: Record<string, string> = {
    ...((init.headers as Record<string, string>) || {}),
    'Content-Type': 'application/json',
  };
  if (key) headers.Authorization = `Bearer ${key}`;

  const res = await fetch(`${SYNX}/api${path}`, {
    ...init,
    headers,
    credentials: 'same-origin',
  });
  // A page of HTML here means the request never reached Synx, so the build has no Synx address.
  if (!(res.headers.get('content-type') || '').includes('application/json')) {
    throw new Error(
      SYNX
        ? 'Synx did not answer with music data. Check that Synx is running and that VITE_SYNX_URL is right.'
        : 'This build has no Synx address. Add VITE_SYNX_URL on the Spotimix Render service, then redeploy.'
    );
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('Sign in to Synx to use your music.');
    throw new Error(body.error || `Synx returned ${res.status}`);
  }
  return res.json() as Promise<T>;
}

// Songs and library
export async function listSongs(): Promise<Song[]> {
  return (await call<{ songs: Song[] }>('/music/songs')).songs;
}

export function getLibrary(): Promise<Library> {
  return call<Library>('/music/library');
}

// Play link for a song. The link is stable, so the browser and the service worker can cache it.
export async function playUrl(songId: string): Promise<string> {
  return (await call<{ url: string }>(`/music/songs/${encodeURIComponent(songId)}/link`)).url;
}

// Cover image link, read from the song's own tags. Null when the song has no embedded picture.
export async function coverUrl(songId: string): Promise<string | null> {
  try {
    return (await call<{ url: string }>(`/music/songs/${encodeURIComponent(songId)}/cover`)).url;
  } catch {
    return null;
  }
}

// Playlists: one saved list in your drive
export async function getPlaylists(): Promise<Playlist[]> {
  return (await call<{ playlists: Playlist[] }>('/music/playlists')).playlists;
}

export async function savePlaylists(playlists: Playlist[]): Promise<void> {
  await call('/music/playlists', { method: 'PUT', body: JSON.stringify({ playlists }) });
}
