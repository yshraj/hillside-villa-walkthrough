// Sound: footsteps, doors, sliders, garage, gate and two quiet ambience beds, on the Web Audio API.
//
// Silent until the visitor presses the Sound button (browsers also require that gesture to start audio). The choice is
// not remembered between visits. All sounds are generated with earshot (no third-party recordings), see
// docs/glb-villa/ASSET_ATTRIBUTIONS.md. Files are fetched on first use of the sound, not at page load.
//
// Footsteps are driven by distance actually travelled, not by key state: nothing plays while the walker is stopped or pressed
// against a wall, the pace follows walking and running speed, and the take, pitch and level vary at each step.
const BASE = 'assets/audio/';
const FILES = {
  stone: ['step_stone_1', 'step_stone_2', 'step_stone_3', 'step_stone_4'],
  tile: ['step_tile_1', 'step_tile_2', 'step_tile_3', 'step_tile_4'],
  wood: ['step_wood_1', 'step_wood_2', 'step_wood_3', 'step_wood_4', 'step_floorboard_1', 'step_floorboard_2', 'step_floorboard_3'],
  grass: ['step_lawn_1', 'step_lawn_2', 'step_lawn_3', 'step_gravel_1', 'step_gravel_2'],
  door_open: ['door_open'], door_close: ['door_close'], slide: ['slide_panel'],
  garage: ['garage_open'], gate_open: ['gate_creak'], gate_close: ['gate_metal'],
  amb_exterior_waves: ['amb_exterior_waves'], amb_exterior_wind: ['amb_exterior_wind'],
};
// Surface classes written by tools/walk/make_module.py: g grass/soil, s stone/concrete/paving, t tile, w wood/rug.
const SURFACE = { g: 'grass', s: 'stone', t: 'tile', w: 'wood' };
// Metres of travel per footfall. The real value varies a few percent from step to step (nobody paces a metronome), a stair
// step is one tread's worth of path (about 0.34 m along the flight), and a run is a longer, quicker stride.
const STRIDE = { walk: 0.74, run: 1.18, stairs: 0.34 };
// Shoe-on-surface levels: quiet, well under the ambience peaks. A person hears their own steps at about the level of the room.
const STEP_GAIN = { stone: 0.24, tile: 0.22, wood: 0.22, grass: 0.2 };
const LEVELS = { master: 0.65, music: 0.035, roomTone: 0.05, waves: 0.2, wind: 0.07 };
// A calm four-chord loop for the generated pad, kept above 170 Hz so it never reads as a hum: Fmaj9, Cadd9, Dm7add9, Bbmaj9 (hertz), each held about 14 s with a slow cross-fade.
const CHORDS = [[174.61, 220, 261.63, 329.63, 392], [196, 261.63, 293.66, 329.63, 523.25], [174.61, 220, 261.63, 329.63, 440], [233.08, 293.66, 349.23, 440, 523.25]];
const CHORD_SECONDS = 14;

export class AudioManager {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.master = null;
    this.buffers = new Map();
    this.loading = new Map();
    this.volume = LEVELS.master;
    this.foot = 0;       // alternates left and right
    this.stepGap = 0;    // the distance for the next footfall, re-drawn each step
    this.music = null;
    this.sinceStep = 0;
    this.lastTake = {};
    this.beds = {};
    this.bedTarget = null;
    this.onChange = null;
  }

  // Must run inside a user gesture (the Sound button) the first time.
  async enable() {
    if (this.enabled) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx ||= new AC();
    this.master ||= Object.assign(this.ctx.createGain(), {});
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    await this.ctx.resume();
    this.enabled = true;
    this.bedApplied = undefined;
    this.onChange?.(true);
    this.preload();
    this.setBed(this.bedTarget);
  }

  disable() {
    if (!this.enabled) return;
    this.enabled = false;
    this.bedApplied = undefined;
    for (const b of Object.values(this.beds)) this.fade(b, 0, 0.05);
    if (this.music) this.fade(this.music, 0, 0.05);
    this.master?.disconnect();
    this.ctx?.suspend();
    this.onChange?.(false);
  }

  toggle() {
    return this.enabled ? this.disable() : this.enable();
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master) this.master.gain.value = this.volume;
  }

  async load(name) {
    if (this.buffers.has(name)) return this.buffers.get(name);
    if (!this.loading.has(name)) {
      this.loading.set(name, fetch(`${BASE}${name}.webm`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${name}: ${r.status}`))))
        .then((b) => this.ctx.decodeAudioData(b))
        .then((buf) => { this.buffers.set(name, buf); return buf; })
        .catch((e) => { console.warn('audio:', e.message); return null; }));
    }
    return this.loading.get(name);
  }

  // One-shot: a different take from the last one for this group, with a small random pitch and level change.
  // pos {x,y,z} (plan frame) makes it spatial; listener is updated every frame by setListener.
  play(group, { gain = 1, rate = 1, pos = null, soft = 0, pan = 0 } = {}) {
    if (!this.enabled) return null;
    const takes = FILES[group];
    if (!takes) return null;
    let i = Math.floor(Math.random() * takes.length);
    if (takes.length > 1 && i === this.lastTake[group]) i = (i + 1) % takes.length;
    this.lastTake[group] = i;
    const name = takes[i];
    const buf = this.buffers.get(name);
    if (!buf) { this.load(name); return null; }    // the first use fetches; the sound is skipped rather than played late
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = this.ctx.createGain();
    g.gain.value = gain * (0.85 + Math.random() * 0.3);
    let node = g;
    if (soft) {     // a gentle low-pass takes the clicky edge off a recorded-style step, with a little random change each time
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = soft * (0.85 + Math.random() * 0.3);
      lp.Q.value = 0.5;
      g.connect(lp);
      node = lp;
    }
    if (pan && !pos) {
      const sp = this.ctx.createStereoPanner?.();
      if (sp) { sp.pan.value = pan; node.connect(sp); node = sp; }
    }
    if (pos) {
      const p = this.ctx.createPanner();
      p.panningModel = 'equalpower';
      p.distanceModel = 'inverse';
      p.refDistance = 1.5;
      p.rolloffFactor = 1.2;
      p.positionX.value = pos.x;
      p.positionY.value = pos.z;
      p.positionZ.value = -pos.y;
      node.connect(p);
      node = p;
    }
    src.connect(g);
    node.connect(this.master);
    src.start();
    return src;
  }

  // Listener position and heading each frame: plan x, y, eye height z, and the forward direction in the plan frame
  // (the three frame is (x, z, -y)).
  setListener(x, y, z, fx, fy) {
    if (!this.enabled) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = x; l.positionY.value = z; l.positionZ.value = -y;
      l.forwardX.value = fx; l.forwardY.value = 0; l.forwardZ.value = -fy;
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    }
  }

  // moved: metres the walker really travelled this frame (0 when stopped or blocked). surface: 'g'|'s'|'t'|'w'.
  footsteps(moved, run, surfaceCode, dt, stairs = false) {
    if (!this.enabled) { this.sinceStep = 0; return; }
    if (moved < 1e-4 || dt <= 0 || moved / dt < 0.25) { this.sinceStep = Math.min(this.sinceStep, 0.4); return; }   // stopped, or creeping out of a wall
    const base = stairs ? STRIDE.stairs : run ? STRIDE.run : STRIDE.walk;
    if (!this.stepGap) this.stepGap = base * (0.9 + Math.random() * 0.2);
    this.sinceStep += moved;
    if (this.sinceStep >= this.stepGap) {
      this.sinceStep -= this.stepGap;
      this.stepGap = base * (0.9 + Math.random() * 0.2);
      this.foot ^= 1;
      const surface = stairs ? 'stone' : SURFACE[surfaceCode] || 'stone';
      const speed = moved / dt;
      // A run lands harder and brighter; a stair tread is a little lower and duller; the feet differ slightly left and right.
      const gain = (STEP_GAIN[surface] ?? 0.22) * (run ? 1.35 : 1) * (stairs ? 0.85 : 1) * (0.9 + Math.min(0.2, speed / 20));
      const rate = (run ? 1.07 : stairs ? 0.94 : 1) * (this.foot ? 1.02 : 0.98), pan = this.foot ? 0.07 : -0.07;
      this.play(surface, { gain, rate, soft: run ? 5200 : stairs ? 2600 : 3600, pan });
      // the forefoot follows the heel a moment later, softer and duller: one footfall is two small contacts, not one click
      const toe = run ? 55 : stairs ? 45 : 80;
      setTimeout(() => { if (this.enabled) this.play(surface, { gain: gain * 0.4, rate: rate * 0.88, soft: 1800, pan }); }, toe + Math.random() * 20);
    }
  }

  // Ambience for where the visitor is: 'exterior', 'interior' or null. Cross-faded over about two seconds. Outside: the sea, a
  // little filtered wind. Inside: a very quiet generated room tone (no recorded "office" noise), the sea only just audible
  // through the glass. A calm generated pad runs under both, a little more present indoors.
  setBed(kind) {
    this.bedTarget = kind;
    if (!this.enabled || kind === this.bedApplied) return;   // called every frame; only act on a change
    this.bedApplied = kind;
    const out = kind === 'exterior', inn = kind === 'interior';
    this.startBed('amb_exterior_waves', out ? LEVELS.waves : inn ? LEVELS.waves * 0.18 : 0, 2200);
    this.startBed('amb_exterior_wind', out ? LEVELS.wind : 0, 2200);
    // The generated pad and the indoor room tone stay off.
  }

  async startBed(name, level, lowpass) {
    let bed = this.beds[name];
    if (!bed) {
      if (!level) return;
      const buf = await this.load(name);
      if (!buf || !this.enabled) return;
      bed = this.beds[name];
      if (!bed) {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const gain = this.ctx.createGain();
        gain.gain.value = 0;
        const lp = this.ctx.createBiquadFilter();    // the recorded-style beds are bright and hissy: keep the low and mid body
        lp.type = 'lowpass';
        lp.frequency.value = name === 'amb_exterior_wind' ? 1400 : 3200;
        src.connect(lp).connect(gain).connect(this.master);
        src.start();
        bed = this.beds[name] = { src, gain };
      }
    }
    if (this.bedTarget || level === 0) this.fade(bed, level, 2.2);
  }

  // A generated room tone: brown-ish noise, low-passed, nothing to catch the ear.
  startRoomTone(level) {
    let bed = this.beds.room;
    if (!bed) {
      if (!level) return;
      const ctx = this.ctx, len = ctx.sampleRate * 6;
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let c = 0; c < 2; c++) {
        const d = buf.getChannelData(c);
        let last = 0;
        for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.2; }
        // make the loop seamless: fade the last 0.4 s into the first
        const x = Math.floor(ctx.sampleRate * 0.4);
        for (let i = 0; i < x; i++) { const t = i / x; d[len - x + i] = d[len - x + i] * (1 - t) + d[i] * t; }
      }
      const src = ctx.createBufferSource();
      src.buffer = buf; src.loop = true; src.loopEnd = (len - ctx.sampleRate * 0.4) / ctx.sampleRate;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
      const gain = ctx.createGain(); gain.gain.value = 0;
      src.connect(lp).connect(gain).connect(this.master);
      src.start();
      bed = this.beds.room = { src, gain };
    }
    this.fade(bed, level, 2.2);
  }

  // The generated pad: five sine/triangle voices on a slowly changing chord, each chord cross-fading into the next, through a
  // low-pass and a slow filter sweep. It is a bed, not a tune; at its level it is felt more than heard.
  startMusic() {
    if (this.music) return;
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500; lp.Q.value = 0.3;
    const lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
    lfo.frequency.value = 0.05; lfoGain.gain.value = 500;
    lfo.connect(lfoGain).connect(lp.frequency); lfo.start();
    lp.connect(out); out.connect(this.master);
    const voices = CHORDS[0].map((f, i) => {
      const o = ctx.createOscillator(); o.type = i < 2 ? 'sine' : 'triangle';
      o.frequency.value = f; o.detune.value = (i - 2) * 3;
      const g = ctx.createGain(); g.gain.value = i < 2 ? 0.5 : 0.22;
      o.connect(g).connect(lp); o.start();
      return o;
    });
    let n = 0;
    this.musicTimer = setInterval(() => {
      if (!this.enabled) return;
      n = (n + 1) % CHORDS.length;
      const t = ctx.currentTime;
      voices.forEach((o, i) => { o.frequency.cancelScheduledValues(t); o.frequency.setValueAtTime(o.frequency.value, t); o.frequency.linearRampToValueAtTime(CHORDS[n][i], t + 6); });
    }, CHORD_SECONDS * 1000);
    this.music = { gain: out, voices, lfo };
  }

  fade(bed, to, seconds) {
    const t = this.ctx.currentTime;
    bed.gain.gain.cancelScheduledValues(t);
    bed.gain.gain.setValueAtTime(bed.gain.gain.value, t);
    bed.gain.gain.linearRampToValueAtTime(to, t + seconds);
  }

  // Preloads the sounds a visitor is about to hear, after the Sound button is pressed.
  preload() {
    const groups = ['stone', 'tile', 'wood', 'grass', 'door_open', 'door_close', 'slide', 'garage', 'gate_open', 'gate_close', 'amb_exterior_waves', 'amb_exterior_wind'];
    return Promise.all(groups.flatMap((g) => FILES[g]).map((n) => this.load(n)));
  }
}
