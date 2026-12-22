// Home: your albums, loose songs as Singles, playlists, and every song with a menu to add it to a playlist.
import { FC, memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Dropdown } from 'antd';
import { listSongs, getLibrary, getPlaylists, savePlaylists, Album, Playlist, Song } from '../../synx/client';
import { resetSynxCache } from '../../synx/spotifyShim';
import * as player from '../../synx/player';

interface HomeProps {
  container?: unknown;
}

const fmt = (seconds?: number | null) => {
  if (seconds == null) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};
const durationOf = (s: Song) => (s as any).duration as number | null | undefined;

const Home: FC<HomeProps> = memo(() => {
  const [songs, setSongs] = useState<Song[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [s, lib, pl] = await Promise.all([listSongs(), getLibrary(), getPlaylists()]);
      setSongs(s);
      setAlbums(lib.albums);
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
    const q = filter.trim().toLowerCase();
    return q ? songs.filter((s) => s.name.toLowerCase().includes(q)) : songs;
  }, [songs, filter]);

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

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 32 }}>
      <section>
        <h2>Albums</h2>
        {albums.length === 0 ? (
          <p>No albums yet.</p>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            {albums.map((al) => (
              <li key={al.id} style={{ width: 160 }}>
                <button
                  type='button'
                  onClick={() => void player.playSong(al.songs, 0)}
                  style={{ background: 'none', border: 0, color: 'inherit', textAlign: 'left', cursor: 'pointer', padding: 0 }}
                >
                  {al.songs[0]?.art ? (
                    <img
                      src={al.songs[0].art}
                      alt=''
                      style={{ width: 160, height: 160, objectFit: 'cover', borderRadius: 4, display: 'block', marginBottom: 6 }}
                    />
                  ) : null}
                  <div style={{ fontWeight: 600 }}>{al.name}</div>
                  <div style={{ opacity: 0.7 }}>{al.artist ?? ''}</div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {singles.length > 0 ? (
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

      <section>
        <h2>Playlists</h2>
        {playlists.length === 0 ? (
          <p>No playlists yet.</p>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {playlists.map((p) => (
              <li key={p.id}>
                <button
                  type='button'
                  onClick={() => playPlaylist(p)}
                  style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', padding: 0 }}
                >
                  {p.name} <span style={{ opacity: 0.6 }}>({p.songs.length})</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2>All songs</h2>
        <input
          placeholder='Filter songs'
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ padding: '6px 8px', borderRadius: 4, border: '1px solid #444', background: '#181818', color: 'inherit', width: 280, marginBottom: 12 }}
        />
        {notice ? <div style={{ opacity: 0.8, marginBottom: 8 }}>{notice}</div> : null}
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
    </div>
  );
});

export default Home;
