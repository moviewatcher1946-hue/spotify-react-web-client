// Home: upload music to your Synx drive, then see your songs, albums and playlists.
import { FC, memo, useCallback, useEffect, useRef, useState } from 'react';
import { listSongs, getLibrary, getPlaylists, uploadSong, Album, Playlist, Song } from '../../synx/client';
import { resetSynxCache } from '../../synx/spotifyShim';
import * as player from '../../synx/player';

interface HomeProps {
  container?: unknown;
}

type UploadItem = {
  id: number;
  name: string;
  progress: number;
  state: 'waiting' | 'uploading' | 'done' | 'error';
  error?: string;
};

const Home: FC<HomeProps> = memo(() => {
  const [songs, setSongs] = useState<Song[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [items, setItems] = useState<UploadItem[]>([]);
  const nextId = useRef(0);
  const busy = items.some((i) => i.state === 'uploading' || i.state === 'waiting');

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
  }, [loadAll]);

  const setItem = (id: number, patch: Partial<UploadItem>) =>
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const uploadFiles = async (files: File[]) => {
    if (!files.length) return;
    const picked = files.map((file) => ({ file, id: nextId.current++ }));
    setItems((list) => [
      ...list,
      ...picked.map(({ file, id }) => ({ id, name: file.name, progress: 0, state: 'waiting' as const })),
    ]);
    for (const { file, id } of picked) {
      setItem(id, { state: 'uploading' });
      try {
        await uploadSong(file, { artist, album }, (p) => setItem(id, { progress: p }));
        setItem(id, { state: 'done', progress: 1 });
      } catch (e) {
        setItem(id, { state: 'error', error: (e as Error).message });
      }
    }
    resetSynxCache();
    await loadAll();
  };

  const playPlaylist = (p: Playlist) => {
    const queue = p.songs.map((id) => songs.find((s) => s.id === id)).filter((s): s is Song => !!s);
    if (queue.length) void player.playSong(queue, 0);
  };

  const inputStyle = { padding: '6px 8px', borderRadius: 4, border: '1px solid #444', background: '#181818', color: 'inherit' };

  return (
    <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 32 }}>
      <section>
        <h2>Upload music</h2>
        <p style={{ opacity: 0.7 }}>
          Files go into Music / Artist / Album in your Synx drive. Leave Artist or Album empty to skip that level.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
          <input style={inputStyle} placeholder='Artist' value={artist} onChange={(e) => setArtist(e.target.value)} />
          <input style={inputStyle} placeholder='Album' value={album} onChange={(e) => setAlbum(e.target.value)} />
        </div>
        <input
          type='file'
          multiple
          accept='.mp3,.flac,.wav,.ogg,.m4a,.aac,audio/*'
          disabled={busy}
          onChange={(e) => {
            const picked = Array.from(e.target.files || []);
            e.target.value = '';
            void uploadFiles(picked);
          }}
        />
        {items.length > 0 ? (
          <ul style={{ listStyle: 'none', padding: 0, marginTop: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {items.map((i) => (
              <li key={i.id}>
                {i.name} —{' '}
                {i.state === 'uploading'
                  ? `${Math.round(i.progress * 100)}%`
                  : i.state === 'error'
                    ? <span style={{ color: '#f87171' }}>{i.error}</span>
                    : i.state === 'done'
                      ? 'Done'
                      : 'Waiting'}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {loading ? <div>Loading your music…</div> : null}
      {error ? <div>{error}</div> : null}

      {!loading && !error ? (
        <>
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
              <p>No songs found. Upload some above, or sign in to Synx / set a music key.</p>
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
        </>
      ) : null}
    </div>
  );
});

export default Home;
