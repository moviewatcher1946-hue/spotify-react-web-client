// Playback for the Synx player. One <audio> element plays the song's Synx link.
// The player bar reads this state with useSyncExternalStore.
import { coverUrl, playUrl, recordPlay, type Song } from './client';

export type Repeat = 'off' | 'context' | 'track';
export type Immersive = 'off' | 'wide' | 'immersive';

// Your personal sound profile. Each value is 0 to 1 except spread, which is in degrees (0 to 90).
export type SpatialProfile = {
  spread: number; // how far the left and right parts sit from the centre
  depth: number; // how strongly the music moves the parts (0 = still, 1 = follows the music closely)
  room: number; // how much room reverb you hear
  bright: number; // how much air (top end) is lifted
};
export const DEFAULT_SPATIAL: SpatialProfile = { spread: 65, depth: 0.7, room: 0.3, bright: 0.5 };

// The equaliser has five bands. Each gain is in decibels, from -12 to +12.
export const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000];
export const EQ_LABELS = ['60 Hz', '230 Hz', '910 Hz', '3.6 kHz', '14 kHz'];
// The frequency range each band covers, for measuring the song. Edges are in Hz.
const EQ_RANGES: [number, number][] = [
  [20, 150],
  [150, 500],
  [500, 2000],
  [2000, 7000],
  [7000, 20000],
];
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
  spatial: SpatialProfile;
  autoTune: boolean; // adjusts the equaliser to each song, in real time
};

// A buffer the browser's audio measuring functions can fill. They require a plain ArrayBuffer behind it.
type Buffer32 = Float32Array<ArrayBuffer>;
const buffer32 = (length: number): Buffer32 => new Float32Array(new ArrayBuffer(length * 4));

const audio = new Audio();
audio.preload = 'metadata'; // fetch only what plays, not the whole song ahead of time
// The audio must be readable by the sound effects. The Synx play route allows this (see the server).
audio.crossOrigin = 'anonymous';

const IMMERSIVE_KEY = 'synx_immersive';
const EQ_KEY = 'synx_eq';
const PRESETS_KEY = 'synx_eq_presets';
const SPATIAL_KEY = 'synx_spatial';
const AUTOTUNE_KEY = 'synx_autotune';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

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

const readSpatial = (): SpatialProfile => {
  try {
    const v = JSON.parse(localStorage.getItem(SPATIAL_KEY) || 'null') as Partial<SpatialProfile> | null;
    if (v) {
      return {
        spread: clamp(Number(v.spread ?? DEFAULT_SPATIAL.spread), 0, 90),
        depth: clamp(Number(v.depth ?? DEFAULT_SPATIAL.depth), 0, 1),
        room: clamp(Number(v.room ?? DEFAULT_SPATIAL.room), 0, 1),
        bright: clamp(Number(v.bright ?? DEFAULT_SPATIAL.bright), 0, 1),
      };
    }
  } catch {
    /* fall through */
  }
  return { ...DEFAULT_SPATIAL };
};

const readAutoTune = (): boolean => {
  try {
    return localStorage.getItem(AUTOTUNE_KEY) === 'on';
  } catch {
    return false;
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
  equaliser: readEq(),
  spatial: readSpatial(),
  autoTune: readAutoTune(),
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

// ---- Sound: music-driven placement, auto tune, room, equaliser --------------------------------
// The mix is split into three parts, each placed around the listener in 3D:
//   - the left channel, the right channel, and the centre (usually the vocal).
// Several times a second the engine measures how loud each part is. A louder part moves closer, and the
// parts swing left or right with where the music leans. With Auto Tune on, it also measures the song's
// tone and nudges each equaliser band toward an even balance, so the tone adapts to the song as it plays.
// Built the first time a song plays, because browsers only allow sound effects after a click.
type Sound = {
  ctx: AudioContext;
  direct: GainNode;
  spatial: GainNode;
  eqIn: GainNode;
  pL: PannerNode;
  pR: PannerNode;
  pC: PannerNode;
  aL: AnalyserNode;
  aR: AnalyserNode;
  aC: AnalyserNode;
  aMix: AnalyserNode;
  bL: Buffer32;
  bR: Buffer32;
  bC: Buffer32;
  bMix: Buffer32;
  room: GainNode;
  bass: BiquadFilterNode;
  air: BiquadFilterNode;
  bands: BiquadFilterNode[];
  autoOffset: number[]; // what Auto Tune adds to each band right now, in decibels
  timer: ReturnType<typeof setInterval> | null;
};
let sound: Sound | null = null;

// The room: a short burst of noise that fades out, two channels, about two seconds long.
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

// How loud a part is right now (root mean square, roughly 0 to 1).
const level = (node: AnalyserNode, buf: Buffer32): number => {
  node.getFloatTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / buf.length);
};

// The effective settings for the current mode: Wide is calmer and narrower, Immersive is your full profile.
const effective = (): SpatialProfile => {
  const p = state.spatial;
  if (state.immersive === 'wide') {
    return { spread: p.spread * 0.5, depth: p.depth * 0.4, room: p.room * 0.5, bright: p.bright * 0.5 };
  }
  return p;
};

// Places the three parts around the listener from what is playing right now.
const placeParts = (s: Sound) => {
  const t = s.ctx.currentTime;
  const eff = effective();
  const eL = level(s.aL, s.bL);
  const eR = level(s.aR, s.bR);
  const eC = level(s.aC, s.bC);

  // Where the music leans: -1 = all left, +1 = all right. The parts swing with it, scaled by depth.
  const lean = (eR - eL) / (eL + eR + 1e-6);
  const swing = lean * eff.depth;
  const radius = 2.4;
  // Louder parts come closer: pull in by up to 1.2 metres at full depth.
  const near = (e: number) => radius - Math.min(1.2, e * 8) * eff.depth;

  const place = (node: PannerNode, deg: number, dist: number) => {
    const a = (deg * Math.PI) / 180;
    node.positionX.setTargetAtTime(Math.sin(a) * dist, t, 0.05);
    node.positionY.setTargetAtTime(0, t, 0.05);
    node.positionZ.setTargetAtTime(-Math.cos(a) * dist, t, 0.05);
  };

  place(s.pL, -eff.spread + swing * eff.spread * 0.5, near(eL));
  place(s.pR, eff.spread + swing * eff.spread * 0.5, near(eR));
  place(s.pC, swing * eff.spread * 0.25, near(eC));
};

// Auto Tune: measures the song's average level in each band and moves each band toward the average,
// so the tone evens out. Changes are limited to 6 dB either way, and they settle smoothly.
const autoTune = (s: Sound) => {
  const bins = s.aMix.frequencyBinCount;
  const sampleRate = s.ctx.sampleRate;
  const db = s.bMix;
  s.aMix.getFloatFrequencyData(db);

  const levels = EQ_RANGES.map(([lo, hi]) => {
    const from = Math.max(1, Math.floor((lo * s.aMix.fftSize) / sampleRate));
    const to = Math.min(bins - 1, Math.ceil((hi * s.aMix.fftSize) / sampleRate));
    let sum = 0;
    let count = 0;
    for (let i = from; i <= to; i++) {
      if (Number.isFinite(db[i])) {
        sum += db[i];
        count++;
      }
    }
    return count ? sum / count : -120;
  });

  const avg = levels.reduce((a, b) => a + b, 0) / levels.length;
  const t = s.ctx.currentTime;
  s.bands.forEach((band, i) => {
    // Quiet bands are lifted, loud bands are eased back, a little at a time.
    const want = clamp((avg - levels[i]) * 0.25, -6, 6);
    s.autoOffset[i] = s.autoOffset[i] * 0.9 + want * 0.1;
    const manual = state.equaliser[i] ?? 0;
    band.gain.setTargetAtTime(clamp(manual + s.autoOffset[i], -12, 12), t, 0.3);
  });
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

    const aL = ctx.createAnalyser();
    aL.fftSize = 256;
    const aR = ctx.createAnalyser();
    aR.fftSize = 256;
    const aC = ctx.createAnalyser();
    aC.fftSize = 256;
    const aMix = ctx.createAnalyser();
    aMix.fftSize = 2048;
    const bL = buffer32(aL.fftSize);
    const bR = buffer32(aR.fftSize);
    const bC = buffer32(aC.fftSize);
    const bMix = buffer32(aMix.frequencyBinCount);

    const room = ctx.createGain();
    const convolver = ctx.createConvolver();
    convolver.buffer = makeRoom(ctx);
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

    // The whole mix is measured for Auto Tune.
    source.connect(aMix);

    // The split path: left, right and centre each go to their own place around the listener.
    source.connect(splitter);
    splitter.connect(gL, 0);
    splitter.connect(gR, 1);
    splitter.connect(gM, 0);
    splitter.connect(gM, 1);
    gL.connect(aL);
    gR.connect(aR);
    gM.connect(aC);
    gL.connect(pL);
    gR.connect(pR);
    gM.connect(pC);
    pL.connect(master);
    pR.connect(master);
    pC.connect(master);
    master.connect(spatial);
    spatial.connect(eqIn);

    // The room: the placed sound feeds the room, and the room comes back in at the level you chose.
    master.connect(convolver);
    convolver.connect(room);
    room.connect(eqIn);

    // Tone and equaliser, then the speakers or headphones.
    eqIn.connect(bass);
    bass.connect(air);
    let node: AudioNode = air;
    for (const b of bands) {
      node.connect(b);
      node = b;
    }
    node.connect(ctx.destination);

    const s: Sound = {
      ctx,
      direct,
      spatial,
      eqIn,
      pL,
      pR,
      pC,
      aL,
      aR,
      aC,
      aMix,
      bL,
      bR,
      bC,
      bMix,
      room,
      bass,
      air,
      bands,
      autoOffset: EQ_FREQUENCIES.map(() => 0),
      timer: null,
    };
    sound = s;
    applySound();
    // Follows the music: re-places the parts and tunes the tone while a song plays.
    s.timer = setInterval(() => {
      if (!sound || audio.paused) return;
      if (state.immersive !== 'off') placeParts(sound);
      if (state.autoTune) autoTune(sound);
    }, 60);
    return s;
  } catch {
    return null;
  }
};

const applySound = () => {
  if (!sound) return;
  const mode = state.immersive;
  const on = mode !== 'off';
  const eff = effective();
  const t = sound.ctx.currentTime;
  sound.direct.gain.setTargetAtTime(on ? 0 : 1, t, 0.05);
  sound.spatial.gain.setTargetAtTime(on ? 1 : 0, t, 0.05);
  sound.room.gain.setTargetAtTime(on ? eff.room * 0.4 : 0, t, 0.05);
  sound.bass.gain.setTargetAtTime(on ? (mode === 'wide' ? 2 : 3) : 0, t, 0.05);
  sound.air.gain.setTargetAtTime(on ? eff.bright * 6 : 0, t, 0.05);
  sound.bands.forEach((band, i) => {
    // Without Auto Tune the bands follow your manual settings exactly.
    const auto = state.autoTune ? sound!.autoOffset[i] : 0;
    band.gain.setTargetAtTime(clamp((state.equaliser[i] ?? 0) + auto, -12, 12), t, 0.05);
  });
  if (on) placeParts(sound);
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

// Auto Tune on or off. When on, the equaliser adapts to each song as it plays. Remembered between visits.
export function setAutoTune(on: boolean): void {
  try {
    localStorage.setItem(AUTOTUNE_KEY, on ? 'on' : 'off');
  } catch {
    /* ignore storage errors */
  }
  if (sound) sound.autoOffset = EQ_FREQUENCIES.map(() => 0);
  set({ autoTune: on });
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
  try {
    localStorage.setItem(SPATIAL_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  set({ spatial: next });
  applySound();
}

// The five equaliser bands, in decibels. Remembered between visits.
export function setEqualiser(gains: Equaliser): void {
  const clean = EQ_FREQUENCIES.map((_, i) => clamp(Number(gains[i]) || 0, -12, 12));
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
