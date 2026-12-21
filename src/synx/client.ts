// Talks to Synx, the server that holds the music. The player keeps its music key in this browser.
// Synx checks the key on every request. Nothing from Spotify is used here.

export const SYNX = 'https://synx.ddns.net';
const KEY_STORAGE = 'synx_music_key';

export type Song = { id: string; name: string; size: number; mime: string; modified?: string };
export type Album = { id: string; name: string; artist: string | null; songs: Song[] };
export type Library = { albums: Album[]; artists: { name: string; albums: string[] }[] };
export type Playlist = { id: string; name: string; songs: string[] };

export const getKey = (): string | null => localStorage.getItem(KEY_STORAGE);
export const setKey = (key: string) => localStorage.setItem(KEY_STORAGE, key.trim());
export const clearKey = () => localStorage.removeItem(KEY_STORAGE);

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = getKey();
  if (!key) throw new Error('Add your Synx music key in Settings.');
  const res = await fetch(`${SYNX}/api${path}`, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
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

// Cover image link, or null when the song's folder has no cover.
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
