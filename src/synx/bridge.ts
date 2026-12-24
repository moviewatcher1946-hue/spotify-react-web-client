// The only writer of the Spotify-shaped playback state the player's controls read.
// It copies the Synx player into the store, so the song, play/pause, progress, shuffle, repeat, the like button,
// the song rows and the bottom bar all follow the Synx player. It also reloads the queue whenever the song,
// the place in the queue, or the shuffle changes, so the queue updates without a page refresh.
//
// Convention used across the app: "paused" is true while a song is PLAYING (the song rows and the play button read it that way).
import { store } from '../store/store';
import { spotifyActions } from '../store/slices/spotify';
import { queueActions } from '../store/slices/queue';
import * as player from './player';
import { isLiked, songMeta } from './spotifyShim';
import { PLAYLIST_DEFAULT_IMAGE } from '../constants/spotify';

let lastKey = '';
let lastSong: string | null = null;
let lastQueueKey = '';

const push = () => {
  const s = player.getState();
  const meta = s.song ? songMeta(s.song.id) : null;
  // Only dispatch when something visible changed (position counts in whole seconds).
  const key = [
    s.song?.id,
    s.playing,
    Math.floor(s.position),
    Math.floor(s.duration),
    s.index,
    s.cover,
    meta?.id,
    s.queue.length,
    s.shuffle,
    s.repeat,
  ].join('|');
  if (key === lastKey) return;
  lastKey = key;

  // The queue list (the "Next" songs) depends on the song, its place, the queue and shuffle.
  // When any of those change, reload it, so it moves as soon as the song changes.
  const queueKey = [s.song?.id, s.index, s.queue.length, s.shuffle].join('|');
  if (queueKey !== lastQueueKey) {
    lastQueueKey = queueKey;
    store.dispatch(queueActions.fetchQueue());
  }

  if (!s.song) {
    store.dispatch(spotifyActions.setState({ state: null }));
    return;
  }

  const artist = meta?.artist || 'Unknown artist';
  const artistRef = { id: encodeURIComponent(artist), name: artist, uri: '', type: 'artist', external_urls: {}, href: '' };
  // The song's own picture first (the same link the other screens use), then the cover, then the album's
  // picture, then the default. The bar never shows an empty image.
  const cover = s.song.art || s.cover || meta?.songs[0]?.art || PLAYLIST_DEFAULT_IMAGE;
  const duration = Math.round(s.duration * 1000);

  store.dispatch(
    spotifyActions.setState({
      state: {
        // true while a song is playing (see the convention above)
        paused: s.playing,
        position: Math.round(s.position * 1000),
        duration,
        shuffle: s.shuffle,
        repeat_mode: s.repeat === 'off' ? 0 : s.repeat === 'context' ? 1 : 2,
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
    store.dispatch(spotifyActions.setLiked({ liked: isLiked(s.song.id) }));
  }
};

player.subscribe(push);
push();
