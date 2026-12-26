// The sound engine: spatial placement, adaptive Auto Tune, room reverb and the five-band equaliser.
// It works on the player's <audio> element. Playback (songs, queue, state) lives in player.ts.
//
// The mix is split into three parts, each placed around the listener in 3D: left, right, and the centre.
// Several times a second the engine measures how loud each part is. A louder part moves closer, and the
// parts swing left or right with where the music leans.
//
// Auto Tune learns the song's tone rather than reacting to single beats:
//   1. It keeps a slow running average of how loud each frequency band is (about 8 seconds of memory).
//   2. It measures how far each band sits from the average of all bands.
//   3. The correction is smoothed, limited to 6 dB either way, and added on top of your manual bands.
//   4. It learns again for each new song, so one song's tone never carries into the next.

export const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000];
// The frequency range each band covers, for measuring the song. Edges are in Hz.
const EQ_RANGES: [number, number][] = [
  [20, 150],
  [150, 500],
  [500, 2000],
  [2000, 7000],
  [7000, 20000],
];

export type Immersive = 'off' | 'wide' | 'immersive';
export type SpatialProfile = { spread: number; depth: number; room: number; bright: number };

// What the engine needs from the player, read on every tick so changes apply at once.
export type SoundSettings = {
  immersive: Immersive;
  equaliser: number[];
  spatial: SpatialProfile;
  autoTune: boolean;
};

export type SoundHooks = {
  audio: HTMLAudioElement;
  settings: () => SoundSettings;
  // Called a few times a second with what Auto Tune is adding right now, so the sound window can show it.
  onAutoGains: (gains: number[]) => void;
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const zeros = () => EQ_FREQUENCIES.map(() => 0);

type Engine = {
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
  bL: Float32Array<ArrayBuffer>;
  bR: Float32Array<ArrayBuffer>;
  bC: Float32Array<ArrayBuffer>;
  bMix: Float32Array<ArrayBuffer>;
  learned: number[];
  learnedSeen: boolean;
  correction: number[];
  room: GainNode;
  bass: BiquadFilterNode;
  air: BiquadFilterNode;
  bands: BiquadFilterNode[];
  lastUiAt: number;
};

let engine: Engine | null = null;
let hooks: SoundHooks | null = null;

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

// An analyser with its own buffers of the right type for the browser's audio API.
const makeAnalyser = (ctx: AudioContext, size: number) => {
  const node = ctx.createAnalyser();
  node.fftSize = size;
  const time = new Float32Array(new ArrayBuffer(node.fftSize * 4));
  const freq = new Float32Array(new ArrayBuffer(node.frequencyBinCount * 4));
  return { node, time, freq };
};

// How loud a part is right now (root mean square, roughly 0 to 1).
const level = (node: AnalyserNode, buf: Float32Array<ArrayBuffer>): number => {
  node.getFloatTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / buf.length);
};

// The effective settings for the current mode: Wide is calmer and narrower, Immersive is your full profile.
const effective = (st: SoundSettings): SpatialProfile => {
  const p = st.spatial;
  if (st.immersive === 'wide') {
    return { spread: p.spread * 0.5, depth: p.depth * 0.4, room: p.room * 0.5, bright: p.bright * 0.5 };
  }
  return p;
};

// Places the three parts around the listener from what is playing right now.
const placeParts = (e: Engine, st: SoundSettings) => {
  const t = e.ctx.currentTime;
  const eff = effective(st);
  const eL = level(e.aL, e.bL);
  const eR = level(e.aR, e.bR);
  const eC = level(e.aC, e.bC);

  // Where the music leans: -1 = all left, +1 = all right. The parts swing with it, scaled by depth.
  const lean = (eR - eL) / (eL + eR + 1e-6);
  const swing = lean * eff.depth;
  const radius = 2.4;
  // Louder parts come closer: pull in by up to 1.2 metres at full depth.
  const near = (v: number) => radius - Math.min(1.2, v * 8) * eff.depth;

  const place = (node: PannerNode, deg: number, dist: number) => {
    const a = (deg * Math.PI) / 180;
    node.positionX.setTargetAtTime(Math.sin(a) * dist, t, 0.05);
    node.positionY.setTargetAtTime(0, t, 0.05);
    node.positionZ.setTargetAtTime(-Math.cos(a) * dist, t, 0.05);
  };

  place(e.pL, -eff.spread + swing * eff.spread * 0.5, near(eL));
  place(e.pR, eff.spread + swing * eff.spread * 0.5, near(eR));
  place(e.pC, swing * eff.spread * 0.25, near(eC));
};

// Average level of the whole mix in each band right now, in decibels.
const bandLevels = (e: Engine): number[] => {
  const bins = e.aMix.frequencyBinCount;
  const sampleRate = e.ctx.sampleRate;
  e.aMix.getFloatFrequencyData(e.bMix);
  return EQ_RANGES.map(([lo, hi]) => {
    const from = Math.max(1, Math.floor((lo * e.aMix.fftSize) / sampleRate));
    const to = Math.min(bins - 1, Math.ceil((hi * e.aMix.fftSize) / sampleRate));
    let sum = 0;
    let count = 0;
    for (let i = from; i <= to; i++) {
      if (Number.isFinite(e.bMix[i])) {
        sum += e.bMix[i];
        count++;
      }
    }
    return count ? sum / count : -120;
  });
};

// The adaptive tuning. Runs on every tick while a song plays.
const adaptTone = (e: Engine, st: SoundSettings) => {
  const now = bandLevels(e);
  // Ignore silence: nothing to learn from.
  if (now.every((v) => v < -90)) return;

  // 1. Learn the song's long-term tone. The memory is slow, so single beats barely move it.
  const alpha = 0.02;
  if (!e.learnedSeen) {
    e.learned = [...now];
    e.learnedSeen = true;
  } else {
    e.learned = e.learned.map((v, i) => v * (1 - alpha) + now[i] * alpha);
  }

  // 2. The balance point: the average of all bands. Bands far below it are lifted, far above are eased.
  const target = e.learned.reduce((a, b) => a + b, 0) / e.learned.length;

  // 3. A gentle correction per band, limited to 6 dB, smoothed so it never jumps.
  const want = e.learned.map((v) => clamp((target - v) * 0.3, -6, 6));
  e.correction = e.correction.map((c, i) => c * 0.95 + want[i] * 0.05);

  // 4. Apply it on top of your manual settings, as a smooth ramp.
  const t = e.ctx.currentTime;
  e.bands.forEach((band, i) => {
    const total = clamp((st.equaliser[i] ?? 0) + e.correction[i], -12, 12);
    band.gain.setTargetAtTime(total, t, 0.25);
  });

  // 5. Report the live change a few times a second, not on every tick, to keep the screen calm.
  const nowMs = performance.now();
  if (nowMs - e.lastUiAt > 250) {
    e.lastUiAt = nowMs;
    hooks?.onAutoGains(e.correction.map((c) => Math.round(c * 10) / 10));
  }
};

// Applies the current settings to the graph.
export const applySound = () => {
  if (!engine || !hooks) return;
  const st = hooks.settings();
  const e = engine;
  const on = st.immersive !== 'off';
  const eff = effective(st);
  const t = e.ctx.currentTime;
  e.direct.gain.setTargetAtTime(on ? 0 : 1, t, 0.05);
  e.spatial.gain.setTargetAtTime(on ? 1 : 0, t, 0.05);
  e.room.gain.setTargetAtTime(on ? eff.room * 0.4 : 0, t, 0.05);
  e.bass.gain.setTargetAtTime(on ? (st.immersive === 'wide' ? 2 : 3) : 0, t, 0.05);
  e.air.gain.setTargetAtTime(on ? eff.bright * 6 : 0, t, 0.05);
  e.bands.forEach((band, i) => {
    // Your manual bands always apply. Auto Tune's correction is added only when it is on.
    const auto = st.autoTune ? e.correction[i] : 0;
    band.gain.setTargetAtTime(clamp((st.equaliser[i] ?? 0) + auto, -12, 12), t, 0.05);
  });
  if (on) placeParts(e, st);
};

// Starts a new song: Auto Tune learns the tone again from scratch.
export const resetLearning = () => {
  if (!engine) return;
  engine.learnedSeen = false;
  engine.correction = zeros();
  hooks?.onAutoGains(zeros());
};

// Builds the graph the first time a song plays, because browsers only allow sound after a click.
// Returns the audio context so the player can resume it.
export const ensureSound = (h: SoundHooks): AudioContext | null => {
  if (engine) return engine.ctx;
  hooks = h;
  try {
    const ctx = new AudioContext();
    const source = ctx.createMediaElementSource(h.audio);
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
    const L = makeAnalyser(ctx, 256);
    const R = makeAnalyser(ctx, 256);
    const C = makeAnalyser(ctx, 256);
    const M = makeAnalyser(ctx, 2048);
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
    source.connect(M.node);

    // The split path: left, right and centre each go to their own place around the listener.
    source.connect(splitter);
    splitter.connect(gL, 0);
    splitter.connect(gR, 1);
    splitter.connect(gM, 0);
    splitter.connect(gM, 1);
    gL.connect(L.node);
    gR.connect(R.node);
    gM.connect(C.node);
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

    engine = {
      ctx,
      direct,
      spatial,
      eqIn,
      pL,
      pR,
      pC,
      aL: L.node,
      aR: R.node,
      aC: C.node,
      aMix: M.node,
      bL: L.time,
      bR: R.time,
      bC: C.time,
      bMix: M.freq,
      learned: zeros(),
      learnedSeen: false,
      correction: zeros(),
      room,
      bass,
      air,
      bands,
      lastUiAt: 0,
    };
    applySound();

    // Follows the music: re-places the parts and tunes the tone while a song plays.
    setInterval(() => {
      if (!engine || !hooks || h.audio.paused) return;
      const st = hooks.settings();
      if (st.immersive !== 'off') placeParts(engine, st);
      if (st.autoTune) adaptTone(engine, st);
    }, 60);

    return ctx;
  } catch {
    return null;
  }
};

// Turns Auto Tune's correction off: the bands return to your manual settings at once.
export const clearAutoTune = () => {
  if (engine) engine.correction = zeros();
};
