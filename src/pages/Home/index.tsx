// Home: artists with photos, albums, playlists, and every song with a menu to add it to a playlist.
import { FC, memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Dropdown } from 'antd';
import {
  SYNX,
  getKey,
  listSongs,
  getLibrary,
  getPlaylists,
  savePlaylists,
  Album,
  Playlist,
  Song,
} from '../../synx/client';
import { resetSynxCache } from '../../synx/spotifyShim';
import * as player from '../../synx/player';

interface HomeProps {
  container?: unknown;
}

type Filter = 'all' | 'playlists' | 'albums' | 'songs';
type Artist = { name: string; albums: string[]; image: string | null };

const fmt = (seconds?: number | null) => {
  if (seconds == null) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};
const durationOf = (s: Song) => (s as any).duration as number | null | undefined;
const artistsOf = (s: Song): string[] => (s as any).artists || [];

// A square JPEG from any picture you choose, kept small enough to store.
const toPhoto = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = 300;
      const canvas = document.createElement('canvas');
      canvas.width = side;
      canvas.height = side;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not read that picture'));
        return;
      }
      const s = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, side, side);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('That file is not a picture'));
    img.src = url;
  });

const chip = (active: boolean): React.CSSProperties => ({
  padding: '6px 14px',
  borderRadius: 16,
  border: 0,
  cursor: 'pointer',
  background: active ? '#fff' : '#2a2a2a',
  color: active ? '#000' : '#fff',
  fontWeight: 600,
});

const shortcut: React.CSSProperties = {
  background: 'rgba(255,255,255,0.08)',
  borderRadius: 4,
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: 0,
  border: 0,
  color: 'inherit',
  cursor: 'pointer',
  overflow: 'hidden',
  textAlign: 'left',
  height: 56,
};

const cover = (size: number, round = false): React.CSSProperties => ({
  width: size,
  height: size,
  objectFit: 'cover',
  flexShrink: 0,
  borderRadius: round ? '50%' : 4,
  display: 'block',
  background: '#333',
});

const Home: FC<HomeProps> = memo(() => {
  const [songs, setSongs] = useState<Song[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [s, lib, pl] = await Promise.all([listSongs(), getLibrary(), getPlaylists()]);
      setSongs(s);
      setAlbums(lib.albums);
      setArtists(((lib as any).artists as Artist[]) || []);
      setPlaylists(pl.filter((p) => p.id !== 'liked-songs'));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    window.addEventListener('synx-library-changed', loadAll);
    return () => window.removeEventListener('synx-library-changed', loadAll);
  }, [loadAll]);

  // Songs that are not in any album folder, e.g. uploaded straight into a playlist.
  const singles = useMemo(() => {
    const inAlbum = new Set(albums.flatMap((al) => al.songs.map((s) => s.id)));
    return songs.filter((s) => !inAlbum.has(s.id));
  }, [songs, albums]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? songs.filter((s) => s.name.toLowerCase().includes(q)) : songs;
  }, [songs, search]);

  // Every song credited to an artist, across all albums.
  const songsBy = (name: string): Song[] => albums.flatMap((al) => al.songs.filter((s) => artistsOf(s).includes(name)));

  const playlistArt = (p: Playlist): string | undefined =>
    (p as any).cover || songs.find((s) => s.art && p.songs.includes(s.id))?.art;

  const playPlaylist = (p: Playlist) => {
    const queue = p.songs.map((id) => songs.find((s) => s.id === id)).filter((s): s is Song => !!s);
    if (queue.length) void player.playSong(queue, 0);
  };

  // Adds one song to a playlist. The playlist list is saved back to Synx as a whole.
  const addToPlaylist = async (songId: string, playlistId: string) => {
    try {
      const all = await getPlaylists();
      const pl = all.find((p) => p.id === playlistId);
      if (!pl) throw new Error('That playlist is gone. Reload the page.');
      if (pl.songs.includes(songId)) {
        setNotice(`Already in ${pl.name}.`);
        return;
      }
      pl.songs.push(songId);
      await savePlaylists(all);
      resetSynxCache();
      window.dispatchEvent(new Event('synx-library-changed'));
      setNotice(`Added to ${pl.name}.`);
    } catch (e) {
      setNotice((e as Error).message);
    }
  };

  // Saves a photo you pick for an artist. It replaces the default picture everywhere.
  const setArtistPhoto = async (name: string, file: File) => {
    try {
      const image = await toPhoto(file);
      const key = getKey();
      const res = await fetch(`${SYNX}/api/music/artists/image`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify({ name, image }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not save the photo');
      resetSynxCache();
      await loadAll();
      setNotice(`Photo saved for ${name}.`);
    } catch (e) {
      setNotice((e as Error).message);
    }
  };

  if (loading) return <div style={{ padding: 24 }}>Loading your music...</div>;
  if (error) {
    return (
      <div style={{ padding: 24 }}>
        <p>{error}</p>
        <button
          type='button'
          onClick={() => window.dispatchEvent(new Event('synx-open-settings'))}
          style={{ padding: '6px 14px', borderRadius: 4, border: '1px solid #666', background: '#222', color: 'inherit', cursor: 'pointer' }}
        >
          Open Settings
        </button>
      </div>
    );
  }

  // Recent playlists and albums, filtered by the chips.
  const shortcuts = [
    ...(filter === 'all' || filter === 'playlists'
      ? playlists.map((p) => ({ key: `p-${p.id}`, name: p.name, art: playlistArt(p), onPlay: () => playPlaylist(p) }))
      : []),
    ...(filter === 'all' || filter === 'albums'
      ? albums.map((al) => ({ key: `a-${al.id}`, name: al.name, art: al.songs[0]?.art, onPlay: () => void player.playSong(al.songs, 0) }))
      : []),
  ].slice(0, filter === 'all' ? 8 : 24);

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 32 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(['all', 'playlists', 'albums', 'songs'] as Filter[]).map((f) => (
          <button key={f} type='button' onClick={() => setFilter(f)} style={chip(filter === f)}>
            {f === 'all' ? 'All' : f === 'playlists' ? 'Playlists' : f === 'albums' ? 'Albums' : 'Songs'}
          </button>
        ))}
      </div>

      {notice ? <div style={{ opacity: 0.8 }}>{notice}</div> : null}

      {filter === 'songs' ? null : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8 }}>
          {shortcuts.map((item) => (
            <button key={item.key} type='button' onClick={item.onPlay} style={shortcut}>
              {item.art ? <img src={item.art} alt='' style={cover(56)} /> : <div style={cover(56)} />}
              <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', paddingRight: 8 }}>
                {item.name}
              </span>
            </button>
          ))}
          {shortcuts.length === 0 ? <p style={{ opacity: 0.7 }}>Nothing here yet. Add music from the Your Library plus menu.</p> : null}
        </div>
      )}

      {artists.length > 0 && (filter === 'all' || filter === 'songs') ? (
        <section>
          <h2>Artists</h2>
          <div style={{ display: 'flex', gap: 20, overflowX: 'auto', paddingBottom: 8 }}>
            {artists.map((ar) => (
              <div key={ar.name} style={{ width: 150, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                <button
                  type='button'
                  onClick={() => {
                    const list = songsBy(ar.name);
                    if (list.length) void player.playSong(list, 0);
                  }}
                  style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'inherit' }}
                >
                  {ar.image ? <img src={ar.image} alt='' style={cover(150, true)} /> : <div style={cover(150, true)} />}
                </button>
                <div style={{ fontWeight: 700, textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 150 }}>
                  {ar.name}
                </div>
                <label style={{ fontSize: 12, opacity: 0.7, cursor: 'pointer' }}>
                  {ar.image ? 'Change photo' : 'Add photo'}
                  <input
                    type='file'
                    accept='image/*'
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void setArtistPhoto(ar.name, file);
                    }}
                  />
                </label>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {albums.length > 0 && (filter === 'all' || filter === 'albums') ? (
        <section>
          <h2>Jump back in</h2>
          <div style={{ display: 'flex', gap: 16, overflowX: 'auto', paddingBottom: 8 }}>
            {albums.map((al) => (
              <button
                key={al.id}
                type='button'
                onClick={() => void player.playSong(al.songs, 0)}
                style={{ width: 180, flexShrink: 0, background: 'none', border: 0, color: 'inherit', textAlign: 'left', cursor: 'pointer', padding: 0 }}
              >
                {al.songs[0]?.art ? <img src={al.songs[0].art} alt='' style={cover(180)} /> : <div style={cover(180)} />}
                <div style={{ fontWeight: 700, marginTop: 8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{al.name}</div>
                <div style={{ opacity: 0.7, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{al.artist ?? ''}</div>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {singles.length > 0 && (filter === 'all' || filter === 'songs') ? (
        <section>
          <h2>Singles</h2>
          <ul style={{ listStyle: 'none', padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {singles.map((s) => (
              <li key={s.id}>
                <button
                  type='button'
                  onClick={() => void player.playSong(singles, singles.indexOf(s))}
                  style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', padding: 0 }}
                >
                  {s.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {filter === 'all' || filter === 'songs' ? (
        <section>
          <h2>All songs</h2>
          <input
            placeholder='Search songs'
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ padding: '6px 8px', borderRadius: 4, border: '1px solid #444', background: '#181818', color: 'inherit', width: 280, marginBottom: 12 }}
          />
          {songs.length === 0 ? (
            <p>No songs yet. Add some from the Your Library plus menu.</p>
          ) : shown.length === 0 ? (
            <p>No songs match.</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {shown.map((song) => {
                const index = songs.indexOf(song);
                return (
                  <li key={song.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '4px 0' }}>
                    <button
                      type='button'
                      onClick={() => void player.playSong(songs, index)}
                      style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', padding: 0, textAlign: 'left', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    >
                      {song.name}
                      {artistsOf(song).length ? <span style={{ opacity: 0.6 }}> - {artistsOf(song).join(', ')}</span> : null}
                    </button>
                    <span style={{ opacity: 0.6, minWidth: 44, textAlign: 'right' }}>{fmt(durationOf(song))}</span>
                    <Dropdown
                      trigger={['click']}
                      menu={{
                        items: playlists.length
                          ? playlists.map((p) => ({ key: p.id, label: p.name }))
                          : [{ key: 'none', label: 'Create a playlist first', disabled: true }],
                        onClick: ({ key }) => void addToPlaylist(song.id, key),
                      }}
                    >
                      <button
                        type='button'
                        style={{ padding: '2px 10px', borderRadius: 4, border: '1px solid #666', background: '#222', color: 'inherit', cursor: 'pointer' }}
                      >
                        + Playlist
                      </button>
                    </Dropdown>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
});

export default Home;
