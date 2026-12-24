// The screens still ask for Spotify-shaped data (/me, /playlists, /albums, /artists, /search, /me/player...).
// This answers those requests from Synx: songs, library albums, playlists, and the Synx player.
// Likes are a playlist in Synx, so they follow you to every browser.
import * as synx from './client';
import * as player from './player';
import { getArtistImages } from './artists';
import { ARTISTS_DEFAULT_IMAGE, PLAYLIST_DEFAULT_IMAGE } from '../constants/spotify';

type Cache = { songs: synx.Song[]; library: synx.Library; playlists: synx.Playlist[] };
type Out = { status: number; data: any };

const safeJson = (s: string): any => {
  try {
    return s ? JSON.parse(s) : {};
  } catch {
    return { raw: s };
  }
};

const empty = (): Cache => ({ songs: [], library: { albums: [], artists: [] }, playlists: [] });

let cache: Cache | null = null;
let pending: Promise<Cache> | null = null;

const load = (): Promise<Cache> => {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = Promise.all([
      synx.listSongs(),
      synx.getLibrary(),
      synx.getPlaylists(),
      getArtistImages().catch((): Record<string, string> => ({})),
    ])
      .then(async ([songs, library, playlists, images]) => {
        // Each artist's photo, if you set one in Settings.
        const artists = Array.from(new Set(library.albums.map((al) => al.artist || 'Unknown artist'))).map((name) => ({
          name,
          image: images[name],
        }));
        const next: Cache = { songs, library: { ...library, artists: artists as any }, playlists };
        cache = next;
        await migrateLocalLikes(next).catch(() => {});
        return next;
      })
      .finally(() => {
        pending = null;
      });
  }
  return pending;
};

export const resetSynxCache = () => {
  cache = null;
};

// Album (and so artist) for a song, from the loaded library. Null until the library has loaded.
export const songMeta = (id: string): synx.Album | null => {
  if (!cache) return null;
  return indexOf(cache).albumOf.get(id) ?? null;
};

const persist = async () => {
  if (cache) await synx.savePlaylists(cache.playlists);
};

// Likes are one playlist in Synx, so they follow you to every browser.
const LIKED_ID = 'liked-songs';
const likedSet = (c: Cache): Set<string> => new Set(c.playlists.find((p) => p.id === LIKED_ID)?.songs ?? []);
const saveLiked = async (c: Cache, liked: Set<string>) => {
  const songs = Array.from(liked);
  const existing = c.playlists.find((p) => p.id === LIKED_ID);
  if (existing) existing.songs = songs;
  else c.playlists.push({ id: LIKED_ID, name: 'Liked Songs', songs });
  await persist();
};
// Likes saved in this browser before they moved to Synx are copied over once.
const migrateLocalLikes = async (c: Cache) => {
  const raw = localStorage.getItem('synx_liked');
  if (!raw) return;
  const liked = likedSet(c);
  (JSON.parse(raw) as string[]).forEach((id) => liked.add(id));
  await saveLiked(c, liked);
  localStorage.removeItem('synx_liked');
};
export const isLiked = (id: string): boolean => !!cache && likedSet(cache).has(id);

const idOf = (uri: string): string => String(uri).split(':').pop() || '';

const uriList = (b: any): string[] => {
  if (Array.isArray(b.uris)) return b.uris;
  if (Array.isArray(b.tracks)) return b.tracks.map((t: any) => t.uri);
  return [];
};

const indexOf = (c: Cache) => {
  const byId = new Map<string, synx.Song>();
  for (const s of c.songs) byId.set(s.id, s);
  const albumOf = new Map<string, synx.Album>();
  for (const a of c.library.albums) {
    for (const s of a.songs) {
      albumOf.set(s.id, a);
      if (!byId.has(s.id)) byId.set(s.id, s);
    }
  }
  return { byId, albumOf };
};

const artistObj = (name: string | null, art?: string) => {
  const label = name || 'Unknown artist';
  const id = encodeURIComponent(label);
  return {
    id,
    name: label,
    type: 'artist',
    uri: `spotify:artist:${id}`,
    href: '',
    external_urls: {},
    images: [{ url: art || ARTISTS_DEFAULT_IMAGE, width: 300, height: 300 }],
    genres: [],
    popularity: 0,
    followers: { total: 0 },
  };
};

const albumObj = (a: synx.Album) => ({
  id: a.id,
  name: a.name,
  type: 'album',
  album_type: 'album',
  album_group: 'album',
  total_tracks: a.songs.length,
  uri: `spotify:album:${a.id}`,
  href: '',
  external_urls: {},
  images: [{ url: a.songs[0]?.art || PLAYLIST_DEFAULT_IMAGE, width: 300, height: 300 }],
  artists: [artistObj(a.artist, a.songs[0]?.art)],
  release_date: '',
  release_date_precision: 'day',
  available_markets: [],
});

// Each track shows its own embedded cover. Songs outside a library album fall back to a single-song album.
const trackObj = (s: synx.Song, albumOf: Map<string, synx.Album>) => {
  const album = albumOf.get(s.id);
  const albumJson: any = albumObj(album ?? { id: `single-${s.id}`, name: s.name, artist: null, songs: [s] });
  if (s.art) albumJson.images = [{ url: s.art, width: 300, height: 300 }];
  return {
    id: s.id,
    name: s.name,
    type: 'track',
    uri: `spotify:track:${s.id}`,
    href: '',
    external_urls: {},
    duration_ms: Math.round(((s as any).duration || 0) * 1000),
    explicit: false,
    disc_number: 1,
    track_number: 0,
    is_local: false,
    is_playable: true,
    popularity: 0,
    preview_url: null,
    available_markets: [],
    artists: [artistObj(album ? album.artist : null)],
    album: albumJson,
  };
};

const playlistObj = (p: synx.Playlist, art?: string, total: number = p.songs.length) => ({
  id: p.id,
  name: p.name,
  type: 'playlist',
  description: (p as any).description || '',
  public: false,
  collaborative: false,
  snapshot_id: '',
  uri: `spotify:playlist:${p.id}`,
  href: '',
  external_urls: {},
  owner: { id: 'synx', display_name: 'Synx', type: 'user' },
  images: [{ url: art || PLAYLIST_DEFAULT_IMAGE, width: 300, height: 300 }],
  tracks: { total, items: [], href: '' },
});

const userObj = {
  id: 'synx',
  display_name: 'Synx',
  type: 'user',
  uri: 'spotify:user:synx',
  href: '',
  external_urls: {},
  images: [{ url: ARTISTS_DEFAULT_IMAGE, width: 300, height: 300 }],
  followers: { total: 0 },
  product: 'premium',
  country: '',
  email: '',
};

// No limit asked for: return everything. A limit is only applied when the screen asks for one.
const page = (items: any[], params: any = {}) => {
  const limit = params.limit !== undefined ? Number(params.limit) : items.length;
  const offset = Number(params.offset ?? 0);
  return {
    items: items.slice(offset, offset + limit),
    total: items.length,
    limit,
    offset,
    next: null,
    previous: null,
    href: '',
  };
};

const ok = (data: any = null, status = 200): Out => ({ status, data });
const notFound = (message: string): Out => ({ status: 404, data: { error: { status: 404, message } } });

// The playback controls: play, pause, next, previous, shuffle, repeat, seek, volume.
// They act on the Synx player directly, so they answer at once. They do NOT wait for the library to load,
// which can take a long time and would otherwise hold every button press.
const playbackControl = async (path: string, params: any, body: any): Promise<Out | null> => {
  if (!path.startsWith('/me/player/')) return null;
  if (path === '/me/player/shuffle') {
    player.setShuffle(String(params.state) === 'true');
    return ok(null, 204);
  }
  if (path === '/me/player/repeat') {
    const mode = String(params.state);
    player.setRepeat(mode === 'track' ? 'track' : mode === 'context' ? 'context' : 'off');
    return ok(null, 204);
  }
  if (path === '/me/player/next') {
    await player.next();
    return ok(null, 204);
  }
  if (path === '/me/player/previous') {
    await player.prev();
    return ok(null, 204);
  }
  if (path === '/me/player/pause') {
    if (player.getState().playing) await player.toggle();
    return ok(null, 204);
  }
  if (path === '/me/player/seek') {
    player.seek(Number(params.position_ms || 0) / 1000);
    return ok(null, 204);
  }
  if (path === '/me/player/volume') {
    player.setVolume(Number(params.volume_percent || 0) / 100);
    return ok(null, 204);
  }
  // Play with no track list: resume the current song.
  if (path === '/me/player/play' && !Array.isArray(body.uris) && typeof body.context_uri !== 'string') {
    if (!player.getState().playing && player.getState().song) await player.toggle();
    return ok(null, 204);
  }
  return null;
};

export async function handle(config: any): Promise<Out> {
  const method = String(config.method || 'get').toLowerCase();
  const path = String(config.url || '').split('?')[0];
  const params: any = config.params || {};
  const raw = config.data;
  const body: any = typeof raw === 'string' ? safeJson(raw) : raw || {};

  // Playback controls answer first, before the library is loaded.
  const control = await playbackControl(path, params, body);
  if (control) return control;

  const c: Cache = await load().catch(() => empty());
  const { byId, albumOf } = indexOf(c);
  const liked = likedSet(c);

  const tracksOf = (ids: string[]) =>
    ids
      .map((id) => byId.get(id))
      .filter((s): s is synx.Song => !!s)
      .map((s) => trackObj(s, albumOf));

  const playlistItems = (ids: string[]) => tracksOf(ids).map((t) => ({ added_at: '', track: t }));

  // Art for an artist: their own photo if you set one, otherwise a cover from one of their songs.
  const artistArt = (name: string) =>
    (c.library as any).artists?.find((x: any) => x.name === name)?.image ||
    c.library.albums.find((al) => (al.artist || 'Unknown artist') === name)?.songs[0]?.art;
  // The count is the songs that can actually be shown, so the header matches the table.
  const playlistWith = (p: synx.Playlist) =>
    playlistObj(
      p,
      (p as any).cover || p.songs.map((id) => byId.get(id)).find((s) => s?.art)?.art,
      p.songs.filter((id) => byId.has(id)).length
    );

  // Artists in your library, with their photos. Used by the sidebar (followed artists) and the artists lists.
  const artistsOf = () =>
    Array.from(new Set(c.library.albums.map((al) => al.artist || 'Unknown artist'))).map((n) =>
      artistObj(n, artistArt(n))
    );

  // Starts playback from Spotify-style play requests: uris, or a context (album, playlist, artist).
  const playFrom = async (b: any): Promise<Out> => {
    let ids: string[] = [];
    if (Array.isArray(b.uris)) {
      ids = b.uris.map((u: string) => idOf(u));
    } else if (typeof b.context_uri === 'string') {
      const [, kind, id] = b.context_uri.split(':');
      if (kind === 'album') ids = (c.library.albums.find((x) => x.id === id)?.songs || []).map((s) => s.id);
      else if (kind === 'playlist') ids = c.playlists.find((x) => x.id === id)?.songs || [];
      else if (kind === 'artist') {
        const name = decodeURIComponent(id || '');
        ids = c.library.albums
          .filter((x) => (x.artist || 'Unknown artist') === name)
          .flatMap((x) => x.songs.map((s) => s.id));
      }
    }
    const queue = ids.map((id) => byId.get(id)).filter((s): s is synx.Song => !!s);
    if (!queue.length) return ok(null, 204);

    let startId = ids[0];
    if (b.offset && typeof b.offset.position === 'number') startId = ids[b.offset.position];
    else if (b.offset && typeof b.offset.uri === 'string') startId = idOf(b.offset.uri);
    const index = Math.max(0, queue.findIndex((s) => s.id === startId));
    await player.playSong(queue, index);
    return ok(null, 204);
  };

  const seg = path.split('/').filter(Boolean);
  const [root, a, b] = seg;

  // The signed-in user
  if (path === '/me') return ok(userObj);

  // Likes (a Synx playlist)
  if (path === '/me/library/contains') {
    const uris = String(params.uris || '').split(',').filter(Boolean);
    return ok(uris.map((u) => liked.has(idOf(u))));
  }
  if (path === '/me/library') {
    const uris: string[] = body.uris || [];
    // "Delete playlist" comes here as a remove-from-library request for a playlist: delete that playlist.
    const playlistIds = uris.filter((u) => String(u).startsWith('spotify:playlist:')).map((u) => idOf(u));
    if (method === 'delete' && playlistIds.length) {
      c.playlists = c.playlists.filter((p) => !playlistIds.includes(p.id));
      await persist();
    }
    if (method === 'put') uris.forEach((u) => liked.add(idOf(u)));
    if (method === 'delete') uris.filter((u) => !String(u).startsWith('spotify:playlist:')).forEach((u) => liked.delete(idOf(u)));
    await saveLiked(c, liked);
    return ok(null, 200);
  }
  if (path === '/me/tracks') return ok(page(playlistItems(Array.from(liked)), params));

  // Library and playlists
  if (path === '/me/albums') return ok(page(c.library.albums.map((al) => ({ added_at: '', album: albumObj(al) })), params));
  if (path === '/me/playlists') {
    if (method === 'post') {
      const p: synx.Playlist = { id: `pl_${Date.now()}`, name: body.name || 'New playlist', songs: [] };
      if (typeof body.description === 'string') (p as any).description = body.description;
      c.playlists.push(p);
      await persist();
      return ok(playlistWith(p), 201);
    }
    return ok(page(c.playlists.filter((p) => p.id !== LIKED_ID).map((p) => playlistWith(p)), params));
  }

  if (root === 'playlists' && a) {
    const p = c.playlists.find((x) => x.id === a);
    if (!p) return notFound('Only playlists saved in Synx can be changed. Create one with + to edit it.');
    if (b === 'items') {
      if (method === 'post') {
        for (const u of uriList(body)) {
          const id = idOf(u);
          if (!p.songs.includes(id)) p.songs.push(id);
        }
        await persist();
        return ok({ snapshot_id: '' }, 201);
      }
      if (method === 'delete') {
        const rm = new Set(uriList(body).map((u) => idOf(u)));
        p.songs = p.songs.filter((id) => !rm.has(id));
        await persist();
        return ok({ snapshot_id: '' });
      }
      return ok(page(playlistItems(p.songs), params));
    }
    if (b === 'images') {
      // A cover picked on the playlist page: base64 image data, saved with the playlist.
      if (method === 'put') {
        const type = String(config.headers?.['Content-Type'] || config.headers?.['content-type'] || 'image/jpeg');
        (p as any).cover = `data:${type};base64,${String(raw || '').replace(/\s/g, '')}`;
        await persist();
      }
      return ok(null, 202);
    }
    if (method === 'put') {
      if (typeof body.name === 'string' && body.name.trim()) p.name = body.name.trim();
      if (typeof body.description === 'string') (p as any).description = body.description;
      await persist();
      return ok(null, 200);
    }
    return ok({ ...playlistWith(p), tracks: page(playlistItems(p.songs), params) });
  }

  // Albums and artists
  if (root === 'albums' && a) {
    const al = c.library.albums.find((x) => x.id === a);
    if (!al) return notFound('Album not found');
    const ids = al.songs.map((s) => s.id);
    if (b === 'tracks') return ok(page(tracksOf(ids), params));
    return ok({ ...albumObj(al), tracks: page(tracksOf(ids), params) });
  }
  if (root === 'artists' && a) {
    const name = decodeURIComponent(a);
    const albums = c.library.albums.filter((x) => (x.artist || 'Unknown artist') === name);
    if (b === 'albums') return ok(page(albums.map(albumObj), params));
    if (b === 'top-tracks') return ok({ tracks: tracksOf(albums.flatMap((x) => x.songs.map((s) => s.id))) });
    return ok({ ...artistObj(name, artistArt(name)), albums: page(albums.map(albumObj), params) });
  }

  // Top items, following, history
  if (path === '/me/top/tracks') {
    // With seeds (the songs of a playlist), recommend library songs that are not already in that playlist.
    // Songs by the same artists come first. Without seeds, this is simply your songs.
    const seeds = String(params.seed_tracks || '').split(',').filter(Boolean);
    if (seeds.length) {
      const exclude = new Set<string>(seeds);
      for (const p of c.playlists) if (p.songs.some((id) => seeds.includes(id))) p.songs.forEach((id) => exclude.add(id));
      const seedArtists = new Set(seeds.map((id) => albumOf.get(id)?.artist).filter((x): x is string => !!x));
      const candidates = c.songs
        .filter((s) => !exclude.has(s.id))
        .sort((x, y) => Number(seedArtists.has(albumOf.get(y.id)?.artist || '')) - Number(seedArtists.has(albumOf.get(x.id)?.artist || '')));
      return ok(page(tracksOf(candidates.map((s) => s.id)), params));
    }
    return ok(page(tracksOf(c.songs.map((s) => s.id)), params));
  }
  if (path === '/me/top/artists') return ok(page(artistsOf(), params));
  // Followed artists: the artists in your Synx library, shown as round images in the sidebar.
  if (path === '/me/following') return ok({ artists: page(artistsOf(), params) });
  if (path === '/me/player/recently-played') return ok(page([], params));

  // Search
  if (path === '/search') {
    const q = String(params.q || '').toLowerCase();
    const has = (s: string) => s.toLowerCase().includes(q);
    const names = Array.from(new Set(c.library.albums.map((al) => al.artist || 'Unknown artist')));
    return ok({
      tracks: page(c.songs.filter((s) => has(s.name)).map((s) => trackObj(s, albumOf)), params),
      albums: page(c.library.albums.filter((al) => has(al.name) || has(al.artist || '')).map(albumObj), params),
      artists: page(names.filter((n) => has(n)).map((n) => artistObj(n, artistArt(n))), params),
      playlists: page(c.playlists.filter((p) => p.id !== LIKED_ID && has(p.name)).map((p) => playlistWith(p)), params),
      episodes: page([], params),
      shows: page([], params),
    });
  }

  // Player: devices, queue, and playing a context
  if (path === '/me/player' && method === 'get') return { status: 204, data: '' };
  if (path === '/me/player/devices') {
    return ok({
      devices: [
        {
          id: 'synx-browser',
          is_active: true,
          is_private_session: false,
          is_restricted: false,
          name: 'This browser',
          type: 'Computer',
          volume_percent: Math.round(player.getState().volume * 100),
          supports_volume: true,
        },
      ],
    });
  }
  if (path === '/me/player/queue') {
    const now = player.getState().song;
    return ok({
      currently_playing: now ? trackObj(now, albumOf) : null,
      queue: tracksOf(player.upcoming().map((x) => x.id)),
    });
  }
  if (path === '/me/player/play') return playFrom(body);

  // Anything else: an empty answer, so the screen just shows nothing
  if (method === 'get') return ok(page([], params));
  return ok(null, 200);
}

export const synxAdapter = async (config: any) => {
  const res = await handle(config);
  if (res.status >= 400) {
    const err: any = new Error(res.data?.error?.message || 'Not found');
    err.response = { status: res.status, data: res.data, headers: {}, config };
    err.config = config;
    throw err;
  }
  return { data: res.data, status: res.status, statusText: 'OK', headers: {}, config, request: {} };
};
