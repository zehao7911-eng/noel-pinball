// Tactile Mechanical Pinball Solenoid + Holiday Sleigh-Bell & Toybox Audio Engine
// Pure real-time arcade foley (zero rhythm-game beat track!)

function midiToFreq(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

export class PinballAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.ambBus = null;
    this.noiseBuf = null;
    this.muted = false;
    this.lastSpinnerTs = 0;
    this.ambActive = false;
    this.ambTimer = 0;
    this.ambStep = 0;
  }

  ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.88;

      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 3.5;

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.95;

      this.ambBus = this.ctx.createGain();
      this.ambBus.gain.value = 0.24;

      this.sfxBus.connect(comp);
      this.ambBus.connect(comp);
      comp.connect(this.master);
      this.master.connect(this.ctx.destination);

      const len = Math.floor(this.ctx.sampleRate * 0.8);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.88, this.ctx.currentTime, 0.02);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setAmbience(active) {
    this.ambActive = !!active;
    if (active) this.ensureContext();
  }

  // Soft nostalgic holiday music-box trickle in background (strictly cozy ambience)
  updateAmbience(dt) {
    if (!this.ambActive || !this.ctx || this.muted) return;
    this.ambTimer -= dt;
    if (this.ambTimer <= 0) {
      this.ambTimer = 0.52 + Math.random() * 0.24;
      const notes = [72, 76, 79, 81, 79, 76, 74, 72, 69, 74, 77, 81, 79, 76, 72, 74];
      const m = notes[this.ambStep++ % notes.length];
      this._playChime(this.ctx.currentTime, midiToFreq(m), 0.72, 0.12, this.ambBus);
    }
  }

  _playChime(time, freq, dur, vol, bus = null) {
    if (!Number.isFinite(freq) || freq <= 0 || !this.ctx) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const over = ctx.createOscillator();
    const g = ctx.createGain();
    const og = ctx.createGain();

    osc.type = 'sine';
    over.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    over.frequency.setValueAtTime(freq * 2.0, time);
    og.gain.value = 0.22;

    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vol, time + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, time + dur);

    osc.connect(g);
    over.connect(og);
    og.connect(g);
    g.connect(bus || this.sfxBus);

    osc.start(time);
    over.start(time);
    osc.stop(time + dur + 0.03);
    over.stop(time + dur + 0.03);
  }

  _playSleighShimmer(time, vol = 0.16) {
    if (!this.ctx || !this.noiseBuf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 8200;
    bp.Q.value = 3.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vol, time + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0008, time + 0.11);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxBus);
    src.start(time);
    src.stop(time + 0.12);
  }

  // Crisp Mechanical Pinball Solenoid Flipper Thwack!
  playFlipper() {
    this.ensureContext();
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(72, t + 0.055);
    g.gain.setValueAtTime(0.32, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.068);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.075);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2100;
    bp.Q.value = 1.5;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.18, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.sfxBus);
    src.start(t);
    src.stop(t + 0.04);
  }

  // Brass Coil Spring Plunger Launch!
  playPlungerLaunch(power = 0.85) {
    this.ensureContext();
    const t = this.ctx.currentTime;
    const p = Math.max(0.3, Math.min(1.0, Number.isFinite(power) ? power : 0.85));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(340 + p * 220, t + 0.12);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1200;
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.18);
    this._playSleighShimmer(t + 0.03, 0.18);
  }

  // Antique Brass Jingle-Bell Pop Bumper Ring!
  playBellBumper(combo = 1) {
    this.ensureContext();
    const t = this.ctx.currentTime;
    const lift = Math.min(12, Math.max(0, combo));
    const baseMidi = 72 + (lift % 12);
    this._playChime(t, midiToFreq(baseMidi), 0.34, 0.24);
    this._playChime(t + 0.02, midiToFreq(baseMidi + 7), 0.28, 0.16);
    this._playSleighShimmer(t, 0.24);
  }

  // Centerpiece Illuminated Crystal Snowglobe Bumper Hit!
  playSnowglobeHit() {
    this.ensureContext();
    const t = this.ctx.currentTime;
    [76, 80, 83, 88].forEach((m, i) => {
      this._playChime(t + i * 0.028, midiToFreq(m), 0.44, 0.18);
    });
    this._playSleighShimmer(t + 0.02, 0.22);
  }

  // Gingerbread Drop Target Snap (+ Multiball Fanfare when all 3 fall!)
  playCookieDrop(droppedCount = 1, allDown = false) {
    this.ensureContext();
    const t = this.ctx.currentTime;
    const knock = this.ctx.createOscillator();
    const kg = this.ctx.createGain();
    knock.type = 'triangle';
    knock.frequency.setValueAtTime(360 + droppedCount * 85, t);
    knock.frequency.exponentialRampToValueAtTime(140, t + 0.06);
    kg.gain.setValueAtTime(0.28, t);
    kg.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    knock.connect(kg);
    kg.connect(this.sfxBus);
    knock.start(t);
    knock.stop(t + 0.08);

    if (allDown) {
      [65, 69, 72, 77, 81, 84].forEach((m, i) => {
        this._playChime(t + 0.03 + i * 0.042, midiToFreq(m), 0.52, 0.20);
      });
      this._playSleighShimmer(t + 0.06, 0.28);
    } else {
      this._playChime(t + 0.01, midiToFreq(69 + droppedCount * 3), 0.24, 0.18);
    }
  }

  // Peppermint Candy-Cane Spinner Mechanical Click
  playSpinnerTick() {
    this.ensureContext();
    const now = performance.now();
    if (now - this.lastSpinnerTs < 55) return;
    this.lastSpinnerTs = now;
    const t = this.ctx.currentTime;
    this._playChime(t, midiToFreq(84 + Math.floor(Math.random() * 5)), 0.09, 0.13);
  }

  // Glowing Stone Chimney Kickout Whoosh + Fanfare!
  playChimneyKickout() {
    this.ensureContext();
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = ctxFilter(this.ctx, 'bandpass', 620, 1.1);
    bp.frequency.exponentialRampToValueAtTime(1900, t + 0.24);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxBus);
    src.start(t);
    src.stop(t + 0.30);

    [67, 71, 74, 79, 83].forEach((m, i) => {
      this._playChime(t + 0.06 + i * 0.045, midiToFreq(m), 0.55, 0.21);
    });
    this._playSleighShimmer(t + 0.08, 0.26);
  }

  // Smashing a 3D Mystery Gift Crate on the Playfield!
  playGiftSmash() {
    this.ensureContext();
    const t = this.ctx.currentTime;
    [72, 76, 79, 84, 88].forEach((m, i) => {
      this._playChime(t + i * 0.032, midiToFreq(m), 0.46, 0.21);
    });
    this._playSleighShimmer(t + 0.04, 0.28);
  }

  // Slingshot / Rubber Rail Bounce
  playRubberBounce(speed = 6) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = Math.max(0.15, Math.min(1, (Number.isFinite(speed) ? speed : 6) / 14));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180 + s * 110, t);
    osc.frequency.exponentialRampToValueAtTime(86, t + 0.05);
    g.gain.setValueAtTime(0.18 * s, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.065);
  }

  playDrainSave() {
    this.ensureContext();
    const t = this.ctx.currentTime;
    [64, 60, 57].forEach((m, i) => {
      this._playChime(t + i * 0.065, midiToFreq(m), 0.24, 0.16);
    });
  }

  playFinale(highRank = true) {
    this.ensureContext();
    const t = this.ctx.currentTime;
    if (highRank) {
      [65, 69, 72, 77, 81, 84, 89].forEach((m, i) => {
        this._playChime(t + i * 0.06, midiToFreq(m), 0.9, 0.21);
      });
      this._playSleighShimmer(t + 0.12, 0.30);
      this._playSleighShimmer(t + 0.36, 0.26);
    } else {
      [67, 65, 64, 60].forEach((m, i) => {
        this._playChime(t + i * 0.14, midiToFreq(m), 0.45, 0.18);
      });
    }
  }
}

function ctxFilter(ctx, type, freq, q) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}
