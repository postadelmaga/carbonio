// Motore ritmico a 160 BPM per musica da sorgente esterna (DJ / impianto)
// + reattivita' audio opzionale da Microfono / Line-In via Web Audio API (uscita sempre muta).

export class RhythmClock {
  constructor(bpm = 160) {
    this.bpm = bpm;
    this.playing = true;
    this.phaseOffsetSec = 0;       // spostamento fine fase (nudge / resync)
    this.elapsedSec = 0;           // tempo accumulato in play
    this._taps = [];
    this._lastBeatInt = -1;
    this._lastBarInt = -1;
  }

  get beatDuration() {
    return 60 / this.bpm;          // 0.375 s a 160 BPM
  }

  get barDuration() {
    return this.beatDuration * 4;  // 1.500 s a 160 BPM (4/4)
  }

  setBpm(nextBpm) {
    const clamped = Math.max(80, Math.min(200, Math.round(nextBpm * 10) / 10));
    // Preserva la posizione attuale in battiti quando cambia il tempo
    const currentBeats = this.beatFloat;
    this.bpm = clamped;
    this.elapsedSec = currentBeats * this.beatDuration - this.phaseOffsetSec;
    return this.bpm;
  }

  get beatFloat() {
    return Math.max(0, (this.elapsedSec + this.phaseOffsetSec) / this.beatDuration);
  }

  get barFloat() {
    return this.beatFloat / 4;
  }

  seekBar(targetBar) {
    this.elapsedSec = Math.max(0, targetBar * 4 * this.beatDuration - this.phaseOffsetSec);
    this._lastBeatInt = Math.floor(this.beatFloat);
    this._lastBarInt = Math.floor(this.barFloat);
  }

  // Allinea il downbeat ("1" della battuta) esattamente al momento presente
  // preservando la battuta corrente (utile per agganciarsi al colpo di cassa live).
  resyncDownbeat() {
    const currentBar = Math.round(this.barFloat);
    const targetBeat = currentBar * 4;
    const desiredTotalSec = targetBeat * this.beatDuration;
    this.phaseOffsetSec = desiredTotalSec - this.elapsedSec;
    this._lastBeatInt = targetBeat;
    this._lastBarInt = currentBar;
  }

  // Spostamento micro-fase in millisecondi (es. ±25 ms con [ e ])
  nudge(ms) {
    this.phaseOffsetSec += ms / 1000;
  }

  // Tap-tempo: media mobile degli ultimi 6 intervalli fra tap (reset se > 2 s)
  tap(nowMs = performance.now()) {
    if (this._taps.length && nowMs - this._taps[this._taps.length - 1] > 2000) {
      this._taps.length = 0;
    }
    this._taps.push(nowMs);
    if (this._taps.length > 7) this._taps.shift();
    if (this._taps.length >= 2) {
      let sum = 0;
      for (let i = 1; i < this._taps.length; i++) sum += this._taps[i] - this._taps[i - 1];
      const avgMs = sum / (this._taps.length - 1);
      if (avgMs > 280 && avgMs < 800) {
        this.setBpm(60000 / avgMs);
      }
    }
    return this.bpm;
  }

  // Avanza il clock di dt secondi e restituisce lo stato ritmico del fotogramma
  step(dt) {
    if (this.playing) this.elapsedSec += dt;
    const beatFloat = this.beatFloat;
    const barFloat = beatFloat / 4;
    const beatIndex = Math.floor(beatFloat);
    const barIndex = Math.floor(barFloat);
    const beatPhase = beatFloat - beatIndex;            // 0..1 entro il quarto (375 ms)
    const halfPhase = (beatFloat * 0.5) % 1;            // 0..1 entro l'half-time (80 BPM, 750 ms)
    const barPhase = barFloat - barIndex;               // 0..1 entro la battuta (1.5 s)
    const barBeat = ((beatIndex % 4) + 4) % 4;          // 0, 1, 2, 3

    const beatHit = beatIndex !== this._lastBeatInt;
    const barHit = barIndex !== this._lastBarInt;
    this._lastBeatInt = beatIndex;
    this._lastBarInt = barIndex;

    // Inviluppi morbidi (niente lampi strobo: decadimento esponenziale naturale)
    const beatPulse = Math.exp(-beatPhase * 5.2);
    const halfPulse = Math.exp(-halfPhase * 3.4);
    const barPulse = Math.exp(-barPhase * 6.0);

    return {
      bpm: this.bpm,
      playing: this.playing,
      beatFloat,
      barFloat,
      beatIndex,
      barIndex,
      barBeat,
      beatPhase,
      halfPhase,
      barPhase,
      beatHit,
      barHit,
      beatPulse,
      halfPulse,
      barPulse,
    };
  }
}

// Analizzatore opzionale Microfono / Line-In (zero suono in uscita, solo FFT reattivo)
export class AudioReactivity {
  constructor() {
    this.active = false;
    this.error = '';
    this.ctx = null;
    this.stream = null;
    this.analyser = null;
    this.bins = null;
    this.bass = 0;
    this.mid = 0;
    this.high = 0;
    this.energy = 0;
    this.kick = 0;
    this._bassAvg = 0.15;
  }

  async start() {
    if (this.active) return true;
    this.error = '';
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microfono non disponibile in questo browser');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.72;
      // Collegato solo all'analyser, MAI a ctx.destination (zero feedback sull'impianto!)
      src.connect(analyser);
      this.stream = stream;
      this.ctx = ctx;
      this.analyser = analyser;
      this.bins = new Uint8Array(analyser.frequencyBinCount);
      this.active = true;
      return true;
    } catch (e) {
      this.error = e?.message || 'Accesso microfono negato';
      this.stop();
      return false;
    }
  }

  stop() {
    this.active = false;
    if (this.stream) {
      for (const tr of this.stream.getTracks()) tr.stop();
      this.stream = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.analyser = null;
    this.bins = null;
  }

  // Fonde l'energia reale dal microfono/line-in (se attivo) con gli inviluppi puliti del clock
  sample(rhythm) {
    if (this.active && this.analyser && this.bins) {
      this.analyser.getByteFrequencyData(this.bins);
      const sr = this.ctx.sampleRate || 48000;
      const binHz = sr / this.analyser.fftSize;
      const band = (lo, hi) => {
        const a = Math.max(1, Math.floor(lo / binHz));
        const b = Math.min(this.bins.length - 1, Math.ceil(hi / binHz));
        let s = 0;
        for (let i = a; i <= b; i++) s += this.bins[i];
        return s / ((b - a + 1) * 255);
      };
      const rawBass = Math.min(1, band(28, 130) * 1.35);
      const rawMid = Math.min(1, band(250, 2000) * 1.45);
      const rawHigh = Math.min(1, band(4000, 12000) * 1.65);

      this.bass += (rawBass - this.bass) * 0.35;
      this.mid += (rawMid - this.mid) * 0.28;
      this.high += (rawHigh - this.high) * 0.3;
      this._bassAvg += (rawBass - this._bassAvg) * 0.04;
      const transient = Math.max(0, (rawBass - this._bassAvg * 1.22) * 3.0);
      this.kick = Math.max(this.kick * 0.82, Math.min(1, transient));
      this.energy = Math.min(1, this.bass * 0.55 + this.mid * 0.3 + this.high * 0.15);
      return {
        bass: Math.max(this.bass, rhythm.halfPulse * 0.35),
        mid: Math.max(this.mid, rhythm.beatPulse * 0.25),
        high: this.high,
        kick: Math.max(this.kick, rhythm.beatPulse * 0.45),
        energy: this.energy,
        live: true,
      };
    }

    // Modalita' puro clock 160 BPM: curve musicali sintetiche morbide
    return {
      bass: rhythm.halfPulse * 0.85 + rhythm.barPulse * 0.15,
      mid: rhythm.beatPulse * 0.65,
      high: 0.25 + 0.35 * Math.sin(rhythm.beatFloat * Math.PI * 2) ** 2,
      kick: rhythm.beatPulse,
      energy: 0.35 + 0.55 * rhythm.halfPulse,
      live: false,
    };
  }
}
