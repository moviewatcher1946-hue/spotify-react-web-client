// Uncategorized songs: every song you have that is not in any playlist. Opened from the Your Library + menu.
import { useEffect, useMemo, useState } from 'react';
import { Dropdown, Modal } from 'antd';
import { getPlaylists, listSongs, savePlaylists, type Playlist, type Song } from '../../synx/client';
import { resetSynxCache } from '../../synx/spotifyShim';
import * as player from '../../synx/player';

const LIKED = 'liked-songs';

const fmt = (seconds?: number | null) => {
  if (seconds == null) return '';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
};
const durationOf = (s: Song) => (s as any).duration as number | null | undefined;

const button: React.CSSProperties = {
  padding: '2px 10px',
  borderRadius: 4,
  border: '1px solid #666',
  background: '#222',
  color: 'inherit',
  cursor: 'pointer',
};

export const SongsModal = () => {
  const [open, setOpen] = useState(false);
  const [songs, setSongs] = useState<Song[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [all, pl] = await Promise.all([listSongs(), getPlaylists()]);
      setSongs(all);
      setPlaylists(pl.filter((p) => p.id !== LIKED));
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const show = () => {
      setOpen(true);
      setNotice(null);
      void load();
    };
    window.addEventListener('synx-open-songs', show);
    return () => window.removeEventListener('synx-open-songs', show);
  }, []);

  // Songs that are in no playlist (liked songs do not count as a playlist here).
  const uncategorized = useMemo(() => {
    const inPlaylist = new Set(playlists.flatMap((p) => p.songs));
    const q = search.trim().toLowerCase();
    return songs
      .filter((s) => !inPlaylist.has(s.id))
      .filter((s) => !q || s.name.toLowerCase().includes(q));
  }, [songs, playlists, search]);

  const addToPlaylist = async (songId: string, playlistId: string) => {
    try {
      const all = await getPlaylists();
      const pl = all.find((p) => p.id === playlistId);
      if (!pl) throw new Error('That playlist is gone. Reload and try again.');
      if (!pl.songs.includes(songId)) pl.songs.push(songId);
      await savePlaylists(all);
      resetSynxCache();
      window.dispatchEvent(new Event('synx-library-changed'));
      setNotice(`Added to ${pl.name}.`);
      await load();
    } catch (e) {
      setNotice((e as Error).message);
    }
  };

  return (
    <Modal open={open} onCancel={() => setOpen(false)} footer={null} title='Uncategorized songs' width={620}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span style={{ opacity: 0.7 }}>
          Songs that are not in any playlist. Add one to a playlist from its menu, or just play them here.
        </span>
        <input
          placeholder='Search'
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ padding: '6px 8px', borderRadius: 4, border: '1px solid #444', background: '#181818', color: 'inherit' }}
        />
        {notice ? <div style={{ opacity: 0.8 }}>{notice}</div> : null}
        {loading ? (
          <div style={{ opacity: 0.7 }}>Loading...</div>
        ) : uncategorized.length === 0 ? (
          <div style={{ opacity: 0.7 }}>
            {songs.length === 0 ? 'No songs yet.' : 'Every song is in a playlist.'}
          </div>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, maxHeight: 420, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {uncategorized.map((song) => (
              <li key={song.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '4px 0' }}>
                <button
                  type='button'
                  onClick={() => void player.playSong(uncategorized, uncategorized.indexOf(song))}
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
                  <button type='button' style={button}>
                    + Playlist
                  </button>
                </Dropdown>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
};

export default SongsModal;
