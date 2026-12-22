// The library's plus menu: create a playlist, upload files or a folder to a playlist, or open Settings.
import { useEffect, useRef, useState } from 'react';
import { Modal } from 'antd';
import { getPlaylists, savePlaylists, uploadSong, Playlist } from '../../synx/client';
import { resetSynxCache } from '../../synx/spotifyShim';
import { store } from '../../store/store';
import { fetchMyPlaylists } from '../../store/slices/yourLibrary';

type Mode = 'create' | 'files' | 'folder';
type UploadItem = {
  id: number;
  name: string;
  progress: number;
  state: 'waiting' | 'uploading' | 'done' | 'error';
  error?: string;
};

const AUDIO = /\.(mp3|flac|wav|ogg|m4a|aac)$/i;
const NEW = '__new__';

const input: React.CSSProperties = {
  padding: '6px 8px',
  borderRadius: 4,
  border: '1px solid #444',
  background: '#181818',
  color: 'inherit',
  width: '100%',
};
const button: React.CSSProperties = {
  padding: '6px 14px',
  borderRadius: 4,
  border: '1px solid #666',
  background: '#222',
  color: 'inherit',
  cursor: 'pointer',
};

// Adds songs to a playlist (or creates it). Saves the whole playlist list back to Synx.
const addSongs = async (newName: string | null, playlistId: string | null, songIds: string[]) => {
  const all = await getPlaylists();
  let pl: Playlist | undefined = playlistId ? all.find((p) => p.id === playlistId) : undefined;
  if (!pl) {
    pl = { id: `pl_${Date.now()}`, name: newName || 'New playlist', songs: [] };
    all.push(pl);
  }
  for (const id of songIds) if (!pl.songs.includes(id)) pl.songs.push(id);
  await savePlaylists(all);
};

// Clears the Synx cache and refreshes the library list and the home page.
const refreshLibrary = () => {
  resetSynxCache();
  void store.dispatch(fetchMyPlaylists());
  window.dispatchEvent(new Event('synx-library-changed'));
};

export const LibraryModal = () => {
  const [mode, setMode] = useState<Mode | null>(null);
  const [name, setName] = useState('');
  const [existing, setExisting] = useState<Playlist[]>([]);
  const [target, setTarget] = useState<string>(NEW);
  const [folderName, setFolderName] = useState('');
  const [items, setItems] = useState<UploadItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextId = useRef(0);

  const open = async (m: Mode) => {
    setMode(m);
    setName('');
    setItems([]);
    setError(null);
    setTarget(NEW);
    setFolderName('');
    try {
      setExisting(await getPlaylists());
    } catch {
      setExisting([]);
    }
  };

  useEffect(() => {
    const pairs: [string, Mode][] = [
      ['synx-library-create', 'create'],
      ['synx-library-upload-files', 'files'],
      ['synx-library-upload-folder', 'folder'],
    ];
    const handlers = pairs.map(([ev, m]) => {
      const fn = () => void open(m);
      window.addEventListener(ev, fn);
      return [ev, fn] as const;
    });
    return () => handlers.forEach(([ev, fn]) => window.removeEventListener(ev, fn));
  }, []);

  const setItem = (id: number, patch: Partial<UploadItem>) =>
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const createPlaylist = async () => {
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    setError(null);
    try {
      await addSongs(n, null, []);
      refreshLibrary();
      setMode(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const uploadTo = async (files: File[], folderMode: boolean) => {
    const audio = files.filter((f) => AUDIO.test(f.name));
    if (!audio.length) {
      setError('No audio files found. Use MP3, FLAC, WAV, OGG, M4A or AAC.');
      return;
    }
    const isNew = target === NEW;
    const newName = isNew ? name.trim() || (folderMode ? folderName : '') : '';
    if (isNew && !newName) {
      setError('Name the new playlist first.');
      return;
    }
    setBusy(true);
    setError(null);

    const picked = audio.map((file) => ({ file, id: nextId.current++ }));
    setItems((list) => [
      ...list,
      ...picked.map(({ file, id }) => ({ id, name: file.name, progress: 0, state: 'waiting' as const })),
    ]);

    const songIds: string[] = [];
    for (const { file, id } of picked) {
      setItem(id, { state: 'uploading' });
      try {
        const res = await uploadSong(file, { album: folderMode ? folderName : undefined }, (p) =>
          setItem(id, { progress: p })
        );
        songIds.push(res.id);
        setItem(id, { state: 'done', progress: 1 });
      } catch (e) {
        setItem(id, { state: 'error', error: (e as Error).message });
      }
    }

    try {
      if (songIds.length) await addSongs(isNew ? newName : null, isNew ? null : target, songIds);
      refreshLibrary();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  const title = mode === 'create' ? 'Create playlist' : mode === 'folder' ? 'Upload folder' : 'Upload files';

  return (
    <Modal open={mode !== null} onCancel={() => setMode(null)} footer={null} title={title} width={560}>
      {mode === 'create' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <input
            style={input}
            placeholder='Playlist name'
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void createPlaylist()}
          />
          <div>
            <button style={button} onClick={createPlaylist} disabled={busy || !name.trim()}>
              Create
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span style={{ opacity: 0.7 }}>
            {mode === 'folder'
              ? 'The folder becomes an album in Music, and its songs go into a playlist.'
              : 'Pick a playlist, or make a new one. The files also go into Music.'}
          </span>
          <select style={input} value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value={NEW}>New playlist</option>
            {existing
              .filter((p) => p.id !== 'liked-songs')
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
          {target === NEW ? (
            <input
              style={input}
              placeholder={mode === 'folder' ? folderName || 'Playlist name' : 'Playlist name'}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          ) : null}
          {mode === 'folder' ? (
            <input
              type='file'
              multiple
              disabled={busy}
              {...({ webkitdirectory: '', directory: '' } as any)}
              onChange={(e) => {
                const picked = Array.from(e.target.files || []);
                e.target.value = '';
                const top = (picked[0] as any)?.webkitRelativePath?.split('/')[0] || 'Folder';
                setFolderName(top);
                void uploadTo(picked, true);
              }}
            />
          ) : (
            <input
              type='file'
              multiple
              accept='.mp3,.flac,.wav,.ogg,.m4a,.aac,audio/*'
              disabled={busy}
              onChange={(e) => {
                const picked = Array.from(e.target.files || []);
                e.target.value = '';
                void uploadTo(picked, false);
              }}
            />
          )}
          {items.length > 0 ? (
            <ul style={{ listStyle: 'none', padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {items.map((i) => (
                <li key={i.id}>
                  {i.name} -{' '}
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
        </div>
      )}
      {error ? <div style={{ color: '#f87171', marginTop: 12 }}>{error}</div> : null}
    </Modal>
  );
};

export default LibraryModal;
