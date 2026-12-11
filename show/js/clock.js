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
    this.onset = false;          // in questo fotogramma e' partito un colpo di cassa
    this._detector = new OnsetDetector();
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
      analyser.smoothingTimeConstant = 0.6;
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
      // La cassa e' il salto dei bassi fra un fotogramma e l'altro (vedi OnsetDetector), non il
      // loro livello: a volume alto il livello resta sempre in cima e non dice piu' niente.
      // I numeri dell'analizzatore sono decibel (0..255 = −100..−30 dB): per pesare un colpo
      // vanno riportati in ampiezza, altrimenti un charleston vale quanto una cassa.
      let amp = 0, nb = 0;
      for (let i = Math.max(1, Math.floor(28 / binHz)); i <= Math.ceil(130 / binHz); i++, nb++) amp += Math.pow(10, (this.bins[i] / 255 - 1) * 3.5);
      const hit = this._detector.push(amp / nb, performance.now());
      this.onset = hit > 0;
      this.kick = Math.max(this.kick * 0.82, hit);
      this.energy = Math.min(1, this.bass * 0.55 + this.mid * 0.3 + this.high * 0.15);
      return {
        bass: Math.max(this.bass, rhythm.halfPulse * 0.35),
        mid: Math.max(this.mid, rhythm.beatPulse * 0.25),
        high: this.high,
        kick: Math.max(this.kick, rhythm.beatPulse * 0.45),
        energy: this.energy,
        onset: this.onset,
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
      onset: false,
      live: false,
    };
  }
}

// Riconosce l'attacco della cassa da una serie di livelli dei bassi (0..1, uno per fotogramma).
// Un colpo e' un salto in su fra due letture, grande rispetto a quanto il livello si muove di
// solito: cosi' funziona a volume basso come a volume alto, e un tappeto di bassi fermo non fa
// scattare niente. Fra due colpi devono passare almeno 170 ms (a 200 BPM ne passano 300).
export class OnsetDetector {
  constructor() {
    this._prev = 0;
    this._lo = 0;              // dove scende il livello fra un colpo e l'altro
    this._hi = 0;              // dove arriva sui colpi
    this._last = -1e9;
    this._pending = 0;
  }

  // Restituisce la forza del colpo partito in questa lettura (0..1), oppure 0.
  push(level, nowMs) {
    // il minimo insegue in fretta le discese e risale piano; il massimo il contrario
    // (il massimo cala in una quindicina di secondi: in una pausa senza cassa la soglia resta
    // quella di prima, e i suoni piccoli non la passano)
    this._lo += (level - this._lo) * (level < this._lo ? 0.5 : 0.004);
    this._hi += (level - this._hi) * (level > this._hi ? 0.5 : 0.001);
    const span = Math.max(0.0005, this._hi - this._lo);
    // un attacco puo' distribuirsi su due letture: si sommano le salite consecutive
    const rise = level - this._prev;
    this._prev = level;
    this._pending = rise > 0 ? this._pending + rise : 0;
    if (this._pending > span * 0.25 && nowMs - this._last > 170) {
      const strength = Math.min(1, this._pending / (span * 0.7));
      this._last = nowMs;
      this._pending = 0;
      return strength;
    }
    return 0;
  }
}

// Tiene il clock agganciato alla cassa che il microfono sente. Un tap tempo sbagliato di tre
// decimi di BPM porta fuori di un sedicesimo in un minuto: qui a ogni cassa sentita il clock si
// sposta di poco verso di lei, e se resta sempre in anticipo o in ritardo corregge anche i BPM,
// un decimo alla volta. Aggancia i quarti, non l'uno della battuta: quello resta al tasto R.
//
// Sa anche quando la cassa non c'e' piu' (il DJ l'ha tolta): `suspended` diventa vero dopo due
// battute di musica senza cassa, e torna falso quando rientra.
export class BeatFollower {
  constructor() {
    this.lagMs = 40;             // ritardo fra il colpo vero e il momento in cui lo si riconosce
    this.lock = 0;               // 0..1 quanto le casse cadono sul quarto
    this.err = 0;                // errore medio, in quarti (positivo: il clock e' in anticipo)
    this.suspended = false;
    this._base = 0;              // i BPM scelti a mano: da li' ci si scosta al massimo di 3
    this._mine = 0;
    this._wait = 0;
    this._since = 99;            // quarti dall'ultima cassa sentita
    this._heard = [];            // i quarti in cui si sono sentite le ultime casse
    this._armed = false;
    this._quiet = 0;
  }

  reset() {
    this.lock = 0; this.err = 0; this.suspended = false;
    this._since = 99; this._heard.length = 0; this._armed = false; this._quiet = 0; this._wait = 0;
  }

  // Una volta per fotogramma. onset: e' partita una cassa · energy: quanta musica c'e' (0..1)
  update(clock, onset, energy, dt) {
    if (clock.bpm !== this._mine) { this._base = clock.bpm; this._mine = clock.bpm; }   // li ha cambiati qualcun altro
    const beatSec = clock.beatDuration;
    this._since += dt / beatSec;
    this._quiet = energy < 0.04 ? this._quiet + dt : 0;

    if (onset) {
      const at = clock.beatFloat - this.lagMs / 1000 / beatSec;      // il quarto in cui e' caduta davvero
      const err = at - Math.round(at);
      // Agganciati si ascoltano solo le casse vicine al quarto (le sincopi non tirano); senza
      // aggancio tutte, per trovarlo.
      if (Math.abs(err) < (this.lock > 0.5 ? 0.25 : 0.5)) {
        clock.nudge(-err * beatSec * 1000 * 0.14);
        this.err += (err - this.err) * 0.12;
        this.lock += ((Math.abs(err) < 0.08 ? 1 : 0) - this.lock) * 0.15;
        if (++this._wait >= 12 && Math.abs(this.err) > 0.012 && Math.abs(clock.bpm - 0.1 * Math.sign(this.err) - this._base) <= 3) {
          this._mine = clock.setBpm(clock.bpm - 0.1 * Math.sign(this.err));
          this._wait = 0;
        }
      }
      const twoInARow = this._since < 1.5;
      this._since = 0;
      this._heard.push(clock.beatFloat);
      while (this._heard.length && clock.beatFloat - this._heard[0] > 16) this._heard.shift();
      if (this._heard.length >= 8) this._armed = true;               // si e' sentita cassa per un po': ora si puo' notare che manca
      if (this.suspended && twoInARow) this.suspended = false;
    }
    if (!this.suspended && this._armed && this._since > 8 && energy > 0.08) this.suspended = true;
    if (this.suspended && this._quiet > 4) this.suspended = false;   // non e' una pausa: non arriva piu' musica
  }
}
