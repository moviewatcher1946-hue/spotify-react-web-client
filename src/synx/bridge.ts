// Copies Synx playback into the Spotify-shaped store that the original player controls read.
// So the song, the play/pause and progress, and the like button all follow the Synx player.
import { store } from '../store/store';
import { spotifyActions } from '../store/slices/spotify';
import * as player from './player';
import { songMeta } from './spotifyShim';

const LIKED_KEY = 'synx_liked';
const likedIds = (): string[] => JSON.parse(localStorage.getItem(LIKED_KEY) || '[]');

let lastKey = '';
let lastSong: string | null = null;

const push = () => {
  const s = player.getState();
  const meta = s.song ? songMeta(s.song.id) : null;
  // Only dispatch when something visible changed (position counts in whole seconds).
  const key = [s.song?.id, s.playing, Math.floor(s.position), Math.floor(s.duration), s.index, s.cover, meta?.id, s.queue.length].join('|');
  if (key === lastKey) return;
  lastKey = key;

  if (!s.song) {
    store.dispatch(spotifyActions.setState({ state: null }));
    return;
  }

  const artist = meta?.artist || 'Unknown artist';
  const artistRef = { id: encodeURIComponent(artist), name: artist, uri: '', type: 'artist', external_urls: {}, href: '' };
  const cover = s.cover || meta?.songs[0]?.art || '';
  const duration = Math.round(s.duration * 1000);

  store.dispatch(
    spotifyActions.setState({
      state: {
        paused: !s.playing,
        position: Math.round(s.position * 1000),
        duration,
        shuffle: false,
        repeat_mode: 0,
        timestamp: Date.now(),
        context: { uri: meta ? `spotify:album:${meta.id}` : '', metadata: {} },
        disallows: {
          pausing: false,
          resuming: false,
          seeking: false,
          skipping_next: s.index >= s.queue.length - 1,
          skipping_prev: s.index <= 0,
        },
        track_window: {
          current_track: {
            id: s.song.id,
            uri: `spotify:track:${s.song.id}`,
            name: s.song.name,
            type: 'track',
            duration_ms: duration,
            is_playable: true,
            is_local: false,
            explicit: false,
            popularity: 0,
            track_number: 0,
            disc_number: 1,
            preview_url: null,
            href: '',
            external_urls: {},
            artists: [artistRef],
            album: {
              id: meta?.id ?? '',
              name: meta?.name ?? '',
              uri: meta ? `spotify:album:${meta.id}` : '',
              type: 'album',
              album_type: 'album',
              href: '',
              external_urls: {},
              images: [{ url: cover, width: 300, height: 300 }],
              artists: [artistRef],
            },
          },
          next_tracks: [],
          previous_tracks: [],
        },
      },
    })
  );

  if (s.song.id !== lastSong) {
    lastSong = s.song.id;
    store.dispatch(spotifyActions.setLiked({ liked: likedIds().includes(s.song.id) }));
  }
};

player.subscribe(push);
push();
