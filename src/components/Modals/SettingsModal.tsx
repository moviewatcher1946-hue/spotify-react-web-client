// Settings: the Synx connection, your music key, and music upload. Opened from the header's Settings button.
import { useEffect, useRef, useState } from 'react';
import { Modal } from 'antd';
import { SYNX, clearKey, getKey, listSongs, setKey, uploadSong } from '../../synx/client';
import { resetSynxCache } from '../../synx/spotifyShim';

type UploadItem = {
  id: number;
  name: string;
  progress: number;
  state: 'waiting' | 'uploading' | 'done' | 'error';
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
  const [items, setItems] = useState<UploadItem[]>([]);
  const nextId = useRef(0);
  const busy = items.some((i) => i.state === 'uploading' || i.state === 'waiting');

  useEffect(() => {
    const show = () => {
      setHasKey(!!getKey());
      setOpen(true);
    };
    window.addEventListener('synx-open-settings', show);
    return () => window.removeEventListener('synx-open-settings', show);
  }, []);

  const test = async () => {
    setTesting(true);
    setStatus(null);
    try {
      const songs = await listSongs();
      setStatus({ ok: true, text: `Connected. ${songs.length} songs found.` });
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
  };

  const removeKey = () => {
    clearKey();
    setHasKey(false);
    resetSynxCache();
    setStatus({ ok: true, text: 'Music key removed.' });
    window.dispatchEvent(new Event('synx-library-changed'));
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

    // A small pool: each worker takes the next waiting file until none are left.
    let nextIndex = 0;
    const worker = async () => {
      while (nextIndex < picked.length) {
        const { file, id } = picked[nextIndex++];
        setItem(id, { state: 'uploading' });
        try {
          await uploadSong(file, { artist, album }, (p) => setItem(id, { progress: p }));
          setItem(id, { state: 'done', progress: 1 });
        } catch (e) {
          setItem(id, { state: 'error', error: (e as Error).message });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(UPLOAD_AT_ONCE, picked.length) }, worker));

    resetSynxCache();
    window.dispatchEvent(new Event('synx-library-changed'));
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
          Files go into Music / Artist / Album in your Synx drive. Leave Artist or Album empty to skip that level.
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
                      : 'Waiting'}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {status ? <div style={{ color: status.ok ? '#86efac' : '#f87171' }}>{status.text}</div> : null}
    </Modal>
  );
};

export default SettingsModal;
