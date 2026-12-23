// Settings: the Synx connection, your music key, music upload, artist photos, and deleting songs. Opened from the header's Settings button.
import { useEffect, useRef, useState } from 'react';
import { Modal } from 'antd';
import { SYNX, cleanName, clearKey, getKey, getLibrary, listSongs, setKey, uploadSong, type Song } from '../../synx/client';
import { deleteSongs } from '../../synx/manage';
import { getArtistImages, readPhoto, setArtistImage } from '../../synx/artists';
import { resetSynxCache } from '../../synx/spotifyShim';

type UploadItem = {
  id: number;
  name: string;
  progress: number;
  state: 'waiting' | 'uploading' | 'done' | 'skipped' | 'error';
  error?: string;
};

// How many files upload at the same time. More is faster, but uses more of your connection.
const UPLOAD_AT_ONCE = 3;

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
const section: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 24 };

export const SettingsModal = () => {
  const [open, setOpen] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');
  const [hasKey, setHasKey] = useState(!!getKey());
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('');
  const [artistRows, setArtistRows] = useState<{ name: string; image?: string }[]>([]);
  const [items, setItems] = useState<UploadItem[]>([]);
  const [songs, setSongs] = useState<Song[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const nextId = useRef(0);
  const busy = items.some((i) => i.state === 'uploading' || i.state === 'waiting');

  const loadSongs = async () => {
    try {
      setSongs(await listSongs());
    } catch {
      setSongs([]);
    }
  };

  useEffect(() => {
    const show = () => {
      setHasKey(!!getKey());
      setOpen(true);
      void loadSongs();
      void loadArtistRows();
    };
    window.addEventListener('synx-open-settings', show);
    return () => window.removeEventListener('synx-open-settings', show);
  }, []);

  const test = async () => {
    setTesting(true);
    setStatus(null);
    try {
      const list = await listSongs();
      setStatus({ ok: true, text: `Connected. ${list.length} songs found.` });
    } catch (e) {
      const msg = (e as Error).message;
      const hint = msg.includes('did not answer')
        ? ` Synx may be asleep: open ${SYNX || 'your Synx address'}/healthz in a new tab, wait for "ok", then test again.`
        : '';
      setStatus({ ok: false, text: msg + hint });
    } finally {
      setTesting(false);
    }
  };

  const saveKey = () => {
    if (!keyDraft.trim()) return;
    setKey(keyDraft);
    setKeyDraft('');
    setHasKey(true);
    resetSynxCache();
    setStatus({ ok: true, text: 'Music key saved.' });
    window.dispatchEvent(new Event('synx-library-changed'));
    void loadSongs();
  };

  const removeKey = () => {
    clearKey();
    setHasKey(false);
    resetSynxCache();
    setStatus({ ok: true, text: 'Music key removed.' });
    window.dispatchEvent(new Event('synx-library-changed'));
    setSongs([]);
  };

  // Every artist in your library, with the photo you chose for them (if any).
  const loadArtistRows = async () => {
    try {
      const [lib, images] = await Promise.all([
        getLibrary(),
        getArtistImages().catch((): Record<string, string> => ({})),
      ]);
      const names = Array.from(new Set(lib.albums.map((al) => al.artist || 'Unknown artist'))).sort((a, b) =>
        a.localeCompare(b)
      );
      setArtistRows(names.map((name) => ({ name, image: images[name] })));
    } catch {
      setArtistRows([]);
    }
  };

  // Sets or removes one artist's photo, from the row you pick it on.
  const changeArtistPhoto = async (name: string, file?: File) => {
    try {
      const image = file ? await readPhoto(file) : '';
      await setArtistImage(name, image);
      setArtistRows((rows) => rows.map((r) => (r.name === name ? { ...r, image: image || undefined } : r)));
      resetSynxCache();
      window.dispatchEvent(new Event('synx-library-changed'));
      setStatus({ ok: true, text: file ? `Saved the photo for ${name}.` : `Removed the photo for ${name}.` });
    } catch (e) {
      setStatus({ ok: false, text: (e as Error).message });
    }
  };

  const setItem = (id: number, patch: Partial<UploadItem>) =>
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const uploadFiles = async (files: File[]) => {
    if (!files.length) return;
    const picked = files.map((file) => ({ file, id: nextId.current++ }));
    setItems((list) => [
      ...list,
      ...picked.map(({ file, id }) => ({ id, name: file.name, progress: 0, state: 'waiting' as const })),
    ]);

    // Songs already in Synx, by clean name. A file with the same name is skipped, not uploaded again.
    let existing: Set<string>;
    try {
      existing = new Set((await listSongs()).map((s) => s.name.toLowerCase()));
    } catch {
      existing = new Set();
    }

    // A small pool: each worker takes the next waiting file until none are left.
    let nextIndex = 0;
    const worker = async () => {
      while (nextIndex < picked.length) {
        const { file, id } = picked[nextIndex++];
        const title = cleanName(file.name).toLowerCase();
        if (existing.has(title)) {
          setItem(id, { state: 'skipped' });
          continue;
        }
        setItem(id, { state: 'uploading' });
        try {
          await uploadSong(file, { artist, album }, (p) => setItem(id, { progress: p }));
          existing.add(title);
          setItem(id, { state: 'done', progress: 1 });
        } catch (e) {
          setItem(id, { state: 'error', error: (e as Error).message });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(UPLOAD_AT_ONCE, picked.length) }, worker));

    resetSynxCache();
    window.dispatchEvent(new Event('synx-library-changed'));
    void loadSongs();
  };

  const togglePick = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const selectAll = () => setPicked(new Set(songs.map((s) => s.id)));
  const clearPicked = () => setPicked(new Set());

  const removePicked = async () => {
    const ids = Array.from(picked);
    if (!ids.length) return;
    if (!window.confirm(`Delete ${ids.length} song${ids.length === 1 ? '' : 's'} from your Synx drive? This cannot be undone here.`)) return;
    setDeleting(true);
    try {
      const result = await deleteSongs(ids);
      setStatus({
        ok: result.skipped.length === 0,
        text: `Deleted ${result.deleted}.${result.skipped.length ? ` Skipped ${result.skipped.length}.` : ''}`,
      });
      setPicked(new Set());
      resetSynxCache();
      window.dispatchEvent(new Event('synx-library-changed'));
      await loadSongs();
    } catch (e) {
      setStatus({ ok: false, text: (e as Error).message });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal open={open} onCancel={() => setOpen(false)} footer={null} title='Settings' width={560}>
      <div style={section}>
        <strong>Synx connection</strong>
        <span style={{ opacity: 0.7 }}>Address: {SYNX || 'this site'}</span>
        <div>
          <button style={button} onClick={test} disabled={testing}>
            {testing ? 'Testing...' : 'Test connection'}
          </button>
        </div>
      </div>

      <div style={section}>
        <strong>Music key</strong>
        <span style={{ opacity: 0.7 }}>
          {hasKey ? 'Logged in: a music key is saved in this browser.' : 'Not logged in: paste a music key from Synx.'}
        </span>
        <input
          style={input}
          type='password'
          placeholder='sk_...'
          value={keyDraft}
          onChange={(e) => setKeyDraft(e.target.value)}
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={button} onClick={saveKey} disabled={!keyDraft.trim()}>
            Save key
          </button>
          {hasKey ? (
            <button style={button} onClick={removeKey}>
              Remove key
            </button>
          ) : null}
        </div>
      </div>

      <div style={section}>
        <strong>Upload music</strong>
        <span style={{ opacity: 0.7 }}>
          Files go into Music / Artist / Album in your Synx drive. Leave Artist or Album empty to skip that level. A file
          that is already in Synx is skipped.
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <input style={input} placeholder='Artist' value={artist} onChange={(e) => setArtist(e.target.value)} />
          <input style={input} placeholder='Album' value={album} onChange={(e) => setAlbum(e.target.value)} />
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
                      : i.state === 'skipped'
                        ? <span style={{ opacity: 0.7 }}>Already in Synx, skipped</span>
                        : 'Waiting'}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div style={section}>
        <strong>Artist photos</strong>
        <span style={{ opacity: 0.7 }}>Pick a photo for any artist. It replaces the default cover everywhere in Spotimix.</span>
        {artistRows.length === 0 ? <span style={{ opacity: 0.7 }}>No artists yet. Upload some music first.</span> : null}
        <ul style={{ listStyle: 'none', padding: 0, display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 320, overflowY: 'auto' }}>
          {artistRows.map((ar) => (
            <li key={ar.name} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {ar.image ? (
                <img src={ar.image} alt='' style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover' }} />
              ) : (
                <div style={{ width: 40, height: 40, borderRadius: '50%', background: '#333' }} />
              )}
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ar.name}</span>
              <label style={{ ...button, cursor: 'pointer' }}>
                {ar.image ? 'Change photo' : 'Choose photo'}
                <input
                  type='file'
                  accept='image/jpeg,image/png,image/webp'
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void changeArtistPhoto(ar.name, file);
                  }}
                />
              </label>
              {ar.image ? (
                <button style={button} onClick={() => void changeArtistPhoto(ar.name)}>
                  Remove
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </div>

      <div style={section}>
        <strong>Delete songs</strong>
        <span style={{ opacity: 0.7 }}>Tick the songs to remove from your Synx drive, then press Delete.</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button style={button} onClick={selectAll} disabled={!songs.length}>
            Select all
          </button>
          <button style={button} onClick={clearPicked} disabled={!picked.size}>
            Clear
          </button>
          <button style={button} onClick={removePicked} disabled={!picked.size || deleting}>
            {deleting ? 'Deleting...' : `Delete ${picked.size || ''}`.trim()}
          </button>
        </div>
        <div style={{ maxHeight: 240, overflowY: 'auto', border: '1px solid #333', borderRadius: 4, padding: 6 }}>
          {songs.length === 0 ? (
            <span style={{ opacity: 0.7 }}>No songs loaded.</span>
          ) : (
            songs.map((s) => (
              <label key={s.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '3px 0' }}>
                <input type='checkbox' checked={picked.has(s.id)} onChange={() => togglePick(s.id)} />
                <span>{s.name}</span>
              </label>
            ))
          )}
        </div>
      </div>

      {status ? <div style={{ color: status.ok ? '#86efac' : '#f87171' }}>{status.text}</div> : null}
    </Modal>
  );
};

export default SettingsModal;
