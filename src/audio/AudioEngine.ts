/**
 * Procedural Web Audio: lookahead step sequencer + synth voices.
 *  - Morning: Acid Jazz / Funk (FM Rhodes 9th/13th chords, slap bass, swung 16th hats)
 *  - Night: Jazz Fusion / Pop (detuned brass stabs + lead, saw pad, octave bass, 4-on-floor);
 *    Rainbow Fever adds a 16th-note arp, open hats and opens the filters.
 *  - Title: Disco Pop (four-on-the-floor, octave disco bass, string stabs + swoops, pop hook, tambourine)
 *  - SFX: glass clink, ice shake, register chime, combo sparkle, buzzer, rent drum roll + chime, etc.
 */

export type SongId = 'morning' | 'night' | 'title';

const STORAGE_KEY = 'twinkdom.audio';

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

interface Song {
  bpm: number;
  swing: number;
  chords: { bass: number; voicing: number[] }[];
}

const SONGS: Record<SongId, Song> = {
  morning: {
    bpm: 98,
    swing: 0.14,
    chords: [
      { bass: 38, voicing: [65, 69, 72, 76] }, // Dm9
      { bass: 43, voicing: [65, 71, 76] }, // G13
      { bass: 40, voicing: [67, 71, 74, 78] }, // Em9
      { bass: 45, voicing: [61, 67, 72] }, // A7#9
    ],
  },
  night: {
    bpm: 122,
    swing: 0,
    chords: [
      { bass: 41, voicing: [64, 67, 69, 72] }, // Fmaj9
      { bass: 43, voicing: [62, 67, 69, 71] }, // G6/9
      { bass: 40, voicing: [62, 67, 71, 74] }, // Em7
      { bass: 45, voicing: [60, 64, 67, 71] }, // Am9
    ],
  },
  title: {
    bpm: 120,
    swing: 0,
    chords: [
      { bass: 41, voicing: [64, 69, 72, 76] }, // Fmaj7
      { bass: 43, voicing: [65, 71, 74, 77] }, // G7
      { bass: 40, voicing: [64, 67, 71, 74] }, // Em7
      { bass: 45, voicing: [64, 67, 72, 76] }, // Am7
    ],
  },
};

// Night lead melody (64 sixteenths, -1 = rest), C major pentatonic with fusion passing tones.
const NIGHT_LEAD = [
  76, -1, -1, 79, -1, -1, 81, -1, 79, -1, 76, -1, 74, -1, -1, -1,
  74, -1, -1, 76, -1, -1, 79, -1, 81, -1, 83, -1, 81, -1, -1, -1,
  79, -1, -1, 76, -1, -1, 74, -1, 76, -1, 79, -1, 74, -1, 72, -1,
  72, -1, -1, 74, -1, 76, -1, 79, -1, -1, 81, -1, 84, -1, -1, -1,
];

// Title pop hook (64 sixteenths, -1 = rest): bouncy, syncopated, C major.
const TITLE_HOOK = [
  72, -1, 72, -1, 74, -1, 76, -1, -1, -1, 77, -1, 76, -1, 74, -1,
  74, -1, 74, -1, 76, -1, 79, -1, -1, -1, 77, -1, 76, -1, 74, -1,
  76, -1, 76, -1, 79, -1, 83, -1, -1, -1, 81, -1, 79, -1, 76, -1,
  81, -1, -1, 79, -1, -1, 76, -1, 79, -1, 81, -1, 84, -1, -1, -1,
];

// Morning slap bass per bar: [step, semitone offset from root, pop(octave slap)]
const FUNK_BASS: [number, number, boolean][] = [
  [0, 0, false], [3, 12, true], [4, 0, false], [6, 7, false], [7, 0, false],
  [8, 0, false], [10, 10, false], [11, 12, true], [13, 0, false], [14, 7, false],
];

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private sfxBus!: GainNode;
  private reverbSend!: GainNode;
  private noise!: AudioBuffer;
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private stepsPlayed = 0;
  /** stepsPlayed when the current song began, so song-relative loops (intro, A/B sections) restart. */
  private songStartStep = 0;
  private song: SongId | null = null;
  private wantedSong: SongId = 'title';
  muted = false;
  volume = 0.7;
  fever = false;

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as { muted?: boolean; volume?: number };
      if (typeof saved.muted === 'boolean') this.muted = saved.muted;
      if (typeof saved.volume === 'number') this.volume = Math.min(1, Math.max(0, saved.volume));
    } catch {
      /* ignore corrupt settings */
    }
    const unlock = () => {
      this.unlock();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    // Build the whole audio graph (reverb, noise, scheduler) right away so the first tap only has
    // to resume it. If the browser already allows autoplay for this site, music starts immediately.
    this.prepare();
  }

  private readonly runningListeners: (() => void)[] = [];

  /** Call `cb` once audio is actually running (right away if it already is). */
  onRunning(cb: () => void): void {
    if (this.ctx?.state === 'running') cb();
    else this.runningListeners.push(cb);
  }

  get started(): boolean {
    return this.ctx !== null;
  }

  /** Diagnostics for headless checks: context state, current song, notes scheduled so far. */
  status(): { started: boolean; state: string; song: SongId | null; steps: number; muted: boolean } {
    return { started: this.started, state: this.ctx?.state ?? 'none', song: this.song, steps: this.stepsPlayed, muted: this.muted };
  }

  unlock(): void {
    if (!this.ctx) this.prepare();
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume();
  }

  /** Create the context + graph and queue the wanted song. May start suspended until a user gesture. */
  private prepare(): void {
    if (this.ctx) return;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    let ctx: AudioContext;
    try {
      ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    this.ctx = ctx;
    ctx.addEventListener('statechange', () => {
      if (ctx.state !== 'running') return;
      for (const cb of this.runningListeners.splice(0)) cb();
    });
    // Some browsers resume a fresh context on their own when autoplay is allowed.
    void ctx.resume().catch(() => undefined);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.master = ctx.createGain();
    this.master.connect(comp).connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.55;
    this.musicBus.connect(this.master);
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);
    // Generated plate-ish reverb
    const conv = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 1.8);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    conv.buffer = ir;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.22;
    this.reverbSend.connect(conv).connect(this.master);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = this.noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.applyVolume();
    this.playSong(this.wantedSong);
  }

  // ------------------------------------------------------------------ settings

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyVolume();
    this.save();
  }

  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v));
    this.applyVolume();
    this.save();
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ muted: this.muted, volume: this.volume }));
    } catch {
      /* storage unavailable */
    }
  }

  private applyVolume(): void {
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  // ------------------------------------------------------------------ music

  playSong(id: SongId): void {
    this.wantedSong = id;
    const ctx = this.ctx;
    if (!ctx || this.song === id) return;
    const g = this.musicBus.gain;
    g.cancelScheduledValues(ctx.currentTime);
    if (this.song === null) {
      // First song: start on the very first beat at full level, no fade.
      g.setValueAtTime(0.55, ctx.currentTime);
      this.nextTime = ctx.currentTime + 0.03;
    } else {
      // Song change: dip, switch, swell back.
      g.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
      g.setTargetAtTime(0.55, ctx.currentTime + 0.5, 0.25);
      this.nextTime = ctx.currentTime + 0.5;
    }
    this.song = id;
    this.step = 0;
    this.songStartStep = this.stepsPlayed;
    if (this.timer === null) this.timer = window.setInterval(() => this.schedule(), 25);
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.song) return;
    const song = SONGS[this.song];
    const sixteenth = 60 / song.bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.14) {
      const swing = this.step % 2 === 1 ? song.swing * sixteenth : 0;
      this.playStep(this.song, this.step, this.nextTime + swing, sixteenth);
      this.stepsPlayed++;
      this.nextTime += sixteenth;
      this.step = (this.step + 1) % 64;
    }
  }

  private playStep(id: SongId, step: number, t: number, s16: number): void {
    const song = SONGS[id];
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const chord = song.chords[bar];
    if (id === 'title') {
      this.playDisco(step, t, s16);
      return;
    }
    if (id === 'morning') {
      // Drums: kick 0, 7, 10; snare 4, 12; ghosts; swung hats
      if (s === 0 || s === 7 || s === 10) this.kick(t, s === 0 ? 0.9 : 0.6);
      if (s === 4 || s === 12) this.snare(t, 0.55);
      if (s === 9 || s === 15) this.snare(t, 0.12);
      this.hat(t, s % 4 === 2 ? 0.28 : s % 2 === 0 ? 0.18 : 0.09, s === 14);
      // Rhodes comping
      const comp: Record<number, number> = { 0: 3.2, 6: 1, 10: 1.4, 14: 2 };
      if (comp[s] !== undefined) for (const n of chord.voicing) this.rhodes(t, n, comp[s] * s16, s === 0 ? 0.22 : 0.15);
      // Slap bass
      for (const [st, off, pop] of FUNK_BASS) if (st === s) this.slapBass(t, chord.bass + off, s16 * 1.6, pop);
      return;
    }
    // Night: pop fusion
    const fever = this.fever;
    if (s % 4 === 0) this.kick(t, 0.9);
    if (fever && s % 4 === 2 && s === 14) this.kick(t, 0.5);
    if (s === 4 || s === 12) {
      this.snare(t, 0.6);
      this.clap(t, 0.35);
    }
    if (s % 2 === 1 || fever) this.hat(t, s % 4 === 2 ? 0.24 : 0.12, s % 4 === 2);
    else this.hat(t, 0.08, false);
    if (s === 0) for (const n of chord.voicing) this.pad(t, n - 12, s16 * 16, fever ? 0.07 : 0.05);
    if ([0, 3, 6, 11, 14].includes(s)) for (const n of chord.voicing.slice(-3)) this.brass(t, n, s16 * (s === 0 ? 2 : 1.2), 0.07, fever);
    if (s % 2 === 0) this.slapBass(t, chord.bass + (s % 4 === 2 ? 12 : 0) + (s === 14 ? 7 : 0), s16 * 1.4, s % 4 === 2);
    const lead = NIGHT_LEAD[step];
    if (lead >= 0) this.brass(t, lead + (fever ? 12 : 0), s16 * 2.5, 0.11, true);
    if (fever) {
      const tones = chord.voicing;
      this.pluck(t, tones[s % tones.length] + 12 + (Math.floor(s / 4) % 2) * 12, 0.07);
    }
  }

  /**
   * Title theme: Disco Pop. Full groove from the first beat; loops alternate between a sparkly
   * arp (first) and the pop hook.
   */
  private playDisco(step: number, t: number, s16: number): void {
    const chord = SONGS.title.chords[Math.floor(step / 16)];
    const s = step % 16;
    const loop = Math.floor((this.stepsPlayed - this.songStartStep) / 64);
    // Drums: four-on-the-floor, clap+snare on 2 & 4, open hat on every offbeat, 16th tambourine.
    if (s % 4 === 0) this.kick(t, 0.95);
    if (s === 4 || s === 12) {
      this.clap(t, 0.45);
      this.snare(t, 0.35);
    }
    if (s % 4 === 2) this.hat(t, 0.3, true);
    else this.tambourine(t, s % 2 === 1 ? 0.12 : 0.07);
    if (step === 63) this.snare(t, 0.4); // pickup into the loop
    // Disco octave bass: root / octave on every 8th, with a walk-up into the next chord.
    if (s % 2 === 0) {
      const walk = s === 14 ? 7 : s === 12 ? 5 : 0;
      this.slapBass(t, chord.bass + (s % 4 === 2 ? 12 : 0) + (s % 4 === 2 ? 0 : walk), s16 * 1.5, s % 4 === 2);
    }
    // Strings: a lush sustained pad plus syncopated stabs.
    if (s === 0) for (const n of chord.voicing) this.pad(t, n - 12, s16 * 16, 0.05);
    if ([0, 3, 6, 10].includes(s)) {
      for (const n of chord.voicing.slice(-3)) this.brass(t, n, s16 * (s === 0 ? 1.6 : 0.9), 0.06, true);
    }
    // String swoop up into the downbeat at the end of each loop.
    if (step === 56) this.swoop(t, 60, 84, s16 * 8);
    // Melody: sparkle arp on even loops (so it starts on beat one), the pop hook on odd loops (doubled by a bell).
    if (loop % 2 === 1) {
      const lead = TITLE_HOOK[step];
      if (lead >= 0) {
        this.brass(t, lead, s16 * 1.8, 0.1, true);
        this.pluck(t, lead + 12, 0.05);
      }
    } else {
      const tones = chord.voicing;
      this.pluck(t, tones[s % tones.length] + 12 + (Math.floor(s / 4) % 2) * 12, 0.06);
    }
  }

  // ------------------------------------------------------------------ voices

  /** Bright, jingly 16th tambourine/shaker. */
  private tambourine(t: number, vel: number): void {
    const ctx = this.ctx!;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 9500;
    bp.Q.value = 1.4;
    const amp = ctx.createGain();
    this.env(amp, t, vel, 0.004, 0.07);
    this.noiseSrc(t, 0.09).connect(bp).connect(amp);
    this.out(amp, this.musicBus, 0.15);
  }

  /** Disco string glissando: detuned saws gliding up, swelling into the next bar. */
  private swoop(t: number, fromMidi: number, toMidi: number, dur: number): void {
    const ctx = this.ctx!;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(5200, t + dur);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(0.06, t + dur * 0.9);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.15);
    lp.connect(amp);
    this.out(amp, this.musicBus, 0.5);
    for (const det of [-10, 0, 9]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = det;
      o.frequency.setValueAtTime(mtof(fromMidi), t);
      o.frequency.exponentialRampToValueAtTime(mtof(toMidi), t + dur);
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.2);
    }
  }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number): void {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private out(node: AudioNode, bus: GainNode, send = 0): void {
    node.connect(bus);
    if (send > 0 && this.ctx) {
      const s = this.ctx.createGain();
      s.gain.value = send;
      node.connect(s).connect(this.reverbSend);
    }
  }

  private rhodes(t: number, midi: number, dur: number, vel: number): void {
    const ctx = this.ctx!;
    const f = mtof(midi);
    const car = ctx.createOscillator();
    car.frequency.value = f;
    const mod = ctx.createOscillator();
    mod.frequency.value = f;
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(f * 2.2, t);
    modGain.gain.exponentialRampToValueAtTime(f * 0.25, t + 0.25);
    mod.connect(modGain).connect(car.frequency);
    const tine = ctx.createOscillator();
    tine.frequency.value = f * 4.01;
    const tineG = ctx.createGain();
    this.env(tineG, t, vel * 0.25, 0.002, 0.12);
    const amp = ctx.createGain();
    this.env(amp, t, vel, 0.006, dur + 0.5);
    // Gentle tremolo for that Rhodes wobble
    const trem = ctx.createOscillator();
    trem.frequency.value = 5.2;
    const tremG = ctx.createGain();
    tremG.gain.value = vel * 0.25;
    trem.connect(tremG).connect(amp.gain);
    car.connect(amp);
    tine.connect(tineG).connect(amp);
    this.out(amp, this.musicBus, 0.35);
    for (const o of [car, mod, tine, trem]) {
      o.start(t);
      o.stop(t + dur + 0.6);
    }
  }

  private slapBass(t: number, midi: number, dur: number, pop: boolean): void {
    const ctx = this.ctx!;
    const f = mtof(midi);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = f;
    const sub = ctx.createOscillator();
    sub.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 7;
    lp.frequency.setValueAtTime(pop ? 4200 : 2200, t);
    lp.frequency.exponentialRampToValueAtTime(260, t + 0.14);
    const amp = ctx.createGain();
    this.env(amp, t, pop ? 0.34 : 0.4, 0.004, dur);
    const subG = ctx.createGain();
    this.env(subG, t, 0.3, 0.004, dur);
    osc.connect(lp).connect(amp);
    sub.connect(subG);
    this.out(amp, this.musicBus);
    this.out(subG, this.musicBus);
    for (const o of [osc, sub]) {
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  private brass(t: number, midi: number, dur: number, vel: number, bright: boolean): void {
    const ctx = this.ctx!;
    const f = mtof(midi);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2;
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.linearRampToValueAtTime(bright ? 4200 : 2600, t + 0.05);
    lp.frequency.linearRampToValueAtTime(bright ? 2200 : 1300, t + dur);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(vel, t + 0.03);
    amp.gain.setValueAtTime(vel * 0.8, t + dur * 0.8);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.12);
    lp.connect(amp);
    this.out(amp, this.musicBus, 0.3);
    for (const det of [-8, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = det;
      o.connect(lp);
      o.start(t);
      o.stop(t + dur + 0.15);
    }
  }

  private pad(t: number, midi: number, dur: number, vel: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = mtof(midi);
    o.detune.value = Math.random() * 10 - 5;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = this.fever ? 2400 : 1200;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(vel, t + 0.25);
    amp.gain.setValueAtTime(vel, t + dur - 0.3);
    amp.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(lp).connect(amp);
    this.out(amp, this.musicBus, 0.5);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private pluck(t: number, midi: number, vel: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = mtof(midi);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(5000, t);
    lp.frequency.exponentialRampToValueAtTime(600, t + 0.12);
    const amp = ctx.createGain();
    this.env(amp, t, vel, 0.002, 0.14);
    o.connect(lp).connect(amp);
    this.out(amp, this.musicBus, 0.4);
    o.start(t);
    o.stop(t + 0.2);
  }

  private noiseSrc(t: number, dur: number): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur);
    return src;
  }

  private kick(t: number, vel: number, bus = this.musicBus): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(155, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.13);
    const amp = ctx.createGain();
    this.env(amp, t, vel, 0.002, 0.32);
    o.connect(amp);
    this.out(amp, bus);
    o.start(t);
    o.stop(t + 0.4);
  }

  private snare(t: number, vel: number): void {
    const ctx = this.ctx!;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1900;
    bp.Q.value = 0.8;
    const amp = ctx.createGain();
    this.env(amp, t, vel * 0.7, 0.002, 0.17);
    this.noiseSrc(t, 0.22).connect(bp).connect(amp);
    const tone = ctx.createOscillator();
    tone.type = 'triangle';
    tone.frequency.setValueAtTime(210, t);
    tone.frequency.exponentialRampToValueAtTime(160, t + 0.08);
    const tg = ctx.createGain();
    this.env(tg, t, vel * 0.5, 0.002, 0.09);
    tone.connect(tg);
    this.out(amp, this.musicBus, 0.25);
    this.out(tg, this.musicBus);
    tone.start(t);
    tone.stop(t + 0.15);
  }

  private clap(t: number, vel: number): void {
    const ctx = this.ctx!;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1200;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 3; i++) {
      amp.gain.setValueAtTime(vel, t + i * 0.011);
      amp.gain.exponentialRampToValueAtTime(0.01, t + i * 0.011 + 0.01);
    }
    amp.gain.setValueAtTime(vel * 0.8, t + 0.034);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    this.noiseSrc(t, 0.22).connect(bp).connect(amp);
    this.out(amp, this.musicBus, 0.4);
  }

  private hat(t: number, vel: number, open: boolean): void {
    const ctx = this.ctx!;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7200;
    const amp = ctx.createGain();
    this.env(amp, t, vel * 0.5, 0.001, open ? 0.28 : 0.045);
    this.noiseSrc(t, open ? 0.32 : 0.06).connect(hp).connect(amp);
    this.out(amp, this.musicBus);
  }

  private bell(t: number, freq: number, vel: number, decay: number, bus = this.sfxBus): void {
    const ctx = this.ctx!;
    for (const [mult, g] of [[1, 1], [2.76, 0.4], [5.4, 0.2]] as const) {
      const o = ctx.createOscillator();
      o.frequency.value = freq * mult;
      const amp = ctx.createGain();
      this.env(amp, t, vel * g, 0.002, decay / mult);
      o.connect(amp);
      this.out(amp, bus, 0.3);
      o.start(t);
      o.stop(t + decay + 0.05);
    }
  }

  // ------------------------------------------------------------------ SFX

  private now(): number | null {
    return this.ctx ? this.ctx.currentTime + 0.005 : null;
  }

  click(): void {
    const t = this.now();
    if (t === null) return;
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(1100, t);
    o.frequency.exponentialRampToValueAtTime(700, t + 0.04);
    const amp = ctx.createGain();
    this.env(amp, t, 0.12, 0.001, 0.05);
    o.connect(amp);
    this.out(amp, this.sfxBus);
    o.start(t);
    o.stop(t + 0.08);
  }

  clink(): void {
    const t = this.now();
    if (t === null) return;
    for (const [dt, f] of [[0, 2637], [0.07, 3136]] as const) this.bell(t + dt, f * (0.98 + Math.random() * 0.04), 0.18, 0.35);
  }

  iceShake(): void {
    const t = this.now();
    if (t === null) return;
    const ctx = this.ctx!;
    for (let i = 0; i < 6; i++) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 3200 + Math.random() * 1500;
      bp.Q.value = 3;
      const amp = ctx.createGain();
      this.env(amp, t + i * 0.055, 0.25, 0.002, 0.04);
      this.noiseSrc(t + i * 0.055, 0.06).connect(bp).connect(amp);
      this.out(amp, this.sfxBus);
    }
  }

  register(amount = 1): void {
    const t = this.now();
    if (t === null) return;
    const ctx = this.ctx!;
    // "ka" mechanical click + drawer thunk + "ching" bells
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const amp = ctx.createGain();
    this.env(amp, t, 0.3, 0.001, 0.03);
    this.noiseSrc(t, 0.05).connect(hp).connect(amp);
    this.out(amp, this.sfxBus);
    this.kick(t + 0.03, 0.25, this.sfxBus);
    const big = amount > 3000;
    this.bell(t + 0.06, 1568, 0.22, 0.8);
    this.bell(t + 0.12, 2093, 0.22, 1.0);
    if (big) this.bell(t + 0.18, 2637, 0.18, 1.0);
  }

  sparkle(combo: number): void {
    const t = this.now();
    if (t === null) return;
    const scale = [84, 86, 88, 91, 93, 96, 98, 100];
    const n = Math.min(scale.length, 2 + combo);
    for (let i = 0; i < n; i++) this.bell(t + i * 0.045, mtof(scale[i]), 0.09, 0.4);
  }

  buzzer(): void {
    const t = this.now();
    if (t === null) return;
    const ctx = this.ctx!;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(0.16, t + 0.01);
    amp.gain.setValueAtTime(0.16, t + 0.28);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
    lp.connect(amp);
    this.out(amp, this.sfxBus);
    for (const f of [138, 146]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f;
      o.connect(lp);
      o.start(t);
      o.stop(t + 0.4);
    }
  }

  sigh(): void {
    const t = this.now();
    if (t === null) return;
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(520, t);
    o.frequency.exponentialRampToValueAtTime(260, t + 0.35);
    const amp = ctx.createGain();
    this.env(amp, t, 0.1, 0.02, 0.35);
    o.connect(amp);
    this.out(amp, this.sfxBus, 0.3);
    o.start(t);
    o.stop(t + 0.45);
  }

  feverStart(): void {
    const t = this.now();
    if (t === null) return;
    const ctx = this.ctx!;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.Q.value = 2;
    hp.frequency.setValueAtTime(400, t);
    hp.frequency.exponentialRampToValueAtTime(8000, t + 0.6);
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(0.3, t + 0.55);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    this.noiseSrc(t, 0.75).connect(hp).connect(amp);
    this.out(amp, this.sfxBus, 0.4);
    [72, 76, 79, 84, 88, 91, 96].forEach((m, i) => this.bell(t + 0.5 + i * 0.05, mtof(m), 0.12, 0.6));
  }

  purchase(): void {
    const t = this.now();
    if (t === null) return;
    [72, 79, 84, 88].forEach((m, i) => this.bell(t + i * 0.09, mtof(m), 0.16, 0.9));
    this.register(5000);
  }

  restock(): void {
    const t = this.now();
    if (t === null) return;
    this.bell(t, mtof(88), 0.08, 0.2);
    this.kick(t, 0.15, this.sfxBus);
  }

  milestone(): void {
    const t = this.now();
    if (t === null) return;
    [67, 72, 76, 79, 84].forEach((m, i) => this.bell(t + i * 0.12, mtof(m), 0.14, 1.2));
  }

  /** Dramatic timpani roll then a chime chord (good) or a low thud (bankrupt). */
  rentDrum(good: boolean): void {
    const t = this.now();
    if (t === null) return;
    const ctx = this.ctx!;
    let time = t;
    for (let i = 0; i < 14; i++) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(92, time);
      o.frequency.exponentialRampToValueAtTime(70, time + 0.2);
      const amp = ctx.createGain();
      this.env(amp, time, 0.12 + i * 0.02, 0.003, 0.25);
      o.connect(amp);
      this.out(amp, this.sfxBus, 0.3);
      o.start(time);
      o.stop(time + 0.3);
      time += Math.max(0.035, 0.11 - i * 0.006);
    }
    if (good) [60, 64, 67, 72, 76].forEach((m) => this.bell(time + 0.05, mtof(m + 12), 0.12, 2));
    else {
      this.kick(time + 0.05, 1, this.sfxBus);
      [48, 51, 54].forEach((m) => this.brass(time + 0.05, m, 1.2, 0.06, false));
    }
  }

  dispose(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    void this.ctx?.close();
  }
}
