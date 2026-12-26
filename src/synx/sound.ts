// The sound engine: spatial placement, the adaptive sound controller, room reverb and the five-band equaliser.
// It works on the player's <audio> element. Playback (songs, queue, state) lives in player.ts.
//
// The mix is split into three parts, each placed around the listener in 3D: left, right, and the centre.
// Several times a second the engine measures how loud each part is, and moves the parts with the music.
//
// The adaptive controller ("Auto Tune") listens to the song and corrects it on five goals:
//   - vocal clarity: lifts the speech band when the vocal is buried
//   - mud: trims the boxy build-up in the low-mids
//   - harshness: eases the sharp upper-mids when they spike
//   - balance: keeps the bands evenly weighted over the song
//   - clipping protection: lowers the output when peaks hit the ceiling, and recovers slowly
// Each correction is limited, and the total stays inside a safe range, so the sound stays good.
// Your manual equaliser always applies underneath, and Auto Tune only adds on top of it.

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

// How far Auto Tune may move any band in total, in decibels. This is the safety range.
const MAX_CORRECTION = 8;
// How far the output may be pulled down to protect against clipping, in decibels.
const MAX_CLIP_CUT = 6;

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
  bMixTime: Float32Array<ArrayBuffer>;
  // The controller's memory for the current song.
  learned: number[]; // the song's long-term average level per band, in decibels
  learnedSeen: boolean;
  correction: number[]; // the smoothed correction per band, in decibels
  clipCut: number; // how far the output is currently pulled down, in decibels (0 to MAX_CLIP_CUT)
  outGain: GainNode; // the output stage, where clipping protection lowers the level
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

// The whole mix, measured: average level per band in decibels, and the speech-band ratio.
const measure = (e: Engine) => {
  const bins = e.aMix.frequencyBinCount;
  const sampleRate = e.ctx.sampleRate;
  e.aMix.getFloatFrequencyData(e.bMix);

  const bandDb = (lo: number, hi: number) => {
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
  };

  const bands = EQ_RANGES.map(([lo, hi]) => bandDb(lo, hi));
  // Vocal clarity: how much of the sound sits in the speech range (about 1 to 4 kHz) compared with the rest.
  const speech = bandDb(1000, 4000);
  const whole = bandDb(150, 12000);
  const vocalRatio = speech - whole; // in decibels; higher means the vocal is well forward
  return { bands, vocalRatio };
};

// The highest sample right now on either side, from 0 to 1. Used for clipping protection.
const peakNow = (e: Engine): number => {
  e.aMix.getFloatTimeDomainData(e.bMixTime);
  let peak = 0;
  for (let i = 0; i < e.bMixTime.length; i++) {
    const v = Math.abs(e.bMixTime[i]);
    if (v > peak) peak = v;
  }
  return peak;
};

// The adaptive controller. Runs on every tick while a song plays.
const adapt = (e: Engine, st: SoundSettings) => {
  const { bands: now, vocalRatio } = measure(e);
  // Ignore silence: nothing to learn from.
  if (now.every((v) => v < -90)) return;

  // 1. Learn the song's long-term tone. The memory is about 8 seconds, so single beats barely move it.
  const alpha = 0.02;
  if (!e.learnedSeen) {
    e.learned = [...now];
    e.learnedSeen = true;
  } else {
    e.learned = e.learned.map((v, i) => v * (1 - alpha) + now[i] * alpha);
  }
  const balanceTarget = e.learned.reduce((a, b) => a + b, 0) / e.learned.length;

  // 2. Goals, each a gentle nudge per band, in decibels.
  const want = e.learned.map((v) => (balanceTarget - v) * 0.3); // balance: lift quiet bands, ease loud ones

  // Vocal clarity: when the vocal sits below its usual place in the mix, lift the speech bands (indexes 2 and 3).
  if (vocalRatio < -3) {
    want[2] += 1.2;
    want[3] += 1.5;
  }
  // Mud: when the low-mids (indexes 1) build up well above the rest, trim them.
  if (e.learned[1] > balanceTarget + 2) want[1] -= 1.5;
  // Harshness: when the upper-mids (index 3) spike well above the speech band, ease them.
  if (e.learned[3] > e.learned[2] + 3) want[3] -= 1.5;

  // 3. Aggression: how strongly the controller acts. Full authority, scaled by how much you allow.
  const drive = 0.3 + 0.7 * clamp(st.autoTune ? 1 : 0, 0, 1);
  e.correction = e.correction.map((c, i) => {
    const target = clamp(c * 0.9 + clamp(want[i], -4, 4) * drive * 0.1, -MAX_CORRECTION, MAX_CORRECTION);
    return target;
  });

  // 4. Clipping protection: when peaks hit the ceiling, pull the output down; recover slowly when it is clear.
  const peak = peakNow(e);
  if (peak > 0.93) e.clipCut = Math.min(MAX_CLIP_CUT, e.clipCut + 1.0);
  else e.clipCut = Math.max(0, e.clipCut - 0.05);

  // 5. Apply everything on top of your manual bands, as smooth ramps.
  const t = e.ctx.currentTime;
  e.bands.forEach((band, i) => {
    const total = clamp((st.equaliser[i] ?? 0) + e.correction[i], -12, 12);
    band.gain.setTargetAtTime(total, t, 0.25);
  });
  e.outGain.gain.setTargetAtTime(Math.pow(10, -e.clipCut / 20), t, 0.2);

  // 6. Report the live change a few times a second, to keep the screen calm.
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
    // Your manual bands always apply. The controller's correction is added only when Auto Tune is on.
    const auto = st.autoTune ? e.correction[i] : 0;
    band.gain.setTargetAtTime(clamp((st.equaliser[i] ?? 0) + auto, -12, 12), t, 0.05);
  });
  if (on) placeParts(e, st);
};

// Starts a new song: the controller learns the tone again from scratch.
export const resetLearning = () => {
  if (!engine) return;
  engine.learnedSeen = false;
  engine.correction = zeros();
  engine.clipCut = 0;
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
    const outGain = ctx.createGain();

    // The untouched path (Off mode).
    source.connect(direct);
    direct.connect(eqIn);

    // The whole mix is measured for the controller.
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

    // Tone and equaliser, then the output stage (where clipping protection acts), then the speakers.
    eqIn.connect(bass);
    bass.connect(air);
    let node: AudioNode = air;
    for (const b of bands) {
      node.connect(b);
      node = b;
    }
    node.connect(outGain);
    outGain.connect(ctx.destination);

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
      bMixTime: M.time,
      learned: zeros(),
      learnedSeen: false,
      correction: zeros(),
      clipCut: 0,
      outGain,
      room,
      bass,
      air,
      bands,
      lastUiAt: 0,
    };
    applySound();

    // Follows the music: re-places the parts and runs the controller while a song plays.
    setInterval(() => {
      if (!engine || !hooks || h.audio.paused) return;
      const st = hooks.settings();
      if (st.immersive !== 'off') placeParts(engine, st);
      if (st.autoTune) adapt(engine, st);
    }, 60);

    return ctx;
  } catch {
    return null;
  }
};

// Turns Auto Tune's correction off: the bands return to your manual settings at once.
export const clearAutoTune = () => {
  if (!engine) return;
  engine.correction = zeros();
  engine.clipCut = 0;
  engine.outGain.gain.setTargetAtTime(1, engine.ctx.currentTime, 0.2);
};
