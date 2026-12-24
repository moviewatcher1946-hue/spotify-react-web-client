// Playback for the Synx player. One <audio> element plays the song's Synx link.
// The player bar reads this state with useSyncExternalStore.
import { coverUrl, playUrl, recordPlay, type Song } from './client';

export type Repeat = 'off' | 'context' | 'track';
export type Immersive = 'off' | 'wide' | 'immersive';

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
};

const audio = new Audio();
audio.preload = 'metadata'; // fetch only what plays, not the whole song ahead of time
// The audio must be readable by the sound effects. The Synx play route allows this (see the server).
audio.crossOrigin = 'anonymous';

const IMMERSIVE_KEY = 'synx_immersive';
const readImmersive = (): Immersive => {
  try {
    const v = localStorage.getItem(IMMERSIVE_KEY);
    return v === 'wide' || v === 'immersive' ? v : 'off';
  } catch {
    return 'off';
  }
};

// The last song, its place in the queue, and the queue itself, remembered between visits.
const LAST_KEY = 'synx_last';
type Saved = {
  song: Song;
  index: number;
  queue: Song[];
  position: number;
  shuffle: boolean;
  repeat: Repeat;
};
const readLast = (): Saved | null => {
  try {
    const v = localStorage.getItem(LAST_KEY);
    return v ? (JSON.parse(v) as Saved) : null;
  } catch {
    return null;
  }
};
const last = readLast();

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

// Saves where you are, so the next visit can pick it up. Called as the song plays, and when it changes.
let lastSaveAt = 0;
const saveLast = (force = false) => {
  if (!state.song) return;
  const now = Date.now();
  if (!force && now - lastSaveAt < 5000) return;
  lastSaveAt = now;
  const saved: Saved = {
    song: state.song,
    index: state.index,
    queue: state.queue.slice(0, 300),
    position: audio.currentTime || state.position,
    shuffle: state.shuffle,
    repeat: state.repeat,
  };
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(saved));
  } catch {
    /* ignore storage errors */
  }
};

// ---- Immersive sound -------------------------------------------------------------------------
// The sound goes: player -> stereo widener -> tone shaping (bass and air) -> speakers.
// The widener mixes the left and right channels so the stereo image spreads wider.
// Created the first time a song plays, because browsers only allow sound effects after a click.
type Immersion = {
  ctx: AudioContext;
  ll: GainNode;
  rl: GainNode;
  lr: GainNode;
  rr: GainNode;
  bass: BiquadFilterNode;
  air: BiquadFilterNode;
};
let immersion: Immersion | null = null;

const WIDTH: Record<Immersive, number> = { off: 1, wide: 1.6, immersive: 2 };
const BASS_DB: Record<Immersive, number> = { off: 0, wide: 2, immersive: 3 };
const AIR_DB: Record<Immersive, number> = { off: 0, wide: 2, immersive: 4 };

const ensureImmersion = (): Immersion | null => {
  if (immersion) return immersion;
  try {
    const ctx = new AudioContext();
    const source = ctx.createMediaElementSource(audio);
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);
    const ll = ctx.createGain();
    const rl = ctx.createGain();
    const lr = ctx.createGain();
    const rr = ctx.createGain();
    const bass = ctx.createBiquadFilter();
    const air = ctx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 120;
    air.type = 'highshelf';
    air.frequency.value = 8000;

    // Left out = a*L + b*R, right out = b*L + a*R. With a=(1+w)/2 and b=(1-w)/2, w>1 spreads the stereo image.
    source.connect(splitter);
    splitter.connect(ll, 0);
    splitter.connect(lr, 0);
    splitter.connect(rl, 1);
    splitter.connect(rr, 1);
    ll.connect(merger, 0, 0);
    rl.connect(merger, 0, 0);
    lr.connect(merger, 0, 1);
    rr.connect(merger, 0, 1);
    merger.connect(bass);
    bass.connect(air);
    air.connect(ctx.destination);

    immersion = { ctx, ll, rl, lr, rr, bass, air };
    applyImmersive(state.immersive);
    return immersion;
  } catch {
    return null;
  }
};

const applyImmersive = (mode: Immersive) => {
  if (!immersion) return;
  const w = WIDTH[mode];
  const a = (1 + w) / 2;
  const b = (1 - w) / 2;
  const t = immersion.ctx.currentTime;
  immersion.ll.gain.setTargetAtTime(a, t, 0.05);
  immersion.rr.gain.setTargetAtTime(a, t, 0.05);
  immersion.rl.gain.setTargetAtTime(b, t, 0.05);
  immersion.lr.gain.setTargetAtTime(b, t, 0.05);
  immersion.bass.gain.setTargetAtTime(BASS_DB[mode], t, 0.05);
  immersion.air.gain.setTargetAtTime(AIR_DB[mode], t, 0.05);
};

// Turns the immersive sound on, wider, or off. Remembered between visits.
export function setImmersive(mode: Immersive): void {
  try {
    localStorage.setItem(IMMERSIVE_KEY, mode);
  } catch {
    /* ignore storage errors */
  }
  set({ immersive: mode });
  if (immersion) applyImmersive(mode);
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

// Loads and plays queue[index], keeping the current play order.
const load = async (index: number) => {
  const song = state.queue[index];
  if (!song) return;
  set({ index, song, cover: null, position: 0, duration: 0 });

  audio.src = await playUrl(song.id);
  audio.volume = state.volume;
  const fx = ensureImmersion();
  if (fx && fx.ctx.state === 'suspended') await fx.ctx.resume();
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
  audio.src = await playUrl(song.id);
  audio.volume = state.volume;
  const fx = ensureImmersion();
  if (fx && fx.ctx.state === 'suspended') await fx.ctx.resume();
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
    const fx = ensureImmersion();
    if (fx && fx.ctx.state === 'suspended') await fx.ctx.resume();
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
