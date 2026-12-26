// Playback for the Synx player: songs, queue, shuffle, repeat, and the remembered last song.
// The sound (placement, Auto Tune, room, equaliser) lives in sound.ts. This file holds the state the screens read.
import { coverUrl, playUrl, recordPlay, type Song } from './client';
import {
  applySound,
  clearAutoTune,
  ensureSound,
  EQ_FREQUENCIES,
  resetLearning,
  type Immersive,
  type SpatialProfile,
} from './sound';

export type { Immersive, SpatialProfile } from './sound';
export { EQ_FREQUENCIES } from './sound';
export type Repeat = 'off' | 'context' | 'track';

export const DEFAULT_SPATIAL: SpatialProfile = { spread: 65, depth: 0.7, room: 0.3, bright: 0.5 };
export const EQ_LABELS = ['60 Hz', '230 Hz', '910 Hz', '3.6 kHz', '14 kHz'];
export type Equaliser = number[];
export type EqPreset = { name: string; gains: Equaliser };

export type PlayerState = {
  queue: Song[];
  index: number;
  song: Song | null;
  cover: string | null;
  playing: boolean;
  position: number; // seconds
  duration: number; // seconds
  volume: number; // 0 to 1
  shuffle: boolean;
  repeat: Repeat;
  immersive: Immersive;
  equaliser: Equaliser; // your manual settings
  spatial: SpatialProfile;
  autoTune: boolean; // adapts the equaliser to the song, in real time
  autoGains: Equaliser; // what Auto Tune is adding right now, live (decibels per band)
};

const audio = new Audio();
audio.preload = 'metadata'; // fetch only what plays, not the whole song ahead of time
// The audio must be readable by the sound effects. The Synx play route allows this (see the server).
audio.crossOrigin = 'anonymous';

const IMMERSIVE_KEY = 'synx_immersive';
const EQ_KEY = 'synx_eq';
const PRESETS_KEY = 'synx_eq_presets';
const SPATIAL_KEY = 'synx_spatial';
const AUTOTUNE_KEY = 'synx_autotune';
const LAST_KEY = 'synx_last';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const zeros = () => EQ_FREQUENCIES.map(() => 0);

const readJson = <T>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') as T | null;
  } catch {
    return null;
  }
};

const readImmersive = (): Immersive => {
  const v = localStorage.getItem(IMMERSIVE_KEY);
  return v === 'wide' || v === 'immersive' ? v : 'off';
};

const readEq = (): Equaliser => {
  const v = readJson<unknown>(EQ_KEY);
  if (Array.isArray(v) && v.length === EQ_FREQUENCIES.length) return v.map((g) => Number(g) || 0);
  return zeros();
};

const readSpatial = (): SpatialProfile => {
  const v = readJson<Partial<SpatialProfile>>(SPATIAL_KEY);
  if (!v) return { ...DEFAULT_SPATIAL };
  return {
    spread: clamp(Number(v.spread ?? DEFAULT_SPATIAL.spread), 0, 90),
    depth: clamp(Number(v.depth ?? DEFAULT_SPATIAL.depth), 0, 1),
    room: clamp(Number(v.room ?? DEFAULT_SPATIAL.room), 0, 1),
    bright: clamp(Number(v.bright ?? DEFAULT_SPATIAL.bright), 0, 1),
  };
};

// The last song, its place in the queue, and the queue itself, remembered between visits.
type Saved = {
  song: Song;
  index: number;
  queue: Song[];
  position: number;
  shuffle: boolean;
  repeat: Repeat;
};
const last = readJson<Saved>(LAST_KEY);

let state: PlayerState = {
  queue: last?.queue ?? [],
  index: last?.index ?? -1,
  song: last?.song ?? null,
  cover: null,
  playing: false,
  position: last?.position ?? 0,
  duration: 0,
  volume: 1,
  shuffle: last?.shuffle ?? false,
  repeat: last?.repeat ?? 'off',
  immersive: readImmersive(),
  equaliser: readEq(),
  spatial: readSpatial(),
  autoTune: localStorage.getItem(AUTOTUNE_KEY) === 'on',
  autoGains: zeros(),
};

// The order songs play in: indexes into the queue. Shuffle changes this, not the queue.
let order: number[] = [];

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

const writeJson = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore storage errors */
  }
};

// Saves where you are, so the next visit can pick it up. Called as the song plays, and when it changes.
let lastSaveAt = 0;
const saveLast = (force = false) => {
  if (!state.song) return;
  const now = Date.now();
  if (!force && now - lastSaveAt < 5000) return;
  lastSaveAt = now;
  writeJson(LAST_KEY, {
    song: state.song,
    index: state.index,
    queue: state.queue.slice(0, 300),
    position: audio.currentTime || state.position,
    shuffle: state.shuffle,
    repeat: state.repeat,
  } satisfies Saved);
};

// The sound engine reads these settings on every tick, and reports Auto Tune's live numbers back here.
const soundHooks = {
  audio,
  settings: () => state,
  onAutoGains: (gains: number[]) => {
    if (gains.some((v, i) => Math.abs(v - (state.autoGains[i] ?? 0)) >= 0.1)) set({ autoGains: gains });
  },
};

// ---- Sound settings -------------------------------------------------------------------------
export function setImmersive(mode: Immersive): void {
  localStorage.setItem(IMMERSIVE_KEY, mode);
  set({ immersive: mode });
  applySound();
}

// Auto Tune on or off. When on, the equaliser adapts to each song as it plays. Remembered between visits.
export function setAutoTune(on: boolean): void {
  localStorage.setItem(AUTOTUNE_KEY, on ? 'on' : 'off');
  clearAutoTune();
  set({ autoTune: on, autoGains: zeros() });
  applySound();
}

// Your personal sound profile. Remembered between visits.
export function setSpatial(profile: Partial<SpatialProfile>): void {
  const next: SpatialProfile = {
    spread: clamp(Number(profile.spread ?? state.spatial.spread), 0, 90),
    depth: clamp(Number(profile.depth ?? state.spatial.depth), 0, 1),
    room: clamp(Number(profile.room ?? state.spatial.room), 0, 1),
    bright: clamp(Number(profile.bright ?? state.spatial.bright), 0, 1),
  };
  writeJson(SPATIAL_KEY, next);
  set({ spatial: next });
  applySound();
}

// The five equaliser bands, in decibels. Remembered between visits.
export function setEqualiser(gains: Equaliser): void {
  const clean = EQ_FREQUENCIES.map((_, i) => clamp(Number(gains[i]) || 0, -12, 12));
  writeJson(EQ_KEY, clean);
  set({ equaliser: clean });
  applySound();
}

// Saved equaliser presets, by name.
export function getPresets(): EqPreset[] {
  const v = readJson<unknown>(PRESETS_KEY);
  return Array.isArray(v) ? (v as EqPreset[]) : [];
}

export function savePreset(name: string, gains: Equaliser): void {
  const clean = name.trim().slice(0, 40);
  if (!clean) return;
  writeJson(PRESETS_KEY, [...getPresets().filter((p) => p.name !== clean), { name: clean, gains }]);
}

export function deletePreset(name: string): void {
  writeJson(PRESETS_KEY, getPresets().filter((p) => p.name !== name));
}

// ---- Playback --------------------------------------------------------------------------------
// A remembered song waits for the first press of play, then starts at the place it was left.
let pendingSeek: number | null = last ? last.position : null;

audio.addEventListener('loadedmetadata', () => {
  if (pendingSeek !== null && pendingSeek > 0 && pendingSeek < audio.duration) {
    audio.currentTime = pendingSeek;
  }
  pendingSeek = null;
});
audio.addEventListener('timeupdate', () => {
  set({ position: audio.currentTime });
  saveLast();
});
audio.addEventListener('durationchange', () => set({ duration: audio.duration || 0 }));
audio.addEventListener('play', () => set({ playing: true }));
audio.addEventListener('pause', () => {
  set({ playing: false });
  saveLast(true);
});
audio.addEventListener('ended', () => {
  if (state.repeat === 'track') {
    audio.currentTime = 0;
    void audio.play();
  } else {
    void next();
  }
});

const shuffled = (n: number, first: number): number[] => {
  const rest = Array.from({ length: n }, (_, i) => i).filter((i) => i !== first);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [first, ...rest];
};

const orderFor = (n: number, index: number, shuffle: boolean): number[] =>
  shuffle && index >= 0 ? shuffled(n, index) : Array.from({ length: n }, (_, i) => i);

order = state.queue.length && state.index >= 0 ? orderFor(state.queue.length, state.index, state.shuffle) : [];

// Makes sure the sound engine is running. Browsers need this to happen after a click, which play always is.
const startSound = async () => {
  const ctx = ensureSound(soundHooks);
  if (ctx && ctx.state === 'suspended') await ctx.resume();
};

// Loads and plays queue[index], keeping the current play order.
const load = async (index: number) => {
  const song = state.queue[index];
  if (!song) return;
  set({ index, song, cover: null, position: 0, duration: 0, autoGains: zeros() });
  resetLearning();

  audio.src = await playUrl(song.id);
  audio.volume = state.volume;
  await startSound();
  await audio.play();
  recordPlay(song); // "Jump back in" and the top sections read this history
  saveLast(true);

  coverUrl(song.id).then((cover) => {
    if (state.song?.id === song.id) set({ cover });
  });
};

// Starts a new queue from queue[index]. Shuffle, when on, starts from that song.
export async function playSong(queue: Song[], index: number): Promise<void> {
  if (!queue[index]) return;
  set({ queue });
  order = orderFor(queue.length, index, state.shuffle);
  await load(index);
}

// The song that comes after (or before) the current one in play order, or null at the end.
const stepTo = (delta: 1 | -1): number | null => {
  const pos = order.indexOf(state.index);
  const nextPos = pos + delta;
  if (nextPos >= 0 && nextPos < order.length) return order[nextPos];
  if (state.repeat === 'context' && order.length) return delta === 1 ? order[0] : order[order.length - 1];
  return null;
};

// After a visit, the remembered song has no audio loaded yet. Pressing play loads it and starts at its place.
const resumeRemembered = async (): Promise<void> => {
  const song = state.song;
  if (!song) return;
  resetLearning();
  audio.src = await playUrl(song.id);
  audio.volume = state.volume;
  await startSound();
  await audio.play();
  coverUrl(song.id).then((cover) => {
    if (state.song?.id === song.id) set({ cover });
  });
};

export async function toggle(): Promise<void> {
  if (!state.song) return;
  if (!audio.src) {
    await resumeRemembered();
    return;
  }
  if (audio.paused) {
    await startSound();
    await audio.play();
  } else {
    audio.pause();
  }
}

export async function next(): Promise<void> {
  const target = stepTo(1);
  if (target === null) {
    audio.pause();
    set({ playing: false });
    return;
  }
  await load(target);
}

// Within the first 3 seconds, goes to the previous song. After that, restarts the current one.
export async function prev(): Promise<void> {
  if (audio.currentTime > 3 || state.index < 0) {
    audio.currentTime = 0;
    return;
  }
  const target = stepTo(-1);
  if (target === null) {
    audio.currentTime = 0;
    return;
  }
  await load(target);
}

export function seek(seconds: number): void {
  audio.currentTime = seconds;
  saveLast(true);
}

export function setVolume(volume: number): void {
  audio.volume = volume;
  set({ volume });
}

export function setShuffle(on: boolean): void {
  set({ shuffle: on });
  if (state.index >= 0) order = orderFor(state.queue.length, state.index, on);
}

export function setRepeat(mode: Repeat): void {
  set({ repeat: mode });
}

// The songs still to play, in play order.
export function upcoming(): Song[] {
  const pos = order.indexOf(state.index);
  return order.slice(pos + 1).map((i) => state.queue[i]);
}
