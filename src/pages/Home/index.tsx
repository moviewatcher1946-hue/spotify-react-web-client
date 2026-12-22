// Home: your songs, albums and playlists from Synx. Upload and settings live in the Settings window.
import { FC, memo, useCallback, useEffect, useState } from 'react';
import { listSongs, getLibrary, getPlaylists, Album, Playlist, Song } from '../../synx/client';
import * as player from '../../synx/player';

interface HomeProps {
  container?: unknown;
}

const Home: FC<HomeProps> = memo(() => {
  const [songs, setSongs] = useState<Song[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  // Reload when the library changes (after an upload or a key change in Settings).
  useEffect(() => {
    void loadAll();
    window.addEventListener('synx-library-changed', loadAll);
    return () => window.removeEventListener('synx-library-changed', loadAll);
  }, [loadAll]);

  const playPlaylist = (p: Playlist) => {
    const queue = p.songs.map((id) => songs.find((s) => s.id === id)).filter((s): s is Song => !!s);
    if (queue.length) void player.playSong(queue, 0);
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
        <h2>Songs</h2>
        {songs.length === 0 ? (
          <p>No songs yet. Add some in Settings.</p>
        ) : (
          <ol style={{ paddingLeft: 24 }}>
            {songs.map((song, i) => (
              <li key={song.id} style={{ marginBottom: 4 }}>
                <button
                  type='button'
                  onClick={() => void player.playSong(songs, i)}
                  style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', padding: 0, textAlign: 'left' }}
                >
                  {song.name}
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
});

export default Home;
