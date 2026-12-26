// Playback for the Synx player. One <audio> element plays the song's Synx link.
// The player bar reads this state with useSyncExternalStore.
import { coverUrl, playUrl, recordPlay, type Song } from './client';

export type Repeat = 'off' | 'context' | 'track';
export type Immersive = 'off' | 'wide' | 'immersive';

// The equaliser has five bands. Each gain is in decibels, from -12 to +12.
export const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000];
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
  equaliser: Equaliser;
};

const audio = new Audio();
audio.preload = 'metadata'; // fetch only what plays, not the whole song ahead of time
// The audio must be readable by the sound effects. The Synx play route allows this (see the server).
audio.crossOrigin = 'anonymous';

const IMMERSIVE_KEY = 'synx_immersive';
const EQ_KEY = 'synx_eq';
const PRESETS_KEY = 'synx_eq_presets';

const readImmersive = (): Immersive => {
  try {
    const v = localStorage.getItem(IMMERSIVE_KEY);
    return v === 'wide' || v === 'immersive' ? v : 'off';
  } catch {
    return 'off';
  }
};

const readEq = (): Equaliser => {
  try {
    const v = JSON.parse(localStorage.getItem(EQ_KEY) || 'null');
    if (Array.isArray(v) && v.length === EQ_FREQUENCIES.length) return v.map((g) => Number(g) || 0);
  } catch {
    /* fall through */
  }
  return EQ_FREQUENCIES.map(() => 0);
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
  equaliser: readEq(),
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

// ---- Sound: spatial placement, room, equaliser -------------------------------------------------
// The mix is split into three parts and each part is placed around the listener in 3D:
//   - the left channel sits on the left,
//   - the right channel sits on the right,
//   - the centre (what both channels share, usually the vocal) sits in front.
// In Immersive mode the parts drift slowly around the listener. A synthetic room adds reverb.
// Off = the untouched sound. Wide = the parts spread apart, still. Immersive = spread wider, moving, with more room.
// Built the first time a song plays, because browsers only allow sound effects after a click.
type Sound = {
  ctx: AudioContext;
  direct: GainNode;
  spatial: GainNode;
  eqIn: GainNode;
  pL: PannerNode;
  pR: PannerNode;
  pC: PannerNode;
  wet: GainNode;
  bass: BiquadFilterNode;
  air: BiquadFilterNode;
  bands: BiquadFilterNode[];
  timer: ReturnType<typeof setInterval> | null;
};
let sound: Sound | null = null;

// How far the left and right parts sit from the centre (in degrees), how fast they move (radians per second),
// how much room reverb is mixed in, and the bass and air lift.
const PROFILE: Record<Immersive, { spread: number; speed: number; wet: number; bass: number; air: number; spatial: number }> = {
  off: { spread: 0, speed: 0, wet: 0, bass: 0, air: 0, spatial: 0 },
  wide: { spread: 30, speed: 0, wet: 0.12, bass: 2, air: 2, spatial: 1 },
  immersive: { spread: 65, speed: 0.12, wet: 0.3, bass: 3, air: 4, spatial: 1 },
};

// A synthetic room: a short burst of noise that fades out, two channels, about two seconds long.
const makeRoom = (ctx: AudioContext): AudioBuffer => {
  const seconds = 2.2;
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3);
    }
  }
  return buffer;
};

const makePanner = (ctx: AudioContext): PannerNode => {
  const p = ctx.createPanner();
  p.panningModel = 'HRTF'; // binaural: makes headphones feel like the sound is around you
  p.distanceModel = 'inverse';
  p.refDistance = 1;
  p.rolloffFactor = 0.4;
  return p;
};

// Places the three parts around the listener. The listener sits at the origin, facing forward.
const placeParts = (s: Sound, mode: Immersive) => {
  const t = s.ctx.currentTime;
  const p = PROFILE[mode];
  const drift = p.speed > 0 ? t * p.speed : 0;
  const radius = 2;
  const at = (node: PannerNode, deg: number) => {
    const a = (deg * Math.PI) / 180 + drift;
    node.positionX.setValueAtTime(Math.sin(a) * radius, t);
    node.positionY.setValueAtTime(0, t);
    node.positionZ.setValueAtTime(-Math.cos(a) * radius, t);
  };
  at(s.pL, -p.spread);
  at(s.pR, p.spread);
  at(s.pC, 0);
};

const ensureSound = (): Sound | null => {
  if (sound) return sound;
  try {
    const ctx = new AudioContext();
    const source = ctx.createMediaElementSource(audio);
    const direct = ctx.createGain();
    const spatial = ctx.createGain();
    const eqIn = ctx.createGain();
    const splitter = ctx.createChannelSplitter(2);
    const gL = ctx.createGain();
    const gR = ctx.createGain();
    const gM = ctx.createGain();
    gM.gain.value = 0.5; // the centre is the average of left and right
    const pL = makePanner(ctx);
    const pR = makePanner(ctx);
    const pC = makePanner(ctx);
    const master = ctx.createGain();
    const room = ctx.createConvolver();
    room.buffer = makeRoom(ctx);
    const wet = ctx.createGain();
    const bass = ctx.createBiquadFilter();
    const air = ctx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 120;
    air.type = 'highshelf';
    air.frequency.value = 8000;
    const bands = EQ_FREQUENCIES.map((f) => {
      const b = ctx.createBiquadFilter();
      b.type = 'peaking';
      b.frequency.value = f;
      b.Q.value = 1;
      return b;
    });

    // The untouched path (Off mode).
    source.connect(direct);
    direct.connect(eqIn);

    // The split path: left, right and centre each go to their own place around the listener.
    source.connect(splitter);
    splitter.connect(gL, 0);
    splitter.connect(gR, 1);
    splitter.connect(gM, 0);
    splitter.connect(gM, 1);
    gL.connect(pL);
    gR.connect(pR);
    gM.connect(pC);
    pL.connect(master);
    pR.connect(master);
    pC.connect(master);
    master.connect(spatial);
    spatial.connect(eqIn);

    // The room: the placed sound also feeds the room, and the room comes back in quietly.
    master.connect(room);
    room.connect(wet);
    wet.connect(eqIn);

    // Tone and equaliser, then the speakers or headphones.
    eqIn.connect(bass);
    bass.connect(air);
    let node: AudioNode = air;
    for (const b of bands) {
      node.connect(b);
      node = b;
    }
    node.connect(ctx.destination);

    const s: Sound = { ctx, direct, spatial, eqIn, pL, pR, pC, wet, bass, air, bands, timer: null };
    sound = s;
    applySound();
    // Keeps the placed parts moving in Immersive mode.
    s.timer = setInterval(() => {
      if (sound && PROFILE[state.immersive].speed > 0) placeParts(sound, state.immersive);
    }, 60);
    return s;
  } catch {
    return null;
  }
};

const applySound = () => {
  if (!sound) return;
  const mode = state.immersive;
  const p = PROFILE[mode];
  const t = sound.ctx.currentTime;
  const on = mode !== 'off';
  sound.direct.gain.setTargetAtTime(on ? 0 : 1, t, 0.05);
  sound.spatial.gain.setTargetAtTime(on ? p.spatial : 0, t, 0.05);
  sound.wet.gain.setTargetAtTime(p.wet, t, 0.05);
  sound.bass.gain.setTargetAtTime(p.bass, t, 0.05);
  sound.air.gain.setTargetAtTime(p.air, t, 0.05);
  sound.bands.forEach((band, i) => band.gain.setTargetAtTime(state.equaliser[i] ?? 0, t, 0.05));
  if (on) placeParts(sound, mode);
};

// The stereo mode: off, wide, or immersive. Remembered between visits.
export function setImmersive(mode: Immersive): void {
  try {
    localStorage.setItem(IMMERSIVE_KEY, mode);
  } catch {
    /* ignore storage errors */
  }
  set({ immersive: mode });
  applySound();
}

// The five equaliser bands, in decibels. Remembered between visits.
export function setEqualiser(gains: Equaliser): void {
  const clean = EQ_FREQUENCIES.map((_, i) => Math.max(-12, Math.min(12, Number(gains[i]) || 0)));
  try {
    localStorage.setItem(EQ_KEY, JSON.stringify(clean));
  } catch {
    /* ignore storage errors */
  }
  set({ equaliser: clean });
  applySound();
}

// Saved equaliser presets, by name.
export function getPresets(): EqPreset[] {
  try {
    const v = JSON.parse(localStorage.getItem(PRESETS_KEY) || '[]');
    return Array.isArray(v) ? (v as EqPreset[]) : [];
  } catch {
    return [];
  }
}

export function savePreset(name: string, gains: Equaliser): void {
  const clean = name.trim().slice(0, 40);
  if (!clean) return;
  const others = getPresets().filter((p) => p.name !== clean);
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify([...others, { name: clean, gains }]));
  } catch {
    /* ignore storage errors */
  }
}

export function deletePreset(name: string): void {
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(getPresets().filter((p) => p.name !== name)));
  } catch {
    /* ignore storage errors */
  }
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
  const fx = ensureSound();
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
  const fx = ensureSound();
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
    const fx = ensureSound();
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
