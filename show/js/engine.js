// Motore di resa dello show: un solo sistema di N punti luce che ogni scena dispone
// come vuole (curva, spirale, globo, flusso, colonne, griglia). Al cambio di scena i punti
// volano dalla forma vecchia alla nuova: lo show e' una sola materia che cambia figura.
//
// Anche le frasi sono fatte di quei punti: ogni scena comincia dalla sua frase d'apertura,
// che si sbriciola nella figura, e finisce nella figura che collassa nella frase finale.
// Sulle frasi si accende da solo il filtro ASCII: lettere grandi fatte di piccoli caratteri.
//
// Catena: punti additivi → persistenza (scie) → alone a 1/4 e 1/8 → composizione
// (LUCE / LED / ASCII, piu' l'ASCII delle frasi che sfuma sopra la resa scelta).

import * as THREE from '../vendor/three.module.min.js';
import { POINT_VERT, POINT_FRAG, QUAD_VERT, TRAIL_FRAG, BLUR_FRAG, DOWN_FRAG, FINAL_FRAG } from './shaders.js';
import { SCENES, SCENE_BARS, LIGHT, stagesOf } from './data.js';
import { textPoints, fontEpoch, fontReady, TEXT_BOX } from './text-points.js';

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
  // respiro: risucchiate a spirale, dal centro verso fuori
  spiral: { f: 0.45, amp: 0.25, bias: [0, 0, 0], spin: 0.9, order: (nx, ny, a) => Math.min(1, Math.hypot(nx, ny * 0.4)) * 0.8 + a * 0.2 },
  // globi: si gonfiano verso chi guarda e si avvolgono sulla sfera, dai bordi verso il centro
  wrap: { f: 0.45, amp: 0.3, bias: [0, 0, 1.5], spin: 0.25, order: (nx, ny, a) => (1 - Math.min(1, Math.hypot(nx, ny * 0.4))) * 0.8 + a * 0.2 },
  // flusso: le porta via la corrente, verso destra
  stream: { f: 0.4, amp: 0.2, bias: [1.1, 0, 0], spin: 0, order: (nx, ny, a) => (0.5 - nx * 0.5) * 0.8 + a * 0.2 },
  // emettitori: si sbriciolano dal basso e cadono nelle colonne
  fall: { f: 0.45, amp: 0.2, bias: [0, -0.9, 0], spin: 0, order: (nx, ny, a) => (ny * 0.5 + 0.5) * 0.7 + a * 0.3 },
  // budget: a blocchi, di scatto, sui sedicesimi
  snap: { f: 0.22, amp: 0.08, bias: [0, 0, 0], spin: 0, order: (nx, ny, a, b) => Math.floor(b * 8) / 8 },
  // la frase che si compone: una parola per ogni colpo di cassa (l'ordine lo da' la parola)
  words: { f: 1 / 3, amp: 0.4, bias: [0, 0, 0.6], spin: 0, order: null },
};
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
    this.pointMat = new THREE.ShaderMaterial({
      vertexShader: POINT_VERT,
      fragmentShader: POINT_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uPxPerUnit: { value: 1000 } },
    });
    this.points = new THREE.Points(geom, this.pointMat);
    this.points.frustumCulled = false;
    this.scene.add(this.points);

    this.time = 0;
    this.mode = 0;
    this.cellIdx = 1;
    this._glitch = 0;
    this._sceneIdx = -1;
    this._lastBar = 0;
    this._stageKey = '';
    this._stageKind = null;
    this._filledScene = -1;
    this._plan = null;
    this._text = null;            // la frase disposta sui punti (text-points.js)
    this._flight = { t0: 0, fly: 1, from: null, style: FLIGHTS.random, easeOut: false };
    this.textOn = true;           // tasto S: senza scritte restano solo le figure
    this.textAlpha = 0;           // 0..1 quanto la frase e' in scena (lo legge la regia)

    this.scenes = [];
    this.labels = [];     // [{ x, y, text, align, alpha, red }] in pixel CSS
    this.readout = '';

    // Stato che la scena compila a ogni fotogramma.
    this.ctx = {
      n: N, P: this.target, r1: this.r1, r2: this.r2, r3: this.r3,
      bar: 0, spin: 0, t: 0, dt: 0.016, kick: 0, half: 0, bass: 0, high: 0,
      cam: { x: 0, y: 0.1, z: 7.2, lx: 0, ly: 0.1, lz: 0 },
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

  // info: { index, localBar } · rhythm: stato del clock · audio: bande del microfono o sintetiche
  update(dt, info, rhythm, audio) {
    this.time += dt;
    this._adapt(dt);
    const ctx = this.ctx;
    const bar = info.localBar;
    ctx.spin = rhythm.barFloat;
    ctx.t = this.time;
    ctx.dt = dt;
    ctx.kick = audio.kick;
    ctx.half = rhythm.halfPulse;
    ctx.bass = audio.bass;
    ctx.high = audio.high;
    ctx.trail = 0.8;
    ctx.labels.length = 0;
    ctx.readout = '';
    ctx.cam.x = 0; ctx.cam.y = 0.1; ctx.cam.z = 7.2;
    ctx.cam.lx = 0; ctx.cam.ly = 0.1; ctx.cam.lz = 0;

    // A che tappa siamo: frase d'apertura, figura, frase finale.
    const planKey = `${info.index}:${this.textOn}`;
    if (!this._plan || this._plan.key !== planKey) {
      this._plan = stagesOf(SCENES[info.index], this.textOn);
      this._plan.key = planKey;
    }
    const plan = this._plan;
    let si = 0;
    while (si + 1 < plan.stages.length && bar >= plan.stages[si + 1].start) si++;
    const stage = plan.stages[si];
    const stageKey = `${planKey}:${si}`;
    const fl = this._flight;
    if (stageKey !== this._stageKey || bar < this._lastBar - 0.5) {
      // Si parte da quello che c'e' sullo schermo adesso, qualunque cosa sia.
      this.snap.pos.set(this.shown.pos);
      this.snap.col.set(this.shown.col);
      this.snap.size.set(this.shown.size);
      this._beginFlight(stage, bar, info.index);
      this._stageKey = stageKey;
      this._stageKind = stage.kind;
    }
    this._lastBar = bar;
    this._sceneIdx = info.index;
    const tau = clamp01((bar - fl.t0) / fl.fly);
    const isText = stage.kind === 'text';

    // La figura: il suo tempo va da 0 a 16 qualunque sia lo spazio che le frasi le lasciano.
    // Si calcola quando e' in scena, e ancora mentre collassa nella frase finale.
    const figureLive = !isText || (fl.from === 'figure' && tau < 1 && this._filledScene === info.index);
    if (figureLive) {
      ctx.bar = clamp01((bar - plan.figStart) / (plan.figEnd - plan.figStart)) * SCENE_BARS;
      ctx.fresh = this._filledScene !== info.index;
      this._filledScene = info.index;
      this.scenes[info.index]?.fill(ctx);
    }
    if (isText && !figureLive && tau >= 1 && this._filledScene !== info.index && bar < plan.figStart) {
      // La frase e' ferma: e' il momento di preparare la figura (il primo disegno di un globo
      // costa qualche fotogramma, e qui non si vede). Etichette e camera di questa prova si buttano.
      ctx.bar = 0;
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
      this._paintText(ctx, bar);
    }

    // Cosa va alla GPU: la tappa, oppure il volo verso di lei.
    const to = isText ? this.textBuf : this.target;
    if (tau < 1) this._fly(isText && figureLive ? this.target : this.snap, to, tau);
    else {
      this.shown.pos.set(to.pos);
      this.shown.col.set(to.col);
      this.shown.size.set(to.size);
    }
    this.attrPos.needsUpdate = true;
    this.attrCol.needsUpdate = true;
    this.attrSize.needsUpdate = true;

    // Quanto la frase e' in scena: accende l'ASCII delle lettere e lo spegne quando nasce la figura.
    const fromText = fl.from === 'text';
    this.textAlpha = isText ? (fromText ? 1 : smooth(tau * 2)) : fromText ? 1 - smooth((tau - 0.3) / 0.7) : 0;
    this.finalMat.uniforms.uText.value = this.textAlpha;

    // Camera: insegue con dolcezza l'obiettivo che la scena dichiara (per le frasi, quello di base).
    const k = 1 - Math.exp(-dt * (tau < 1 ? 2.6 : 1.8));
    this.camPos.x += (ctx.cam.x - this.camPos.x) * k;
    this.camPos.y += (ctx.cam.y - this.camPos.y) * k;
    this.camPos.z += (ctx.cam.z - this.camPos.z) * k;
    this.camLook.x += (ctx.cam.lx - this.camLook.x) * k;
    this.camLook.y += (ctx.cam.ly - this.camLook.y) * k;
    this.camLook.z += (ctx.cam.lz - this.camLook.z) * k;
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.camera.updateMatrixWorld();

    this._render(tau < 1 ? 0.9 : isText ? 0.72 : ctx.trail, rhythm, dt);

    // Etichette e contatore appartengono alla figura: entrano e escono con lei.
    const vis = isText ? (figureLive ? 1 - smooth(tau * 2.5) : 0) : fromText ? smooth((tau - 0.5) * 2) : 1;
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
      for (const sc of SCENES) for (const t of sc.texts()) textPoints(t.lines, t.red || [], N);
    });
  }

  // Comincia il volo verso una tappa: decide lo stile e il turno di partenza di ogni punto.
  _beginFlight(stage, bar, sceneIdx) {
    const fl = this._flight;
    const from = this._stageKind;
    fl.t0 = bar;
    fl.fly = stage.fly;
    fl.from = from;
    fl.easeOut = false;
    const sceneStyle = FLIGHTS[SCENES[sceneIdx].style] || FLIGHTS.random;
    const { delay, r1, r2 } = this;

    if (stage.kind === 'text') {
      // Verso una frase. L'apertura si compone parola per parola; il finale raccoglie la figura
      // col suo stile; da frase a frase (il titolo) i punti si rimescolano.
      const words = stage.first || from === null;
      fl.style = words ? FLIGHTS.words : from === 'figure' ? sceneStyle : FLIGHTS.random;
      this._setText(stage.text);
      this.currentSource = stage.text.source || null;   // la fonte di questa frase, se ne ha una sua
      const T = this._text;
      if (words) {
        // Il volo dura 6 quarti: ogni parola viaggia per 2 e atterra su un colpo di cassa.
        const beats = stage.fly * 4;
        const travel = beats * fl.style.f;
        const step = Math.min(1, (beats - travel) / Math.max(1, T.words - 1));
        for (let w = 0; w < T.words; w++) this.landAt[w] = bar + (w * step + travel) / 4;
        for (let i = 0; i < N; i++) delay[i] = Math.max(0, T.word[i] * step - 0.45 * r1[i]) / (beats - travel);
        fl.easeOut = true;
      } else {
        for (let w = 0; w < T.words; w++) this.landAt[w] = bar + stage.fly;
        for (let i = 0; i < N; i++) delay[i] = fl.style.order(T.nx[i], T.ny[i], r1[i], r2[i]);
      }
    } else {
      // Verso la figura: la frase si disfa col suo stile; senza frasi, figura → figura.
      const T = from === 'text' ? this._text : null;
      fl.style = T ? sceneStyle : FLIGHTS.random;
      if (T) for (let i = 0; i < N; i++) delay[i] = fl.style.order(T.nx[i], T.ny[i], r1[i], r2[i]);
      else for (let i = 0; i < N; i++) delay[i] = r1[i];
    }
  }

  // Dispone i punti sulla frase. Le posizioni restano ferme; la luce la da' _paintText.
  _setText(text) {
    const T = textPoints(text.lines, text.red || [], N);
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
    }
  }

  // La luce della frase: un'onda diagonale la percorre (e i caratteri cambiano con lei),
  // la cassa la fa battere, ogni parola lampeggia quando atterra.
  _paintText(ctx, bar) {
    const T = this._text;
    if (!T) return;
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
      const b = T.gain * wave[band[i]] * (beat + 1.4 * flash[T.word[i]]);
      const j = i * 3;
      if (T.red[i]) { P.col[j] = rr * b; P.col[j + 1] = rg * b; P.col[j + 2] = rb * b; }
      else { P.col[j] = wr * b; P.col[j + 1] = wg * b; P.col[j + 2] = wb * b; }
    }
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

    r.setRenderTarget(this.rtScene);
    r.clear();
    r.render(this.scene, this.camera);

    const prev = this.rtTrail[this._trailIdx];
    const next = this.rtTrail[1 - this._trailIdx];
    this.trailMat.uniforms.uCurrent.value = this.rtScene.texture;
    this.trailMat.uniforms.uPrev.value = prev.texture;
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
    u.uGlitch.value = this._glitch;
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
        text: l.text, align: l.align || 'center', alpha: Math.min(1, l.alpha), red: !!l.red,
      });
    }
  }
}
