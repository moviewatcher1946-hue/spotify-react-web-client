// Playback for the Synx player. One <audio> element plays the song's Synx link.
// The player bar reads this state with useSyncExternalStore.
import { coverUrl, playUrl, type Song } from './client';

export type PlayerState = {
  queue: Song[];
  index: number;
  song: Song | null;
  cover: string | null;
  playing: boolean;
  position: number; // seconds
  duration: number; // seconds
  volume: number; // 0 to 1
};

const audio = new Audio();
audio.preload = 'auto';

let state: PlayerState = {
  queue: [],
  index: -1,
  song: null,
  cover: null,
  playing: false,
  position: 0,
  duration: 0,
  volume: 1,
};

const listeners = new Set<() => void>();
const set = (patch: Partial<PlayerState>) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
};

export const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const getState = () => state;

audio.addEventListener('timeupdate', () => set({ position: audio.currentTime }));
audio.addEventListener('durationchange', () => set({ duration: audio.duration || 0 }));
audio.addEventListener('play', () => set({ playing: true }));
audio.addEventListener('pause', () => set({ playing: false }));
audio.addEventListener('ended', () => {
  void next();
});

// Plays the song at queue[index]. The cover loads after the audio starts.
export async function playSong(queue: Song[], index: number): Promise<void> {
  const song = queue[index];
  if (!song) return;
  set({ queue, index, song, cover: null, position: 0, duration: 0 });

  audio.src = await playUrl(song.id);
  audio.volume = state.volume;
  await audio.play();

  coverUrl(song.id).then((cover) => {
    if (state.song?.id === song.id) set({ cover });
  });
}

export async function toggle(): Promise<void> {
  if (!state.song) return;
  if (audio.paused) await audio.play();
  else audio.pause();
}

export async function next(): Promise<void> {
  if (state.index + 1 < state.queue.length) {
    await playSong(state.queue, state.index + 1);
  } else {
    audio.pause();
    set({ playing: false });
  }
}

// Within the first 3 seconds, goes to the previous song. After that, restarts the current one.
export async function prev(): Promise<void> {
  if (audio.currentTime > 3 || state.index <= 0) {
    audio.currentTime = 0;
    return;
  }
  await playSong(state.queue, state.index - 1);
}

export function seek(seconds: number): void {
  audio.currentTime = seconds;
}

export function setVolume(volume: number): void {
  audio.volume = volume;
  set({ volume });
}
