// Talks to Synx, the server that holds the music. The player is served from the same Synx site,
// so requests go to the same origin and carry the Synx sign-in cookie. A pasted music key is a fallback
// for a player running somewhere else.

// The Synx address. Empty means the same site. A bare host like synx.ddns.net gets https:// added.
const rawSynx = ((import.meta.env.VITE_SYNX_URL as string) || '').trim().replace(/\/+$/, '');
export const SYNX = rawSynx && !/^https?:\/\//i.test(rawSynx) ? `https://${rawSynx}` : rawSynx;
const KEY_STORAGE = 'synx_music_key';

export type Song = { id: string; name: string; size: number; mime: string; modified?: string; art?: string };
export type Album = { id: string; name: string; artist: string | null; songs: Song[] };
export type Library = { albums: Album[]; artists: { name: string; albums: string[] }[] };
export type Playlist = { id: string; name: string; songs: string[] };
export type RecentPlay = { id: string; name: string; at: string };

export const getKey = (): string | null => localStorage.getItem(KEY_STORAGE);
export const setKey = (key: string) => localStorage.setItem(KEY_STORAGE, key.trim());
export const clearKey = () => localStorage.removeItem(KEY_STORAGE);

// A file name shown as a song title: "03. Song Title.mp3" becomes "Song Title".
// The extension and a leading track number are removed. Names without them are left as they are.
export const cleanName = (file: string): string => {
  const noExt = file.replace(/\.[a-z0-9]{2,4}$/i, '');
  const noNumber = noExt.replace(/^\s*\d{1,3}\s*[.)_-]\s+/, '').trim();
  return noNumber || file;
};

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const key = getKey();
  const headers: Record<string, string> = {
    ...((init.headers as Record<string, string>) || {}),
    'Content-Type': 'application/json',
  };
  if (key) headers.Authorization = `Bearer ${key}`;

  const url = `${SYNX}/api${path}`;
  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'same-origin',
  });
  // Synx always answers with JSON. Anything else means the request did not reach Synx.
  const type = res.headers.get('content-type') || 'no content type';
  if (!type.includes('application/json')) {
    throw new Error(
      SYNX
        ? `Spotimix asked ${url} and got a web page (${type}) instead of music data. Check VITE_SYNX_URL.`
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

// Songs and library. Names are cleaned here, once, so every screen shows the same title.
export async function listSongs(): Promise<Song[]> {
  const songs = (await call<{ songs: Song[] }>('/music/songs')).songs;
  return songs.map((s) => ({ ...s, name: cleanName(s.name) }));
}

export async function getLibrary(): Promise<Library> {
  const lib = await call<Library>('/music/library');
  return {
    ...lib,
    albums: lib.albums.map((al) => ({
      ...al,
      songs: al.songs.map((s) => ({ ...s, name: cleanName(s.name) })),
    })),
  };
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

// Tells Synx a song started, for "Jump back in" and the top sections. Failures are ignored: playback must never wait on this.
export function recordPlay(song: Song): void {
  call('/music/played', { method: 'POST', body: JSON.stringify({ id: song.id, name: song.name }) }).catch(() => {});
}

// The latest distinct songs played, newest first.
export async function getRecent(limit = 20): Promise<RecentPlay[]> {
  return (await call<{ recent: RecentPlay[] }>(`/music/recent?limit=${limit}`)).recent;
}

export type UploadResult = { id: string; name: string; size: number };

// Sends one song to your Synx drive, into Music/<artist>/<album> when those are given.
// Needs a music key with send permission, or your Synx sign-in.
export function uploadSong(
  file: File,
  folder: { artist?: string; album?: string },
  onProgress: (fraction: number) => void
): Promise<UploadResult> {
  const parts = [folder.artist, folder.album].map((p) => (p || '').trim()).filter(Boolean);
  const query = `name=${encodeURIComponent(file.name)}${
    parts.length ? `&folder=${encodeURIComponent(parts.join('/'))}` : ''
  }`;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${SYNX}/api/music/upload?${query}`);
    xhr.withCredentials = true;
    const key = getKey();
    if (key) xhr.setRequestHeader('Authorization', `Bearer ${key}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: any = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && body) resolve(body as UploadResult);
      else if (body?.error) reject(new Error(body.error));
      else if (xhr.status === 401) reject(new Error('Add a music key with send permission, or sign in to Synx.'));
      else reject(new Error(`Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Could not reach Synx. Check VITE_SYNX_URL.'));
    xhr.send(file);
  });
}

// Playlists: one saved list in your drive
export async function getPlaylists(): Promise<Playlist[]> {
  return (await call<{ playlists: Playlist[] }>('/music/playlists')).playlists;
}

export async function savePlaylists(playlists: Playlist[]): Promise<void> {
  await call('/music/playlists', { method: 'PUT', body: JSON.stringify({ playlists }) });
}
