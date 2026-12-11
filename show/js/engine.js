// Motore di resa dello show: un solo sistema di N punti luce che ogni scena dispone
// come vuole (curva, spirale, globo, flusso, colonne, griglia). Al cambio di scena i punti
// volano dalla forma vecchia alla nuova: lo show e' una sola materia che cambia figura.
//
// Anche le frasi sono fatte di quei punti: ogni scena comincia dalla sua frase d'apertura,
// che si sbriciola nella figura, e finisce nella figura che collassa nella frase finale.
// Sulle frasi si accende da solo il filtro ASCII: lettere grandi fatte di piccoli caratteri.
//
// Lo show e' una trasmissione disturbata: a ogni cambio di scena il segnale salta, i punti
// diventano neve, e la frase nuova si sintonizza parola per parola sui colpi di cassa.
//
// Catena: punti additivi → persistenza (scie) → alone a 1/4 e 1/8 → composizione
// (LUCE / LED / ASCII, piu' l'ASCII delle frasi che sfuma sopra la resa scelta).

import * as THREE from '../vendor/three.module.min.js';
import { POINT_VERT, POINT_FRAG, QUAD_VERT, TRAIL_FRAG, BLUR_FRAG, DOWN_FRAG, FINAL_FRAG } from './shaders.js';
import { SCENES, SCENE_BARS, LIGHT, ALERTS, stagesOf } from './data.js';
import { textPoints, fontEpoch, fontReady, TEXT_BOX } from './text-points.js';
import { direct, frame } from './regia.js';
import { STYLES, voices, rollRate } from './ritmo.js';

export const N = 40000;
export const FOV = 35;

const MODES = ['LUCE', 'LED', 'ASCII'];
const CELLS = [{ name: 'FINE', px: 7 }, { name: 'MEDIA', px: 11 }, { name: 'GROSSA', px: 17 }];
const ASCII_RAMP = ' .:-~+*=#%&@';
const MAX_PIXEL_RATIO = 1.5;

// Come i punti passano da una forma all'altra. `order` decide chi parte prima guardando dove
// sta il punto dentro la frase (nx, ny in −1..1) o due numeri casuali; `f` e' la parte del
// volo che ogni punto impiega a viaggiare (il resto e' attesa del suo turno); `amp` quanto
// devia a caso, `bias` verso dove, `spin` quanto gira attorno al centro della frase.
const FLIGHTS = {
  // figura → figura, e frase → frase: ognuno per conto suo
  random: { f: 0.55, amp: 0.55, bias: [0, 0, 0], spin: 0, order: (nx, ny, a) => a },
  // ghiaccio: le lettere colano da sinistra a destra, come la scansione della curva
  sweep: { f: 0.4, amp: 0.3, bias: [0.35, -0.3, 0], spin: 0, order: (nx, ny, a) => (nx * 0.5 + 0.5) * 0.85 + a * 0.15 },
  // globi: si gonfiano verso chi guarda e si avvolgono sulla sfera, dai bordi verso il centro
  wrap: { f: 0.45, amp: 0.3, bias: [0, 0, 1.5], spin: 0.25, order: (nx, ny, a) => (1 - Math.min(1, Math.hypot(nx, ny * 0.4))) * 0.8 + a * 0.2 },
  // flusso: le porta via la corrente, verso destra
  stream: { f: 0.4, amp: 0.2, bias: [1.1, 0, 0], spin: 0, order: (nx, ny, a) => (0.5 - nx * 0.5) * 0.8 + a * 0.2 },
  // colonne (CO₂ e gradi, emettitori): si sbriciolano dal basso e cadono al loro posto
  fall: { f: 0.45, amp: 0.2, bias: [0, -0.9, 0], spin: 0, order: (nx, ny, a) => (ny * 0.5 + 0.5) * 0.7 + a * 0.3 },
  // budget: a blocchi, di scatto, sui sedicesimi
  snap: { f: 0.22, amp: 0.08, bias: [0, 0, 0], spin: 0, order: (nx, ny, a, b) => Math.floor(b * 8) / 8 },
  // la frase che si sintonizza: i punti sono neve, poi una parola per ogni colpo di cassa
  // si aggancia al suo posto (l'ordine lo da' la parola; il volo e' in _flyTune)
  tune: { f: 1 / 6, amp: 0, bias: [0, 0, 0], spin: 0, order: null },
  // stacco netto: tutto al suo posto in un quinto di battuta
  cut: { f: 0.6, amp: 0.05, bias: [0, 0, 0], spin: 0, order: (nx, ny, a) => a },
};
// La neve occupa tutto il quadro (la camera a z = 7,2 vede ±4 × ±2,27 attorno a y = 0,1).
const SNOW = { w: 9.6, h: 5.2, cy: 0.1 };
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };

function buildGlyphAtlas() {
  const cw = 32;
  const ch = 32;
  const cv = document.createElement('canvas');
  cv.width = cw * ASCII_RAMP.length;
  cv.height = ch;
  const g = cv.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#fff';
  g.font = '700 27px "IBM Plex Mono", ui-monospace, Menlo, monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < ASCII_RAMP.length; i++) g.fillText(ASCII_RAMP[i], i * cw + cw * 0.5, ch * 0.54);
  const tex = new THREE.CanvasTexture(cv);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Engine {
  // opts.float8: forza i buffer a 8 bit (macchine deboli; i rossi fitti virano al rosa)
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.autoClear = true;
    // Punti additivi su 8 bit: mille rossi sovrapposti saturano il rosso, il verde continua
    // a salire e il rosso diventa bianco. In virgola mobile la somma resta rossa.
    this.floatTargets = !opts.float8 && !!this.renderer.getContext().getExtension('EXT_color_buffer_float');
    // Se la macchina non tiene i 60 fotogrammi la resa scende di risoluzione, mai di ritmo.
    this.scale = 1;
    this.adaptive = true;
    this._slow = 0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 100);
    this.camPos = new THREE.Vector3(0, 0.1, 7.2);
    this.camLook = new THREE.Vector3(0, 0.1, 0);

    // Tre terne di buffer: bersaglio (lo scrive la scena), istantanea (forma all'ultimo
    // cambio di scena) e mostrato (quello che va alla GPU, miscela dei due in transizione).
    const mk = () => ({ pos: new Float32Array(N * 3), col: new Float32Array(N * 3), size: new Float32Array(N) });
    this.target = mk();
    this.snap = mk();
    this.shown = mk();
    this.textBuf = mk();          // la frase: posizioni fisse, luce che vibra
    this.snowBuf = mk();          // la neve dei titoli di coda: posizioni nuove a ogni fotogramma
    this.ang = new Float32Array(N);     // angolo del punto attorno al centro (la lancetta della coda di pellicola)
    this.tear = new Float32Array(64);   // di quanto e' strappata ogni fascia orizzontale della frase
    this.delay = new Float32Array(N);   // quando parte ogni punto nel volo in corso
    this.band = new Uint8Array(N);      // fascia diagonale del punto nella frase (per l'onda di luce)
    this.wave = new Float32Array(64);
    this.landAt = new Float32Array(64); // a che battuta atterra ogni parola
    this.flash = new Float32Array(64);

    // Numeri casuali fissi per punto: ritardo e deviazione del volo, rumore delle scene.
    const rnd = mulberry32(20261211);
    this.r1 = new Float32Array(N);
    this.r2 = new Float32Array(N);
    this.r3 = new Float32Array(N);
    this.swirl = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      this.r1[i] = rnd();
      this.r2[i] = rnd();
      this.r3[i] = rnd();
      const th = rnd() * Math.PI * 2;
      const z = rnd() * 2 - 1;
      const s = Math.sqrt(1 - z * z);
      const m = 0.25 + rnd() * 0.75;
      this.swirl[i * 3] = Math.cos(th) * s * m;
      this.swirl[i * 3 + 1] = Math.sin(th) * s * m;
      this.swirl[i * 3 + 2] = z * m;
    }

    const geom = new THREE.BufferGeometry();
    this.attrPos = new THREE.BufferAttribute(this.shown.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.attrCol = new THREE.BufferAttribute(this.shown.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.attrSize = new THREE.BufferAttribute(this.shown.size, 1).setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('position', this.attrPos);
    geom.setAttribute('aColor', this.attrCol);
    geom.setAttribute('aSize', this.attrSize);
    geom.setAttribute('aSwirl', new THREE.BufferAttribute(this.swirl, 3));
    this.pointMat = new THREE.ShaderMaterial({
      vertexShader: POINT_VERT,
      fragmentShader: POINT_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPxPerUnit: { value: 1000 }, uTime: { value: 0 },
        uBreak: { value: 0 }, uJit: { value: 0 }, uRing: { value: 0 }, uRingAmp: { value: 0 }, uSnap: { value: 0 },
      },
    });
    this.points = new THREE.Points(geom, this.pointMat);
    this.points.frustumCulled = false;
    this.scene.add(this.points);

    this.time = 0;
    this.mode = 0;
    this.cellIdx = 1;
    this._glitch = 0;             // strappi e sdoppiamento (cala da solo)
    this._loss = 0;               // segnale perso: neve e quadro che rulla (cala da solo)
    this._bars = 0;               // bande nere del formato cinema
    this._alert = null;           // il messaggio lampo del tasto MAYDAY
    this._alertN = 0;
    this._landed = 0;
    this.roll = -1;               // 0..1 a che punto sono i titoli di coda (−1: non ci sono)
    // Gli effetti della regia avanzata (telecomando): li scrive main.js, qui si leggono soltanto.
    //   master 0..1 luce di tutto · trail −1..1 meno o piu' scia · noise 0..1 disturbo fisso
    //   pump 0..1 la luce pompa sulla cassa · mirror 0/1/2 · strobe: taglia al nero a ottavi
    this.fx = { master: 1, trail: 0, noise: 0, pump: 0, mirror: 0, strobe: false };
    this._master = 1;
    this.hush = false;            // il prossimo salto all'indietro e' un loop di battuta, non un cambio scena
    // La regia delle figure (regia.js): camera in viaggio, stacchi ogni 4 battute, onda sulla cassa.
    // motion 0..1 la dosa: a 0 le figure tornano ferme, viste di fronte (tasto D).
    this.motion = 1;
    this._motion = 1;
    this._dir = { shot: 0, count: 3, k: 0, brk: 0, charge: 0, rate: 1, fresh: false };
    this._aim = { x: 0, y: 0.1, z: 7.2, lx: 0, ly: 0.1, lz: 0, roll: 0 };
    this._shotKey = '';
    this._roll = 0;
    // La batteria (ritmo.js): lo stile scelto dalla regia, quello imposto dal microfono quando la
    // cassa sparisce (−1 = nessuno), e la carica tenuta a mano: rullata finche' dura, colpo al rilascio.
    this.style = 0;
    this.autoStyle = -1;
    this.carica = false;
    this._caricaAt = -1;
    this._drop = 0;
    this._dropBeat = -99;
    this._drum = {};
    this._sceneIdx = -1;
    this._lastBar = 0;
    this._stageKey = '';
    this._stageKind = null;
    this._filledScene = -1;
    this._plan = null;
    this._text = null;            // la frase disposta sui punti (text-points.js)
    this._flight = { t0: 0, fly: 1, from: null, style: FLIGHTS.random, easeOut: false, tune: false };
    this.textOn = true;           // tasto S: senza scritte restano solo le figure
    this.textAlpha = 0;           // 0..1 quanto la frase e' in scena (lo legge la regia)

    this.scenes = [];
    this.labels = [];     // [{ x, y, text, align, alpha, red }] in pixel CSS
    this.readout = '';

    // Stato che la scena compila a ogni fotogramma.
    this.ctx = {
      n: N, P: this.target, r1: this.r1, r2: this.r2, r3: this.r3,
      bar: 0, spin: 0, t: 0, dt: 0.016, kick: 0, half: 0, bass: 0, high: 0,
      // la batteria: rullante e charleston (0..1), il verso dello scatto (±1), quanto ci si muove
      // (0..1) e il tempo della figura che avanza a passi sui colpi invece che liscio
      snare: 0, snareAge: 99, hat: 0, sign: 1, move: 1, step: 0,
      cam: { x: 0, y: 0.1, z: 7.2, lx: 0, ly: 0.1, lz: 0 },
      eye: { x: 0, y: 0.1, z: 7.2 },   // dov'e' davvero la camera (i globi mostrano la faccia che guarda lei)
      trail: 0.8, labels: [], readout: '',
      fresh: true,   // primo fotogramma della scena: e' il momento di scrivere cio' che non cambia
    };

    this._buildPost();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  _rt(w, h) {
    return new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat, type: this.floatTargets ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: false, stencilBuffer: false,
    });
  }

  _buildPost() {
    this.rtScene = this._rt(4, 4);
    this.rtTrail = [this._rt(4, 4), this._rt(4, 4)];
    this.rtGlowA = [this._rt(4, 4), this._rt(4, 4)];
    this.rtGlowB = [this._rt(4, 4), this._rt(4, 4)];
    this._trailIdx = 0;

    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);

    const mat = (frag, uniforms) => new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT, fragmentShader: frag, depthTest: false, depthWrite: false, uniforms,
    });
    this.trailMat = mat(TRAIL_FRAG, { uCurrent: { value: null }, uPrev: { value: null }, uDecay: { value: 0.8 } });
    this.downMat = mat(DOWN_FRAG, { uTex: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.blurMat = mat(BLUR_FRAG, { uTex: { value: null }, uStep: { value: new THREE.Vector2() } });
    this.finalMat = mat(FINAL_FRAG, {
      uBase: { value: null }, uGlowA: { value: null }, uGlowB: { value: null },
      uGlyphs: { value: buildGlyphAtlas() },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uCell: { value: 11 }, uGlyphCount: { value: ASCII_RAMP.length },
      uMode: { value: 0 }, uTime: { value: 0 }, uPulse: { value: 0 }, uGlitch: { value: 0 }, uFade: { value: 0 },
      uLoss: { value: 0 }, uRoll: { value: 0 }, uBars: { value: 0 },
      uMirror: { value: 0 }, uPump: { value: 0 }, uGate: { value: 1 },
      uText: { value: 0 }, uTextCell: { value: 11 },
    });
  }

  _pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  resize() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    const pr = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO) * this.scale;
    this.pixelRatio = pr;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    const rw = Math.max(4, Math.floor(w * pr));
    const rh = Math.max(4, Math.floor(h * pr));
    this.rw = rw;
    this.rh = rh;
    this.rtScene.setSize(rw, rh);
    this.rtTrail[0].setSize(rw, rh);
    this.rtTrail[1].setSize(rw, rh);
    const qw = Math.max(2, rw >> 2), qh = Math.max(2, rh >> 2);
    const ew = Math.max(2, rw >> 4), eh = Math.max(2, rh >> 4);
    this.rtGlowA[0].setSize(qw, qh);
    this.rtGlowA[1].setSize(qw, qh);
    this.rtGlowB[0].setSize(ew, eh);
    this.rtGlowB[1].setSize(ew, eh);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.pointMat.uniforms.uPxPerUnit.value = rh / (2 * Math.tan((FOV * Math.PI) / 360));
    this.finalMat.uniforms.uResolution.value.set(rw, rh);
    this.finalMat.uniforms.uCell.value = CELLS[this.cellIdx].px * pr;
    // I caratteri delle frasi hanno una misura loro, legata all'altezza dello schermo: la frase
    // si legge uguale a 720 e a 1080 righe, qualunque grana abbia scelto la regia.
    this.finalMat.uniforms.uTextCell.value = Math.max(5, Math.round(rh / 108));
  }

  get modeName() { return MODES[this.mode]; }
  get cellName() { return CELLS[this.cellIdx].name; }

  cycleMode(explicit = null) {
    this.mode = explicit != null ? ((explicit % MODES.length) + MODES.length) % MODES.length : (this.mode + 1) % MODES.length;
    this.finalMat.uniforms.uMode.value = this.mode;
    this.triggerGlitch(0.7);
    return this.modeName;
  }

  cycleCell() {
    this.cellIdx = (this.cellIdx + 1) % CELLS.length;
    this.finalMat.uniforms.uCell.value = CELLS[this.cellIdx].px * this.pixelRatio;
    return this.cellName;
  }

  triggerGlitch(amount = 0.75) {
    this._glitch = Math.max(this._glitch, amount);
  }

  // Il rilascio della carica: il colpo grosso. La figura esplode e si ricompone, parte l'onda.
  drop(beat) {
    this._drop = 1;
    this._dropBeat = beat;
    this.triggerGlitch(0.6 * this._motion);
  }

  // Il segnale salta: neve, buchi e il quadro che rulla, per una frazione di secondo.
  triggerLoss(amount = 0.8) {
    this._loss = Math.max(this._loss, amount);
  }

  // Il tasto MAYDAY: una raffica d'interferenza e, se le scritte sono accese, un messaggio lampo
  // rosso che resta poco piu' di una battuta. Poi lo show riprende da dov'era.
  mayday(barSeconds = 1.5) {
    this.triggerGlitch(1);
    this.triggerLoss(0.85);
    if (!this.textOn) return;
    const lines = ALERTS[this._alertN % ALERTS.length];
    this._alert = {
      key: `alert:${this._alertN++}`,
      until: this.time + barSeconds * 1.25,
      stage: { kind: 'text', start: 0, dur: 1.25, enter: 'cut', fly: 0.2, text: { lines, red: [0, 1, 2], source: '' } },
    };
  }

  // info: { index, localBar } · rhythm: stato del clock · audio: bande del microfono o sintetiche
  update(dt, info, rhythm, audio) {
    this.time += dt;
    this._adapt(dt);
    const ctx = this.ctx;
    const bar = info.localBar;
    ctx.spin = rhythm.barFloat;
    ctx.t = this.time;
    ctx.dt = dt;
    ctx.half = rhythm.halfPulse;
    ctx.bass = audio.bass;
    ctx.high = audio.high;
    ctx.trail = 0.8;
    ctx.labels.length = 0;
    ctx.readout = '';
    ctx.cam.x = 0; ctx.cam.y = 0.1; ctx.cam.z = 7.2;
    ctx.cam.lx = 0; ctx.cam.ly = 0.1; ctx.cam.lz = 0;

    // A che tappa siamo: frasi d'apertura, figura, frasi di chiusura. A ogni giro dello show
    // le aperture cambiano (info.lap).
    const planKey = `${info.index}:${this.textOn}:${info.lap || 0}`;
    if (!this._plan || this._plan.key !== planKey) {
      this._plan = stagesOf(SCENES[info.index], this.textOn, info.lap || 0);
      this._plan.key = planKey;
    }
    const plan = this._plan;
    let si = 0;
    while (si + 1 < plan.stages.length && bar >= plan.stages[si + 1].start) si++;
    let stage = plan.stages[si];
    let stageKey = `${planKey}:${si}`;
    // Il messaggio lampo prende il posto della tappa finche' dura.
    if (this._alert) {
      if (this.time < this._alert.until && (this.textOn || this._alert.force)) { stage = this._alert.stage; stageKey = this._alert.key; }
      else this._alert = null;
    }
    const fl = this._flight;
    const jumped = bar < this._lastBar - 0.5 && !this.hush;
    this.hush = false;
    if (stageKey !== this._stageKey || jumped) {
      // Si parte da quello che c'e' sullo schermo adesso, qualunque cosa sia.
      this.snap.pos.set(this.shown.pos);
      this.snap.col.set(this.shown.col);
      this.snap.size.set(this.shown.size);
      this._beginFlight(stage, bar, info.index, this._stageKey.startsWith('alert:'));
      this._stageKey = stageKey;
      this._stageKind = stage.kind;
      // una frase che entra di stacco (il Mayday, un messaggio) vuole la camera subito di fronte
      this._cutCam = stage.kind === 'text' && fl.style === FLIGHTS.cut;
    }
    this._lastBar = bar;
    this._sceneIdx = info.index;
    const tau = clamp01((bar - fl.t0) / fl.fly);
    const isText = stage.kind === 'text';
    const isSnow = stage.kind === 'snow';

    // La regia: a che inquadratura e' la figura, se si sta rompendo, se e' nella battuta di carica.
    const dir = this._dir;
    if (!isText && !isSnow) {
      const next = plan.stages[si + 1];
      direct(stage.start, next ? next.start : plan.bars, bar, dir);
    } else { dir.shot = 0; dir.k = 0; dir.brk = 0; dir.charge = 0; dir.rate = 1; dir.fresh = false; }

    // La batteria: cassa, rullante e charleston dello stile in corso. Col microfono acceso la
    // cassa e' quella che si sente davvero, e la forza degli altri segue la musica.
    const beat = rhythm.beatFloat;
    if (this.carica && (this._caricaAt < 0 || beat < this._caricaAt)) this._caricaAt = beat;
    if (!this.carica && this._caricaAt >= 0) { this._caricaAt = -1; this.drop(beat); }
    const held = this.carica ? beat - this._caricaAt : 0;
    const roll = this.carica ? rollRate(held) : dir.rate > 1 ? dir.rate : 0;
    const drum = voices(beat, STYLES[this.autoStyle >= 0 ? this.autoStyle : this.style] || STYLES[0], { roll, mute: this.carica }, this._drum);
    this._drop *= Math.exp(-dt * 3.2);
    ctx.kick = Math.max(audio.live ? Math.max(audio.kick, drum.kick * 0.6) : drum.kick, this._drop);
    ctx.snare = drum.snare * (audio.live ? 0.6 + 0.5 * (audio.mid || 0) : 1);
    ctx.hat = drum.hat * (audio.live ? 0.4 + 0.9 * audio.high : 1);
    ctx.sign = drum.snareN % 2 ? 1 : -1;
    ctx.snareAge = drum.snareAge;
    ctx.move = this._motion;

    // La figura: il suo tempo va da 0 a 16 qualunque sia lo spazio che le frasi le lasciano.
    // Si calcola quando e' in scena, e ancora mentre collassa nella frase finale.
    const figureLive = !isText || (fl.from === 'figure' && tau < 1 && this._filledScene === info.index);
    if (figureLive) {
      const figT = (b) => clamp01((b - plan.figStart) / (plan.figEnd - plan.figStart)) * SCENE_BARS;
      ctx.bar = figT(bar);
      // I grafici crescono a passi: a ogni colpo (cassa o rullante) la testa scatta dov'era
      // arrivato il tempo liscio, e li' aspetta il colpo dopo. Senza colpi resta liscia.
      let step = ctx.bar;
      if (drum.hitAge < 2 && !roll) {
        const from = figT(bar - Math.min(drum.hitPrev, drum.hitAge + 1) / 4);
        const u = 1 - Math.min(1, drum.hitAge / 0.3);
        step = from + (figT(bar - drum.hitAge / 4) - from) * (1 - u * u * u);
      }
      ctx.step = ctx.bar + (step - ctx.bar) * this._motion;
      ctx.fresh = this._filledScene !== info.index;
      this._filledScene = info.index;
      this.scenes[info.index]?.fill(ctx);
    }
    if (isText && !figureLive && tau >= 1 && this._filledScene !== info.index && bar < plan.figStart) {
      // La frase e' ferma: e' il momento di preparare la figura (il primo disegno di un globo
      // costa qualche fotogramma, e qui non si vede). Etichette e camera di questa prova si buttano.
      ctx.bar = 0;
      ctx.step = 0;
      ctx.fresh = true;
      this._filledScene = info.index;
      this.scenes[info.index]?.fill(ctx);
      ctx.labels.length = 0;
      ctx.readout = '';
      ctx.cam.x = 0; ctx.cam.y = 0.1; ctx.cam.z = 7.2;
      ctx.cam.lx = 0; ctx.cam.ly = 0.1; ctx.cam.lz = 0;
    }
    if (isText) {
      if (this._textEpoch !== fontEpoch()) this._setText(stage.text);   // e' arrivato il carattere vero
      this._paintText(ctx, bar, stage);
      // Ogni parola che si aggancia da' uno strappo all'immagine, sul colpo.
      let landed = 0;
      for (let w = 0; w < this._text.words; w++) if (bar >= this.landAt[w]) landed++;
      if (landed > this._landed) this.triggerGlitch(fl.tune ? 0.5 : 0.3);
      this._landed = landed;
    }
    if (isSnow) {
      this._paintSnow();
      this.triggerLoss(0.16);          // sui titoli di coda il segnale resta sporco
    }
    this.roll = isSnow ? clamp01((bar - stage.start) / stage.dur) : -1;

    // Cosa va alla GPU: la tappa, oppure il volo verso di lei.
    const to = isText ? this.textBuf : isSnow ? this.snowBuf : this.target;
    if (tau < 1 && fl.tune) this._flyTune(to, tau);
    else if (tau < 1) this._fly(isText && figureLive ? this.target : this.snap, to, tau);
    else {
      this.shown.pos.set(to.pos);
      this.shown.col.set(to.col);
      this.shown.size.set(to.size);
    }
    this.attrPos.needsUpdate = true;
    this.attrCol.needsUpdate = true;
    this.attrSize.needsUpdate = true;

    // Quanto la frase e' in scena: accende l'ASCII delle lettere e lo spegne quando nasce la figura.
    // (la neve e' fatta di caratteri anche lei)
    const fromText = fl.from === 'text' || fl.from === 'snow';
    this.textAlpha = isText || isSnow ? (fromText || fl.tune ? 1 : smooth(tau * 2)) : fromText ? 1 - smooth((tau - 0.3) / 0.7) : 0;
    this.finalMat.uniforms.uText.value = this.textAlpha;
    // Il formato cinema si chiude sulle frasi e si riapre sulla figura.
    this._bars += ((this.textOn ? this.textAlpha : 0) - this._bars) * (1 - Math.exp(-dt * 5));

    // Quanto della figura e' in scena: 1 mentre e' lei la tappa, sfuma mentre nasce dalla frase
    // o ci collassa dentro. Dosa tutto il movimento della regia.
    this._motion += (this.motion - this._motion) * (1 - Math.exp(-dt * 4));
    const figOn = (isText || isSnow ? (figureLive ? 1 - smooth(tau * 3) : 0) : fl.from === 'figure' ? 1 : smooth((tau - 0.3) / 0.7)) * this._motion;
    const aim = this._aim;
    let snapCam = !!this._cutCam;
    this._cutCam = false;
    if (!isText && !isSnow) {
      // La figura: inquadratura della regia sopra la camera che la scena dichiara.
      frame(aim, ctx.cam, SCENES[info.index].id, dir.shot, dir.k, this._motion, dir.count);
      const shotKey = `${stageKey}:${dir.shot}`;
      if (shotKey !== this._shotKey) {
        // Stacco: la camera salta (non scivola) e l'immagine prende uno strappo. Solo se si
        // arriva da un'altra inquadratura della stessa figura, non quando la figura entra.
        if (this._shotKey.startsWith(`${stageKey}:`) && this._motion > 0.05) {
          snapCam = true;
          this.triggerGlitch(0.5 * this._motion);
        }
        this._shotKey = shotKey;
      }
    } else {
      aim.x = ctx.cam.x; aim.y = ctx.cam.y; aim.z = ctx.cam.z;
      aim.lx = ctx.cam.lx; aim.ly = ctx.cam.ly; aim.lz = ctx.cam.lz; aim.roll = 0;
      this._shotKey = '';
    }

    // Camera: insegue con dolcezza l'obiettivo (sulle frasi torna di fronte, in fretta: le lettere
    // si leggono solo cosi'); sullo stacco ci va di colpo.
    const k = snapCam ? 1 : 1 - Math.exp(-dt * (isText && tau < 1 ? 6 : tau < 1 ? 2.6 : 1.8));
    this.camPos.x += (aim.x - this.camPos.x) * k;
    this.camPos.y += (aim.y - this.camPos.y) * k;
    this.camPos.z += (aim.z - this.camPos.z) * k;
    this.camLook.x += (aim.lx - this.camLook.x) * k;
    this.camLook.y += (aim.ly - this.camLook.y) * k;
    this.camLook.z += (aim.lz - this.camLook.z) * k;
    this._roll += (aim.roll - this._roll) * k;
    // La carica tenuta a mano: la camera stringe piano sulla figura finche' dura.
    const tense = this.carica ? Math.min(1, held / 8) : 0;
    // Il colpo di cassa: la camera fa un piccolo scatto in avanti, piu' deciso se i bassi spingono.
    const punch = 1 - ((0.022 + 0.03 * ctx.bass) * ctx.kick + 0.12 * tense) * figOn;
    this.camera.position.set(
      this.camLook.x + (this.camPos.x - this.camLook.x) * punch,
      this.camLook.y + (this.camPos.y - this.camLook.y) * punch,
      this.camLook.z + (this.camPos.z - this.camLook.z) * punch,
    );
    // Il rullante: uno scatto dell'orizzonte, una volta di qua e una di la'.
    const tilt = this._roll + 0.014 * ctx.snare * ctx.sign * figOn;
    this.camera.up.set(Math.sin(tilt), Math.cos(tilt), 0);
    this.camera.lookAt(this.camLook);
    this.camera.updateMatrixWorld();
    ctx.eye.x = this.camera.position.x; ctx.eye.y = this.camera.position.y; ctx.eye.z = this.camera.position.z;

    // I punti: l'onda sulla cassa (a ottavi e poi a sedicesimi durante la carica), la figura che
    // si rompe sullo stacco, il tremito degli alti.
    const pu = this.pointMat.uniforms;
    // L'onda parte a ogni colpo di cassa dello stile (durante una rullata, a ogni colpo della
    // rullata), e piu' grossa di tutte al rilascio della carica.
    const dropAge = beat - this._dropBeat;
    const dropping = dropAge >= 0 && dropAge < 1;
    const phase = dropping ? dropAge : roll ? (beat * roll) % 1 : Math.min(1, drum.kickAge);
    const gain = dropping ? 2 : roll ? 0.75 : drum.kickGain;
    const fade = (1 - phase) * Math.sqrt(1 - phase);
    pu.uTime.value = this.time;
    pu.uRing.value = phase * 6;
    pu.uRingAmp.value = figOn * fade * gain * (0.13 + 0.22 * ctx.bass) * (1 + 1.6 * (dir.fresh ? dir.brk : 0));
    pu.uBreak.value = figOn * (dir.brk * 1.5 + dir.charge * 0.1 + tense * 0.12 + this._drop * 1.1);
    pu.uJit.value = figOn * (0.006 * ctx.hat + (audio.live ? 0.02 * Math.max(0, ctx.high - 0.3) : 0)
      + 0.045 * dir.charge + 0.04 * tense + (dir.fresh ? 0 : 0.12 * dir.brk));
    pu.uSnap.value = figOn * 0.06 * ctx.snare * ctx.sign;

    const quick = fl.tune || fl.style === FLIGHTS.cut;
    this._render(isSnow ? 0.3 : tau < 1 ? (quick ? 0.5 : 0.9) : isText ? 0.72 : ctx.trail, rhythm, dt);

    // Etichette e contatore appartengono alla figura: entrano e escono con lei.
    const vis0 = isText || isSnow ? (figureLive ? 1 - smooth(tau * 2.5) : 0) : fromText ? smooth((tau - 0.5) * 2) : 1;
    // (sullo stacco le etichette si spengono un attimo insieme alla figura che si rompe)
    const vis = Math.max(0, vis0 * (1 - Math.min(1, dir.brk * 1.4 * this._motion)));
    if (vis < 1) for (const l of ctx.labels) l.alpha *= vis;
    this._projectLabels(ctx.labels);
    this.readout = vis > 0.5 ? ctx.readout : '';
  }

  // Spegne tutti i punti: la prossima tappa nasce dal buio (il via dello show).
  blank() {
    this.shown.size.fill(0);
    this.shown.col.fill(0);
    this._stageKey = '';
  }

  // Prepara in anticipo tutte le frasi (un quarto di secondo in tutto, mentre c'e' ancora la
  // schermata d'avvio): cosi' nessuna scena perde un fotogramma per disegnare la sua.
  prepareTexts() {
    return fontReady.then(() => {
      for (const lines of ALERTS) textPoints(lines, [0, 1, 2], N);
      // (in ordine inverso: se la memoria delle frasi si riempie, restano pronte le prime)
      for (const sc of [...SCENES].reverse()) {
        for (const t of sc.texts(0)) if (!t.roll) textPoints(t.lines, t.red || [], N, t.leader ? 'leader' : '');
      }
    });
  }

  // Comincia il volo verso una tappa: decide lo stile e il turno di partenza di ogni punto.
  // returning: si torna da un messaggio lampo, la tappa era gia' in scena.
  _beginFlight(stage, bar, sceneIdx, returning = false) {
    const fl = this._flight;
    const from = this._stageKind;
    fl.t0 = bar;
    fl.fly = stage.fly;
    fl.from = from;
    fl.easeOut = false;
    fl.tune = false;
    this._landed = 0;
    const sceneStyle = FLIGHTS[SCENES[sceneIdx].style] || FLIGHTS.random;
    const { delay, r1, r2 } = this;

    if (stage.kind === 'text') {
      let enter = stage.enter;
      if (returning) { enter = 'mix'; fl.fly = 0.5; }
      this._setText(stage.text);
      this.currentSource = stage.text.source ?? null;   // la fonte di questa frase, se ne ha una sua
      const T = this._text;
      if (enter === 'tune') {
        // Il segnale salta, i punti diventano neve; poi ogni parola si aggancia in un quarto
        // e atterra su un colpo di cassa: la prima sul secondo colpo, le altre a seguire.
        fl.style = FLIGHTS.tune;
        fl.tune = true;
        fl.easeOut = true;
        const beats = stage.fly * 4;
        const travel = beats * fl.style.f;
        const step = Math.min(1, (beats - travel) / Math.max(1, T.words - 1));
        for (let w = 0; w < T.words; w++) this.landAt[w] = bar + (w * step + travel) / 4;
        for (let i = 0; i < N; i++) delay[i] = Math.max(0, T.word[i] * step - 0.25 * r1[i]) / (beats - travel);
        this.triggerLoss(1);
        this.triggerGlitch(0.9);
      } else {
        // gather: la figura collassa nella frase col modo della scena; cut: stacco con uno strappo;
        // mix: da frase a frase i punti si rimescolano.
        fl.style = enter === 'gather' ? sceneStyle : enter === 'cut' ? FLIGHTS.cut : FLIGHTS.random;
        for (let w = 0; w < T.words; w++) this.landAt[w] = bar + fl.fly;
        for (let i = 0; i < N; i++) delay[i] = fl.style.order(T.nx[i], T.ny[i], r1[i], r2[i]);
        if (enter === 'cut') { this.triggerGlitch(0.85); this.triggerLoss(0.5); }
        else if (enter === 'mix') this.triggerGlitch(0.45);
      }
    } else if (stage.kind === 'snow') {
      fl.style = FLIGHTS.cut;
      this.currentSource = '';
      for (let i = 0; i < N; i++) delay[i] = r1[i];
      this.triggerLoss(0.7);
      this.triggerGlitch(0.7);
    } else {
      // Verso la figura: la frase si disfa col suo stile; senza frasi, figura → figura con uno strappo.
      const T = from === 'text' ? this._text : null;
      fl.style = T ? sceneStyle : FLIGHTS.random;
      if (T) for (let i = 0; i < N; i++) delay[i] = fl.style.order(T.nx[i], T.ny[i], r1[i], r2[i]);
      else {
        for (let i = 0; i < N; i++) delay[i] = r1[i];
        if (from === 'figure') { this.triggerGlitch(0.8); this.triggerLoss(0.4); }
      }
    }
  }

  // Dispone i punti sulla frase. Le posizioni restano ferme; la luce la da' _paintText.
  _setText(text) {
    const T = textPoints(text.lines, text.red || [], N, text.leader ? 'leader' : '');
    this._textEpoch = fontEpoch();
    this._text = T;
    const P = this.textBuf;
    const size = 0.015;
    // Tanti punti in poco spazio si sommano: la luce di ognuno cala con la densita',
    // cosi' una frase corta e una lunga brillano uguale.
    const density = N / Math.max(0.5, T.area);
    T.gain = Math.min(1, 3.2 / (density * size * size));
    for (let i = 0; i < N; i++) {
      const j = i * 3;
      P.pos[j] = T.x[i]; P.pos[j + 1] = T.y[i]; P.pos[j + 2] = 0;
      P.size[i] = size;
      this.band[i] = Math.floor(((T.nx[i] + T.ny[i] * 0.35 + 1.35) / 2.7) * 63.99);
      // dall'alto, in senso orario, 0..1: il verso della lancetta sulla coda di pellicola
      if (text.leader) this.ang[i] = (Math.atan2(T.x[i], T.y[i] - TEXT_BOX.cy) / (Math.PI * 2) + 1) % 1;
    }
  }

  // La luce della frase: un'onda diagonale la percorre (e i caratteri cambiano con lei),
  // la cassa la fa battere, ogni parola lampeggia quando atterra.
  _paintText(ctx, bar, stage) {
    const T = this._text;
    if (!T) return;
    // Sulla coda di pellicola una lancetta fa il giro in una battuta: dietro di lei la luce cala.
    const sweep = stage.text.leader ? clamp01((bar - stage.start) / stage.dur) : -1;
    const { ang } = this;
    const P = this.textBuf;
    const { wave, flash, landAt, band } = this;
    for (let q = 0; q < 64; q++) wave[q] = 0.84 + 0.16 * Math.sin(q * 0.42 - ctx.t * 2.4);
    for (let w = 0; w < T.words; w++) {
      const since = (bar - landAt[w]) * 4;                 // quarti dall'atterraggio
      flash[w] = since >= 0 ? Math.exp(-since * 2.2) : 0;
    }
    const beat = 1 + 0.22 * ctx.kick;
    const [wr, wg, wb] = LIGHT.white;
    const [rr, rg, rb] = LIGHT.red;
    for (let i = 0; i < N; i++) {
      let b = T.gain * wave[band[i]] * (beat + 1.4 * flash[T.word[i]]);
      if (sweep >= 0 && ang[i] < sweep) b *= 0.42;
      const j = i * 3;
      if (T.red[i]) { P.col[j] = rr * b; P.col[j + 1] = rg * b; P.col[j + 2] = rb * b; }
      else { P.col[j] = wr * b; P.col[j + 1] = wg * b; P.col[j + 2] = wb * b; }
    }
  }

  // Un messaggio scritto dal telecomando: lo compongono i punti, bianco, e resta due battute
  // e mezza. Si vede anche con le scritte spente: chi lo manda lo vuole sullo schermo.
  say(lines, barSeconds = 1.5) {
    if (!lines.length) return;
    this.triggerGlitch(0.7);
    this.triggerLoss(0.45);
    this._alert = {
      key: `alert:${this._alertN++}`,
      until: this.time + barSeconds * 2.5,
      force: true,
      stage: { kind: 'text', start: 0, dur: 2.5, enter: 'cut', fly: 0.2, text: { lines, red: [], source: '' } },
    };
  }

  // Sotto i 45 fotogrammi per due secondi di fila: un gradino di risoluzione in meno.
  _adapt(dt) {
    if (!this.adaptive || document.hidden) { this._slow = 0; return; }
    this._slow = dt > 1 / 45 ? this._slow + dt : Math.max(0, this._slow - dt * 2);
    if (this._slow > 2 && this.scale > 0.5) {
      this.scale = Math.max(0.5, this.scale * 0.8);
      this._slow = 0;
      this.resize();
    }
  }

  // La neve: i punti cambiano posto a ogni fotogramma, su tutto il quadro. Pochi e tenui:
  // sopra scorrono i titoli di coda.
  _paintSnow() {
    const P = this.snowBuf;
    const [wr, wg, wb] = LIGHT.white;
    let seed = ((Math.floor(this.time * 30) * 2654435761) >>> 0) || 1;
    for (let i = 0; i < N; i++) {
      const j = i * 3;
      if (i >= 14000) { P.size[i] = 0; continue; }
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0;
      P.pos[j] = ((seed >>> 8) / 16777216 - 0.5) * SNOW.w;
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0;
      P.pos[j + 1] = ((seed >>> 8) / 16777216 - 0.5) * SNOW.h + SNOW.cy;
      P.pos[j + 2] = 0;
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0;
      const b = 0.18 + 0.5 * (seed >>> 8) / 16777216;
      P.size[i] = 0.02;
      P.col[j] = wr * b; P.col[j + 1] = wg * b; P.col[j + 2] = wb * b;
    }
  }

  // La frase che si sintonizza. Finche' non tocca alla sua parola ogni punto e' neve: un posto
  // nuovo a ogni fotogramma, su tutto il quadro. Poi si aggancia: prima trova la sua riga, poi
  // scivola in orizzontale fino alla sua lettera, a scatti, come un quadro che torna in sincrono.
  _flyTune(B, tau) {
    const { shown, delay, tear } = this;
    const f = this._flight.style.f, wait = 1 - f;
    // le fasce strappate cambiano una ventina di volte al secondo
    let ts = (Math.floor(this.time * 20) * 40503 + 977) >>> 0;
    for (let q = 0; q < 64; q++) {
      ts = (Math.imul(ts, 1664525) + 1013904223) >>> 0;
      const r = (ts >>> 8) / 16777216;
      tear[q] = r > 0.62 ? (r - 0.81) * 5.5 : 0;
    }
    let seed = ((Math.floor(this.time * 30) * 2654435761 + 12345) >>> 0) || 1;
    const y0 = TEXT_BOX.cy - TEXT_BOX.h * 0.5;
    const rows = 63.99 / TEXT_BOX.h;
    for (let i = 0; i < N; i++) {
      let k = (tau - delay[i] * wait) / f;
      k = k < 0 ? 0 : k > 1 ? 1 : k;
      const e = 1 - (1 - k) * (1 - k) * (1 - k);
      const u = 1 - e;
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0;
      const ra = (seed >>> 8) / 16777216 - 0.5;
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0;
      const rb = (seed >>> 8) / 16777216 - 0.5;
      const j = i * 3;
      const bx = B.pos[j], by = B.pos[j + 1];
      if (k <= 0) {
        shown.pos[j] = ra * SNOW.w;
        shown.pos[j + 1] = rb * SNOW.h + SNOW.cy;
        shown.pos[j + 2] = 0;
        const v = 0.3 + 0.7 * (ra + 0.5) * (rb + 0.5) * 2;
        shown.size[i] = 0.02;
        shown.col[j] = B.col[j] * v; shown.col[j + 1] = B.col[j + 1] * v; shown.col[j + 2] = B.col[j + 2] * v;
      } else {
        const row = ((by - y0) * rows) | 0;
        shown.pos[j] = bx + ra * SNOW.w * u * u + tear[row & 63] * u;
        shown.pos[j + 1] = by + rb * SNOW.h * u * u * u * u;
        shown.pos[j + 2] = 0;
        shown.size[i] = B.size[i] + (0.02 - B.size[i]) * u;
        const v = 0.45 + 0.55 * e;
        shown.col[j] = B.col[j] * v; shown.col[j + 1] = B.col[j + 1] * v; shown.col[j + 2] = B.col[j + 2] * v;
      }
    }
  }

  // Volo dalla forma A alla forma B: ogni punto aspetta il suo turno, poi viaggia deviando
  // un poco (a caso, piu' la spinta e il giro dello stile in corso).
  _fly(A, B, tau) {
    const { shown, swirl, delay } = this;
    const { style, easeOut } = this._flight;
    const f = style.f, wait = 1 - f, amp = style.amp, spin = style.spin;
    const bx = style.bias[0], by = style.bias[1], bz = style.bias[2];
    const cy = TEXT_BOX.cy;
    for (let i = 0; i < N; i++) {
      let k = (tau - delay[i] * wait) / f;
      k = k < 0 ? 0 : k > 1 ? 1 : k;
      // una parola che atterra frena all'ultimo; gli altri voli partono e arrivano morbidi
      const e = easeOut ? 1 - (1 - k) * (1 - k) * (1 - k) : k * k * (3 - 2 * k);
      const arc = e * (1 - e) * 4;
      const j = i * 3;
      const ax = A.pos[j], ay = A.pos[j + 1], az = A.pos[j + 2];
      const x = ax + (B.pos[j] - ax) * e;
      const y = ay + (B.pos[j + 1] - ay) * e;
      shown.pos[j] = x + (swirl[j] * amp + bx - (y - cy) * spin) * arc;
      shown.pos[j + 1] = y + (swirl[j + 1] * amp + by + x * spin) * arc;
      shown.pos[j + 2] = az + (B.pos[j + 2] - az) * e + (swirl[j + 2] * amp + bz) * arc;
      const s0 = A.size[i];
      const s1 = B.size[i];
      if (s0 <= 0) {
        // Un punto spento vola comunque: si accende strada facendo, cosi' non appare dal nulla.
        shown.size[i] = s1 * e;
        shown.col[j] = B.col[j] * e; shown.col[j + 1] = B.col[j + 1] * e; shown.col[j + 2] = B.col[j + 2] * e;
      } else if (s1 <= 0) {
        // Va verso un posto ancora buio: resta acceso quasi fino all'arrivo, e per un attimo
        // disegna l'intera figura che verra'; poi si spegne.
        const v = 1 - e * e * e;
        shown.size[i] = s0 * (0.4 + 0.6 * v);
        shown.col[j] = A.col[j] * v; shown.col[j + 1] = A.col[j + 1] * v; shown.col[j + 2] = A.col[j + 2] * v;
      } else {
        shown.size[i] = s0 + (s1 - s0) * e;
        shown.col[j] = A.col[j] + (B.col[j] - A.col[j]) * e;
        shown.col[j + 1] = A.col[j + 1] + (B.col[j + 1] - A.col[j + 1]) * e;
        shown.col[j + 2] = A.col[j + 2] + (B.col[j + 2] - A.col[j + 2]) * e;
      }
    }
  }

  _render(trail, rhythm, dt) {
    const r = this.renderer;
    this._glitch = Math.max(0, this._glitch - dt * 2.4);
    this._loss = Math.max(0, this._loss - dt * 1.9);

    r.setRenderTarget(this.rtScene);
    r.clear();
    r.render(this.scene, this.camera);

    const prev = this.rtTrail[this._trailIdx];
    const next = this.rtTrail[1 - this._trailIdx];
    this.trailMat.uniforms.uCurrent.value = this.rtScene.texture;
    this.trailMat.uniforms.uPrev.value = prev.texture;
    // Il fader della scia: verso −1 la toglie, verso +1 la allunga fino a far restare tutto.
    const fx = this.fx;
    if (fx.trail < 0) trail *= 1 + fx.trail;
    else if (fx.trail > 0) trail += (0.975 - trail) * fx.trail;
    // La scia e' definita a 60 fps: a frequenze diverse il decadimento si adatta.
    this.trailMat.uniforms.uDecay.value = Math.pow(trail, dt * 60);
    this._pass(this.trailMat, next);
    this._trailIdx = 1 - this._trailIdx;

    const [a0, a1] = this.rtGlowA;
    const [b0, b1] = this.rtGlowB;
    this.downMat.uniforms.uTex.value = next.texture;
    this.downMat.uniforms.uTexel.value.set(1 / this.rw, 1 / this.rh);
    this._pass(this.downMat, a0);
    this.blurMat.uniforms.uTex.value = a0.texture;
    this.blurMat.uniforms.uStep.value.set(1 / a0.width, 0);
    this._pass(this.blurMat, a1);
    this.blurMat.uniforms.uTex.value = a1.texture;
    this.blurMat.uniforms.uStep.value.set(0, 1 / a0.height);
    this._pass(this.blurMat, a0);

    this.downMat.uniforms.uTex.value = a0.texture;
    this.downMat.uniforms.uTexel.value.set(1 / a0.width, 1 / a0.height);
    this._pass(this.downMat, b0);
    this.blurMat.uniforms.uTex.value = b0.texture;
    this.blurMat.uniforms.uStep.value.set(1 / b0.width, 0);
    this._pass(this.blurMat, b1);
    this.blurMat.uniforms.uTex.value = b1.texture;
    this.blurMat.uniforms.uStep.value.set(0, 1 / b0.height);
    this._pass(this.blurMat, b0);

    const u = this.finalMat.uniforms;
    u.uBase.value = next.texture;
    u.uGlowA.value = a0.texture;
    u.uGlowB.value = b0.texture;
    u.uTime.value = this.time;
    u.uPulse.value = rhythm.beatPulse;
    // Il disturbo fisso tiene strappi e neve a un livello di fondo, senza far rullare il quadro.
    u.uGlitch.value = Math.max(this._glitch, fx.noise * 0.7);
    u.uLoss.value = Math.max(this._loss, fx.noise * 0.45);
    this._master += (fx.master - this._master) * (1 - Math.exp(-dt * 14));
    u.uFade.value = 1 - this._master;
    u.uMirror.value = fx.mirror;
    u.uPump.value = fx.pump;
    // Strobo: aperto sulla prima meta' di ogni ottavo, chiuso sulla seconda.
    u.uGate.value = fx.strobe && (rhythm.beatFloat * 2) % 1 >= 0.5 ? 0 : 1;
    // Il quadro scivola di un terzo e torna a posto mentre il segnale si riaggancia.
    u.uRoll.value = this._loss * this._loss * 0.34;
    u.uBars.value = this._bars;
    this._pass(this.finalMat, null);
  }

  _projectLabels(list) {
    const out = this.labels;
    out.length = 0;
    const v = this._v || (this._v = new THREE.Vector3());
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const l of list) {
      if (l.alpha <= 0.01) continue;
      v.set(l.x, l.y, l.z || 0).project(this.camera);
      if (v.z > 1 || v.z < -1) continue;
      out.push({
        x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h,
        text: l.text, align: l.align || 'center', alpha: Math.min(1, l.alpha), red: !!l.red, big: !!l.big,
      });
    }
  }
}
