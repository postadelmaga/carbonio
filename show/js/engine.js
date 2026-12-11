// Motore di resa dello show: un solo sistema di N punti luce che ogni scena dispone
// come vuole (curva, spirale, globo, flusso, colonne, griglia). Al cambio di scena i punti
// volano dalla forma vecchia alla nuova: lo show e' una sola materia che cambia figura.
//
// Catena: punti additivi → persistenza (scie) → alone a 1/4 e 1/8 → composizione
// (LUCE / LED / ASCII). Le scritte non passano di qui: sono DOM, poche e piccole.

import * as THREE from '../vendor/three.module.min.js';
import { POINT_VERT, POINT_FRAG, QUAD_VERT, TRAIL_FRAG, BLUR_FRAG, DOWN_FRAG, FINAL_FRAG } from './shaders.js';

export const N = 40000;
export const FOV = 35;
export const TRANSITION_BARS = 1.5;

const MODES = ['LUCE', 'LED', 'ASCII'];
const CELLS = [{ name: 'FINE', px: 7 }, { name: 'MEDIA', px: 11 }, { name: 'GROSSA', px: 17 }];
const ASCII_RAMP = ' .:-~+*=#%&@';
const MAX_PIXEL_RATIO = 1.5;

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
    this._hasSnap = false;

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
    ctx.bar = info.localBar;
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

    const changed = info.index !== this._sceneIdx || info.localBar < this._lastBar - 0.5;
    if (changed) {
      if (this._sceneIdx >= 0) {
        this.snap.pos.set(this.shown.pos);
        this.snap.col.set(this.shown.col);
        this.snap.size.set(this.shown.size);
        this._hasSnap = true;
      }
      this._sceneIdx = info.index;
    }
    ctx.fresh = changed;
    this._lastBar = info.localBar;

    const sc = this.scenes[info.index];
    if (sc) sc.fill(ctx);

    const tau = info.localBar / TRANSITION_BARS;
    if (this._hasSnap && tau < 1) this._blend(tau);
    else {
      this.shown.pos.set(this.target.pos);
      this.shown.col.set(this.target.col);
      this.shown.size.set(this.target.size);
    }
    this.attrPos.needsUpdate = true;
    this.attrCol.needsUpdate = true;
    this.attrSize.needsUpdate = true;

    // Camera: insegue con dolcezza l'obiettivo che la scena dichiara.
    const k = 1 - Math.exp(-dt * 1.8);
    this.camPos.x += (ctx.cam.x - this.camPos.x) * k;
    this.camPos.y += (ctx.cam.y - this.camPos.y) * k;
    this.camPos.z += (ctx.cam.z - this.camPos.z) * k;
    this.camLook.x += (ctx.cam.lx - this.camLook.x) * k;
    this.camLook.y += (ctx.cam.ly - this.camLook.y) * k;
    this.camLook.z += (ctx.cam.lz - this.camLook.z) * k;
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.camera.updateMatrixWorld();

    this._render(tau < 1 && this._hasSnap ? Math.max(ctx.trail, 0.9) : ctx.trail, rhythm, dt);
    this._projectLabels(ctx.labels);
    this.readout = ctx.readout;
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

  // Volo dalla forma vecchia alla nuova: ogni punto parte con un suo ritardo e devia un poco.
  _blend(tau) {
    const { snap, target, shown, r1, swirl } = this;
    for (let i = 0; i < N; i++) {
      let k = (tau - r1[i] * 0.45) / 0.55;
      k = k < 0 ? 0 : k > 1 ? 1 : k;
      k = k * k * (3 - 2 * k);
      const arc = k * (1 - k) * 2.2;
      const j = i * 3;
      shown.pos[j] = snap.pos[j] + (target.pos[j] - snap.pos[j]) * k + swirl[j] * arc;
      shown.pos[j + 1] = snap.pos[j + 1] + (target.pos[j + 1] - snap.pos[j + 1]) * k + swirl[j + 1] * arc;
      shown.pos[j + 2] = snap.pos[j + 2] + (target.pos[j + 2] - snap.pos[j + 2]) * k + swirl[j + 2] * arc;
      shown.col[j] = snap.col[j] + (target.col[j] - snap.col[j]) * k;
      shown.col[j + 1] = snap.col[j + 1] + (target.col[j + 1] - snap.col[j + 1]) * k;
      shown.col[j + 2] = snap.col[j + 2] + (target.col[j + 2] - snap.col[j + 2]) * k;
      // Un punto spento vola comunque: prende la misura dell'altro capo, cosi' non appare dal nulla.
      const s0 = snap.size[i];
      const s1 = target.size[i];
      shown.size[i] = s0 + (s1 - s0) * k;
      if (s0 <= 0) { shown.col[j] = target.col[j] * k; shown.col[j + 1] = target.col[j + 1] * k; shown.col[j + 2] = target.col[j + 2] * k; }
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
