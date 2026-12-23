// Songs: every song you have, with a filter for uncategorized (in no playlist) and categorized (in a playlist).
// Each row shows the playlists it is in. Opened from the Your Library + menu.
import { useEffect, useMemo, useState } from 'react';
import { Dropdown, Modal } from 'antd';
import { getPlaylists, listSongs, savePlaylists, type Playlist, type Song } from '../../synx/client';
import { resetSynxCache } from '../../synx/spotifyShim';
import * as player from '../../synx/player';

const LIKED = 'liked-songs';
type Filter = 'all' | 'uncategorized' | 'categorized';

const fmt = (seconds?: number | null) => {
  if (seconds == null) return '';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
};
const durationOf = (s: Song) => (s as any).duration as number | null | undefined;

const chip = (active: boolean): React.CSSProperties => ({
  padding: '5px 12px',
  borderRadius: 16,
  border: 0,
  cursor: 'pointer',
  background: active ? '#fff' : '#2a2a2a',
  color: active ? '#000' : '#fff',
  fontWeight: 600,
});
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
  const [filter, setFilter] = useState<Filter>('all');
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

  // Which playlists each song is in (liked songs do not count as a playlist here).
  const membership = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const p of playlists) for (const id of p.songs) {
      if (!map.has(id)) map.set(id, []);
      map.get(id)!.push(p.name);
    }
    return map;
  }, [playlists]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return songs
      .filter((s) => {
        const inAny = membership.has(s.id);
        if (filter === 'uncategorized') return !inAny;
        if (filter === 'categorized') return inAny;
        return true;
      })
      .filter((s) => !q || s.name.toLowerCase().includes(q));
  }, [songs, membership, filter, search]);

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

  const uncategorizedCount = songs.filter((s) => !membership.has(s.id)).length;

  return (
    <Modal open={open} onCancel={() => setOpen(false)} footer={null} title='Songs' width={680}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type='button' onClick={() => setFilter('all')} style={chip(filter === 'all')}>
            All ({songs.length})
          </button>
          <button type='button' onClick={() => setFilter('uncategorized')} style={chip(filter === 'uncategorized')}>
            Uncategorized ({uncategorizedCount})
          </button>
          <button type='button' onClick={() => setFilter('categorized')} style={chip(filter === 'categorized')}>
            In playlists ({songs.length - uncategorizedCount})
          </button>
          <input
            placeholder='Search'
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ marginLeft: 'auto', padding: '6px 8px', borderRadius: 4, border: '1px solid #444', background: '#181818', color: 'inherit', width: 200 }}
          />
        </div>
        {notice ? <div style={{ opacity: 0.8 }}>{notice}</div> : null}
        {loading ? (
          <div style={{ opacity: 0.7 }}>Loading...</div>
        ) : shown.length === 0 ? (
          <div style={{ opacity: 0.7 }}>
            {songs.length === 0 ? 'No songs yet.' : filter === 'uncategorized' ? 'Every song is in a playlist.' : 'No songs match.'}
          </div>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, maxHeight: 460, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
            {shown.map((song) => {
              const inLists = membership.get(song.id) || [];
              return (
                <li key={song.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '6px 4px', borderBottom: '1px solid #222' }}>
                  <button
                    type='button'
                    onClick={() => void player.playSong(shown, shown.indexOf(song))}
                    style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', padding: 0, textAlign: 'left', flex: 1, minWidth: 0 }}
                  >
                    <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{song.name}</div>
                    <div style={{ fontSize: 12, opacity: 0.6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {inLists.length ? inLists.join(', ') : 'Uncategorized'}
                    </div>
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
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
};

export default SongsModal;
