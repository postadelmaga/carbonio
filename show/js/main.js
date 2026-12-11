// Regia dello show: clock a 160 BPM, cambio scena, comandi live, telecomando.
// Figure e frasi le disegna engine.js con i punti luce; qui restano solo il contatore, le
// etichette e la riga della fonte, piccole.

import { SCENES, TOTAL_BARS, sceneAtBar, startBarOfScene, tryFetchLiveNOAA, wrapMessage } from './data.js';
import { RhythmClock, AudioReactivity, BeatFollower } from './clock.js';
import { STYLES, SOSPESO } from './ritmo.js';
import { AtlasData } from './atlas-data.js';
import { Engine } from './engine.js';
import { buildScenes } from './scenes.js';
import { RemoteHost, apiBase, qrSvg } from './remote.js';

const $ = (id) => document.getElementById(id);

const params = new URLSearchParams(location.search);
const initBpm = Number(params.get('bpm')) || 160;
const initScene = Math.max(1, Math.min(SCENES.length, Number(params.get('scene') || params.get('act')) || 1)) - 1;
const autoStart = params.get('autostart') === '1' || params.get('auto') === '1';
const MODE_PARAM = { luce: 0, led: 1, ascii: 2 };

const clock = new RhythmClock(initBpm);
const audio = new AudioReactivity();
const follower = new BeatFollower();
const atlas = new AtlasData();
const engine = new Engine($('stage'), { float8: params.get('float') === '0' });
engine.scenes = buildScenes(atlas);
// ?adapt=0 blocca la risoluzione (prove e riprese video).
if (params.get('adapt') === '0') engine.adaptive = false;
engine.prepareTexts();

const modeParam = MODE_PARAM[(params.get('mode') || '').toLowerCase()];
if (modeParam) engine.cycleMode(modeParam);

const state = {
  started: false,
  loopScene: false,
  clean: params.get('clean') === '1',
  blackout: false,
  hudPinned: false,
  sceneIdx: initScene,
  lastActivity: performance.now(),
};

if (initScene > 0) clock.seekBar(startBarOfScene(initScene));

// ── Regia avanzata (dal telecomando) ───────────────────────────────────────
// Fader, velocita', pad da tenere premuti. I fader vanno da 0 a 100 come sul telefono.
// motion: quanto si muovono le figure (camera, stacchi, batteria); a 0 tornano ferme.
const FX_DEFAULT = { master: 100, trail: 50, noise: 0, pump: 0, rate: 1, mirror: 0, motion: 100 };
const fx = { ...FX_DEFAULT, strobe: 0, freeze: 0, roll: 0, charge: 0 };   // gli ultimi quattro: ora (ms) fino a cui valgono, 0 = spenti
// ?moto=0 parte con le figure ferme (tasto D, o il fader «Movimento» del telefono) · ?ritmo=half sceglie lo stile
if (params.get('moto') === '0') fx.motion = 0;
{
  const want = STYLES.findIndex((st) => st.id === (params.get('ritmo') || '').toLowerCase());
  if (want >= 0) engine.style = want;
}
let mirrored = false;
let rollLen = 0;          // lunghezza del loop di battuta in corso, in battute
let rollStart = 0;
const HOLD_MS = 8000;     // un pad tenuto premuto si rilascia da solo se il «lascia» non arriva
function applyFx() {
  const now = performance.now();
  for (const k of ['strobe', 'freeze', 'roll', 'charge']) if (fx[k] && now > fx[k]) fx[k] = 0;
  const e = engine.fx;
  e.master = fx.master / 100;
  e.trail = (fx.trail - 50) / 50;
  e.noise = fx.noise / 100;
  e.pump = fx.pump / 100;
  e.mirror = fx.mirror;
  e.strobe = !!fx.strobe;
  engine.motion = fx.motion / 100;
  engine.carica = !!fx.charge;       // la rullata dura finche' il pad e' premuto; al rilascio il colpo
  // Allo specchio le etichette della figura finirebbero nel posto sbagliato: si tolgono.
  if (mirrored !== fx.mirror > 0) { mirrored = fx.mirror > 0; document.body.classList.toggle('fx-mirror', mirrored); }
}
function resetFx() {
  Object.assign(fx, FX_DEFAULT, { strobe: 0, freeze: 0, roll: 0, charge: 0 });
}

// ── Fonte ──────────────────────────────────────────────────────────────────
// Mentre i punti compongono una frase, in basso resta una riga piccola: da dove viene il dato.
let sourceKey = '';
function updateSource(info) {
  // (una frase puo' avere una fonte sua, o nessuna: il conto alla rovescia, i saluti)
  const text = engine.currentSource ?? info.scene.source;
  const on = engine.textAlpha > 0.5 && !!text;
  const key = on ? text : '';
  if (key === sourceKey) return;
  sourceKey = key;
  $('caption').classList.toggle('is-on', on);
  if (on) $('cap-src').textContent = text;
}

// ── Etichette ancorate alla figura (nodi riusati, niente innerHTML a ogni fotogramma) ──
const labelHost = $('labels');
const labelPool = [];
const ANCHOR = { left: '0', center: '-50%', right: '-100%' };

function renderLabels(list) {
  while (labelPool.length < list.length) {
    const el = document.createElement('span');
    el.className = 'lbl';
    labelHost.appendChild(el);
    labelPool.push({ el, text: '', red: false, big: false });
  }
  for (let i = 0; i < labelPool.length; i++) {
    const slot = labelPool[i];
    const l = list[i];
    if (!l) { slot.el.style.opacity = '0'; continue; }
    if (slot.text !== l.text) { slot.el.textContent = l.text; slot.text = l.text; }
    if (slot.red !== l.red) { slot.el.classList.toggle('is-red', l.red); slot.red = l.red; }
    if (slot.big !== l.big) { slot.el.classList.toggle('is-big', l.big); slot.big = l.big; }
    slot.el.style.opacity = l.alpha.toFixed(2);
    slot.el.style.transform = `translate(${l.x.toFixed(1)}px, ${l.y.toFixed(1)}px) translate(${ANCHOR[l.align]}, -50%)`;
  }
}

// ── Regia ──────────────────────────────────────────────────────────────────
const sceneButtons = SCENES.map((s, idx) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'hb';
  b.textContent = String(idx + 1);
  b.title = `${s.name} (tasto ${idx + 1})`;
  b.addEventListener('click', () => jumpToScene(idx));
  $('hud-scenes').appendChild(b);
  return b;
});
const beatLeds = [...$('beat-leds').querySelectorAll('i')];

// Il giro dello show in cui si e' (a ogni giro le frasi d'apertura cambiano): un salto di scena ci resta.
const lapBase = () => Math.floor(clock.barFloat / TOTAL_BARS) * TOTAL_BARS;

function jumpToScene(idx) {
  const n = SCENES.length;
  clock.seekBar(lapBase() + startBarOfScene(((idx % n) + n) % n));
}

// Tasto MAYDAY: interferenza e messaggio lampo.
const mayday = () => engine.mayday(240 / clock.bpm);

// ── Titoli di coda ─────────────────────────────────────────────────────────
// Il «cast» sono i dati: ogni scena con la sua fonte, in ordine di apparizione.
(() => {
  const roll = $('credits-roll');
  const add = (tag, text, cls) => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (cls) el.className = cls;
    roll.appendChild(el);
    return el;
  };
  add('h4', 'MAYDAY');
  add('p', 'un corto di luce sui dati del clima');
  add('p', 'in ordine di apparizione');
  const dl = add('dl', '');
  for (const s of SCENES) {
    const dt = document.createElement('dt');
    dt.textContent = s.name;
    const dd = document.createElement('dd');
    dd.textContent = s.source;
    dl.append(dt, dd);
  }
  add('p', 'Nessun dato è stato inventato per questo film.', 'last');
  add('p', 'co2-info.duckdns.org');
})();
let rollOn = false;
function updateCredits() {
  const on = engine.roll >= 0;
  if (on !== rollOn) { rollOn = on; $('credits').classList.toggle('is-on', on); }
  if (!on) return;
  const roll = $('credits-roll');
  const h = window.innerHeight;
  // entra dal basso ed esce dall'alto nel tempo della tappa
  const y = h - engine.roll * (h + roll.offsetHeight);
  roll.style.transform = `translate(-50%, ${y.toFixed(1)}px)`;
}

// ── Mirino: registrazione, scena, tempo; e il segno di cambio rullo ────────
let recText = '';
let cueOn = false;
function updateFilm(info, rhythm) {
  const bar = ((rhythm.barFloat % TOTAL_BARS) + TOTAL_BARS) % TOTAL_BARS;
  const secs = bar * (240 / clock.bpm);
  const two = (v) => String(Math.floor(v)).padStart(2, '0');
  const text = `REC  ${info.index + 1}/${SCENES.length}  ${two(secs / 60)}:${two(secs % 60)}:${two((secs % 1) * 24)}`;
  if (text !== recText) { recText = text; $('rec-text').textContent = text; }
  $('rec-dot').classList.toggle('on', clock.playing && rhythm.barBeat % 2 === 0);
  // due segni, come sui rulli veri: uno due battute prima del cambio, uno a mezza battuta
  const left = info.bars - info.localBar;
  const cue = clock.playing && ((left <= 2 && left > 1.85) || (left <= 0.5 && left > 0.35));
  if (cue !== cueOn) { cueOn = cue; $('cue').classList.toggle('on', cue); }
}

function startShow(withFullscreen = false) {
  // Dietro la schermata d'avvio lo show gira gia': al via si riparte dall'inizio della scena,
  // e dal buio: la prima cosa che il pubblico vede e' la frase che si compone.
  if (!state.started) {
    clock.seekBar(lapBase() + startBarOfScene(sceneAtBar(clock.barFloat).index));
    engine.blank();
  }
  state.started = true;
  $('splash').classList.add('is-hidden');
  document.body.classList.remove('waiting');
  clock.playing = true;
  syncHud();
  if (withFullscreen) document.documentElement.requestFullscreen?.().catch(() => {});
}

async function toggleMic() {
  follower.reset();
  if (audio.active) audio.stop();
  else if (!(await audio.start()) && audio.error) {
    $('load-status').textContent = `Microfono: ${audio.error}. Lo show segue il clock.`;
  }
  syncHud();
}

function toggleFullscreen() {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
  else document.exitFullscreen?.().catch(() => {});
}

function syncHud() {
  $('hud-play').textContent = clock.playing ? '❚❚' : '▶';
  $('hud-mode').textContent = engine.modeName;
  $('hud-cell').textContent = engine.cellName;
  $('hud-loop').classList.toggle('is-on', state.loopScene);
  $('hud-clean').classList.toggle('is-on', !state.clean);
  $('hud-black').classList.toggle('is-on', state.blackout);
  $('hud-mic').classList.toggle('is-on', audio.active);
  $('btn-start-mic').classList.toggle('is-on', audio.active);
  $('hud-bpm').textContent = clock.bpm.toFixed(1);
  $('hud-style').textContent = STYLES[engine.style].name;
  document.body.classList.toggle('clean', state.clean);
  $('blackout').hidden = !state.blackout;
}

function pokeHud() {
  state.lastActivity = performance.now();
  $('hud').classList.remove('is-hidden');
  document.body.classList.remove('cursor-hidden');
}

// Lo spostamento fine della fase. Col microfono acceso sposta anche il punto a cui il clock si
// aggancia, altrimenti l'aggancio lo riporterebbe indietro.
function nudge(ms) {
  clock.nudge(ms);
  if (audio.active) follower.lagMs += ms;
}

const ACTIONS = {
  play: () => { clock.playing = !clock.playing; },
  mode: () => { engine.cycleMode(); },
  cell: () => { engine.cycleCell(); },
  glitch: mayday,
  loop: () => { state.loopScene = !state.loopScene; },
  clean: () => { state.clean = !state.clean; },
  black: () => { state.blackout = !state.blackout; },
  fs: toggleFullscreen,
  fxReset: resetFx,
  motion: () => { fx.motion = fx.motion > 50 ? 0 : 100; engine.triggerGlitch(0.3); },
  style: () => { engine.style = (engine.style + 1) % STYLES.length; },
  tap: () => { clock.tap(); },
  sync: () => { clock.resyncDownbeat(); engine.triggerGlitch(0.5); },
  nudgeM: () => { nudge(-25); },
  nudgeP: () => { nudge(25); },
  mic: toggleMic,
  help: () => { $('help-modal').hidden = !$('help-modal').hidden; },
  remote: () => { $('remote-modal').hidden = !$('remote-modal').hidden; },
};
const run = (name) => { Promise.resolve(ACTIONS[name]()).then(syncHud); };

// ── Telecomando ────────────────────────────────────────────────────────────
// Un telefono che ha inquadrato il QR manda comandi; qui diventano le stesse azioni dei tasti.
// I comandi dicono lo stato voluto («buio: si'»), non «cambia»: se uno arriva due volte non fa danni.
const clampNum = (v, a, b) => Math.max(a, Math.min(b, Number(v) || 0));
const REMOTE = {
  avvia: () => { if (!state.started) startShow(false); },
  play: (v) => { if (!state.started) startShow(false); clock.playing = !!v; },
  scena: (v) => { if (!state.started) startShow(false); jumpToScene(clampNum(v, 0, SCENES.length - 1) | 0); },
  passo: (v) => { jumpToScene(state.sceneIdx + (v > 0 ? 1 : -1)); },
  bpm: (v) => { clock.setBpm(clampNum(v, 80, 200)); },
  // L'uno della battuta era sotto il dito `age` millisecondi fa: si aggancia e si recupera il viaggio.
  sync: (v, age) => { clock.resyncDownbeat(); if (age < 1500) clock.nudge(age); engine.triggerGlitch(0.5); },
  nudge: (v) => { nudge(clampNum(v, -200, 200)); },
  resa: (v) => { engine.cycleMode(clampNum(v, 0, 2) | 0); },
  grana: () => { engine.cycleCell(); },
  glitch: mayday,      // sul telefono e' il tasto MAYDAY (il nome del comando e' rimasto quello)
  loop: (v) => { state.loopScene = !!v; },
  scritte: (v) => { state.clean = !v; },
  buio: (v) => { state.blackout = !!v; },
  // ── avanzate ──
  master: (v) => { fx.master = clampNum(v, 0, 100); },
  scia: (v) => { fx.trail = clampNum(v, 0, 100); },
  disturbo: (v) => { fx.noise = clampNum(v, 0, 100); },
  colpo: (v) => { fx.pump = clampNum(v, 0, 100); },
  tempo: (v) => { fx.rate = v === 0.5 || v === 2 ? v : 1; },
  specchio: (v) => { fx.mirror = clampNum(v, 0, 2) | 0; },
  // I pad: 1 = premuto, 0 = lasciato. Chi tiene premuto a lungo lo ripete, e la scadenza si sposta.
  strobo: (v) => { fx.strobe = v ? performance.now() + HOLD_MS : 0; },
  fermo: (v) => { fx.freeze = v ? performance.now() + HOLD_MS : 0; },
  // Loop di battuta: v e' la lunghezza in quarti (4 = una battuta, 2 = mezza, 1 = un quarto).
  rullo: (v) => {
    const len = v === 4 || v === 2 || v === 1 ? v / 4 : 0;
    if (!len) { fx.roll = 0; return; }
    if (!fx.roll || rollLen !== len) {
      rollLen = len;
      rollStart = Math.floor(clock.barFloat / len) * len;   // parte dall'inizio del tratto in cui siamo
    }
    fx.roll = performance.now() + HOLD_MS;
  },
  // ── batteria ──
  ritmo: (v) => { engine.style = clampNum(v, 0, STYLES.length - 1) | 0; },
  moto: (v) => { fx.motion = clampNum(v, 0, 100); },
  carica: (v) => { fx.charge = v ? performance.now() + HOLD_MS : 0; },
  testo: (v, age, cmd) => { engine.say(wrapMessage(cmd.s), 240 / clock.bpm); },
  reset: resetFx,
};

const remote = new RemoteHost({
  api: apiBase(),
  getState: (host) => ({
    on: state.started,
    i: state.sceneIdx,
    bf: Math.round((((clock.barFloat % TOTAL_BARS) + TOTAL_BARS) % TOTAL_BARS) * 1000) / 1000,
    t: Math.round(host.serverNow()),
    bpm: clock.bpm,
    play: clock.playing,
    resa: engine.mode,
    grana: engine.cellName,
    loop: state.loopScene,
    scritte: !state.clean,
    buio: state.blackout,
    // avanzate: fader, velocita' (0 se l'immagine e' ferma), specchio, pad accesi
    ms: fx.master, sc: fx.trail, di: fx.noise, co: fx.pump,
    tm: fx.rate, vel: fx.freeze ? 0 : fx.rate, sp: fx.mirror,
    pad: (fx.strobe ? 1 : 0) + (fx.freeze ? 2 : 0) + (fx.roll ? 4 : 0) + (fx.charge ? 8 : 0),
    // batteria: movimento, stile scelto, e se il microfono l'ha sospeso perche' la cassa non c'e'
    mo: fx.motion, rt: engine.style, au: engine.autoStyle >= 0 ? 1 : 0,
  }),
  onCommand: (cmd, age) => {
    REMOTE[cmd.c]?.(cmd.v, age, cmd);
    syncHud();
    remote.touch();
  },
  onStatus: renderRemote,
});

const REMOTE_TEXT = {
  off: 'Telecomando non disponibile: il servizio del sito non risponde.',
  attesa: 'In attesa del telefono.',
  telefono: 'Telefono collegato.',
};

function renderRemote() {
  const ok = remote.status !== 'off';
  const svg = ok ? qrSvg(remote.phoneUrl) : '';
  $('pair').hidden = !ok;
  $('pair-qr').innerHTML = svg;
  $('remote-qr').innerHTML = svg;
  $('remote-url').textContent = ok ? remote.phoneUrl.replace(/^https?:\/\//, '') : '';
  $('pair-status').textContent = REMOTE_TEXT[remote.status];
  $('remote-status').textContent = REMOTE_TEXT[remote.status];
  for (const id of ['pair-status', 'remote-status']) $(id).classList.toggle('is-on', remote.status === 'telefono');
  $('hud-remote').classList.toggle('is-on', remote.status === 'telefono');
  $('remote-renew').disabled = !ok;
}

window.addEventListener('mousemove', pokeHud, { passive: true });
window.addEventListener('pointerdown', pokeHud, { passive: true });

$('btn-start').addEventListener('click', () => startShow(true));
$('btn-start-win').addEventListener('click', () => startShow(false));
$('btn-start-mic').addEventListener('click', () => run('mic'));
for (const [id, name] of [
  ['hud-play', 'play'], ['hud-mode', 'mode'], ['hud-cell', 'cell'], ['hud-glitch', 'glitch'],
  ['hud-loop', 'loop'], ['hud-clean', 'clean'], ['hud-black', 'black'], ['hud-fs', 'fs'],
  ['hud-tap', 'tap'], ['hud-sync', 'sync'], ['hud-nudge-m', 'nudgeM'], ['hud-nudge-p', 'nudgeP'],
  ['hud-mic', 'mic'], ['hud-help', 'help'], ['hud-remote', 'remote'], ['hud-style', 'style'],
]) $(id).addEventListener('click', () => run(name));
$('help-close').addEventListener('click', () => { $('help-modal').hidden = true; });
$('help-modal').addEventListener('click', (e) => { if (e.target === $('help-modal')) $('help-modal').hidden = true; });
$('remote-close').addEventListener('click', () => { $('remote-modal').hidden = true; });
$('remote-modal').addEventListener('click', (e) => { if (e.target === $('remote-modal')) $('remote-modal').hidden = true; });
$('remote-renew').addEventListener('click', () => { remote.renew(); renderRemote(); });

const KEYS = {
  a: 'mode', g: 'cell', x: 'glitch', l: 'loop', s: 'clean', b: 'black', f: 'fs',
  t: 'tap', r: 'sync', '[': 'nudgeM', ']': 'nudgeP', m: 'mic', '?': 'help', q: 'remote',
  z: 'fxReset', d: 'motion', k: 'style',
};

// La carica si tiene premuta (tasto C): rullata finche' dura, colpo al rilascio.
window.addEventListener('keyup', (e) => { if (e.key.toLowerCase() === 'c') fx.charge = 0; });
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === 'c') { fx.charge = performance.now() + HOLD_MS; return; }
  if (k === ' ') {
    e.preventDefault();
    if (!state.started) startShow(false);
    else run('play');
  } else if (k >= '1' && k <= String(SCENES.length)) {
    if (!state.started) startShow(false);
    jumpToScene(Number(k) - 1);
  } else if (k === 'ArrowRight') jumpToScene(state.sceneIdx + 1);
  else if (k === 'ArrowLeft') jumpToScene(state.sceneIdx - 1);
  else if (k === '+' || k === '=') { clock.setBpm(clock.bpm + 1); syncHud(); }
  else if (k === '-' || k === '_') { clock.setBpm(clock.bpm - 1); syncHud(); }
  else if (k === 'h') {
    state.hudPinned = !state.hudPinned;
    $('hud').classList.toggle('is-hidden', !state.hudPinned);
  } else if (k === 'Escape') {
    $('help-modal').hidden = true;
    $('remote-modal').hidden = true;
    if (state.blackout) { state.blackout = false; syncHud(); }
  } else if (KEYS[k]) run(KEYS[k]);
});

// ── Dati ───────────────────────────────────────────────────────────────────
atlas
  .load((progress, label) => {
    $('load-fill').style.width = `${Math.round(progress * 100)}%`;
    if (progress < 1) $('load-status').textContent = `Copernicus: ${label}`;
  })
  .then(() => {
    const missing = [];
    if (!atlas.t2m.length) missing.push('aria');
    if (!atlas.sst.length) missing.push('mare');
    $('load-status').classList.toggle('is-warn', missing.length > 0);
    $('load-status').textContent = missing.length
      ? `Dati non raggiungibili (${missing.join(', ')}): le scene 3 e 4 restano senza mappa.`
      : `Pronto · ${atlas.t2m.length} mappe dell’aria, ${atlas.sst.length} del mare`;
  });

// Aggiorna il valore di Mauna Loa se la rete risponde; le frasi lo leggono a ogni cambio.
tryFetchLiveNOAA();

// ── Ciclo ──────────────────────────────────────────────────────────────────
let lastNow = performance.now();
let lastReadout = '';
let lastSig = '';
let frameNo = 0;
syncHud();
renderRemote();
remote.start();
if (autoStart) startShow(false);

window.__show = { clock, audio, follower, fx, atlas, engine, state, remote, jumpToScene, startShow, SCENES, TOTAL_BARS };

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.08, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;

  // Dietro la schermata di avvio lo show scorre lento, come anteprima.
  // Dal telecomando: l'immagine ferma (pad tenuto premuto) e la velocita' dimezzata o doppia.
  applyFx();
  let rhythm = clock.step(!state.started ? dt * 0.45 : fx.freeze ? 0 : dt * fx.rate);
  // Loop di battuta: arrivati in fondo al tratto si torna al suo inizio, finche' il pad e' premuto.
  if (fx.roll && state.started && rhythm.barFloat >= rollStart + rollLen) {
    clock.seekBar(rhythm.barFloat - rollLen);
    rhythm = clock.step(0);
    engine.hush = true;
    engine.triggerGlitch(0.35);
  }
  let info = sceneAtBar(rhythm.barFloat);
  if (state.started && state.loopScene && info.index !== state.sceneIdx) {
    clock.seekBar(lapBase() - (info.index < state.sceneIdx ? TOTAL_BARS : 0) + startBarOfScene(state.sceneIdx));
    info = sceneAtBar(clock.barFloat);
  }
  state.sceneIdx = info.index;

  const audioFrame = audio.sample(rhythm);
  // Col microfono acceso il clock resta agganciato alla cassa vera, e se la cassa sparisce lo
  // stile passa a «sospeso» finche' non rientra.
  if (audio.active && clock.playing && state.started) follower.update(clock, audioFrame.onset, audioFrame.energy, dt);
  engine.autoStyle = audio.active && follower.suspended ? SOSPESO : -1;
  engine.textOn = !state.clean;      // senza scritte (tasto S) le frasi saltano: figura → figura
  engine.update(dt, info, rhythm, audioFrame);

  updateSource(info);
  updateCredits();
  updateFilm(info, rhythm);
  renderLabels(engine.labels);
  if (engine.readout !== lastReadout) {
    lastReadout = engine.readout;
    $('readout').textContent = lastReadout;
  }

  const bar = ((rhythm.barFloat % TOTAL_BARS) + TOTAL_BARS) % TOTAL_BARS;
  $('progress-fill').style.width = `${((bar / TOTAL_BARS) * 100).toFixed(2)}%`;
  $('hud-bar').textContent = `${String(Math.floor(bar) + 1).padStart(3, '0')}/${TOTAL_BARS}`;
  $('mic-bar').style.width = `${Math.round(audioFrame.bass * 100)}%`;
  for (let i = 0; i < beatLeds.length; i++) beatLeds[i].classList.toggle('on', i === rhythm.barBeat);
  for (let i = 0; i < sceneButtons.length; i++) sceneButtons[i].classList.toggle('is-on', i === info.index);

  // Quello che cambia dalla tastiera il telefono lo deve sapere subito.
  if (++frameNo % 12 === 0) {
    const sig = `${state.started}${clock.playing}${info.index}${clock.bpm}${engine.mode}${engine.cellName}${state.loopScene}${state.clean}${state.blackout}`
      + `${fx.master}|${fx.trail}|${fx.noise}|${fx.pump}|${fx.rate}|${fx.mirror}|${!!fx.strobe}${!!fx.freeze}${!!fx.roll}`
      + `|${fx.motion}|${engine.style}|${engine.autoStyle}|${!!fx.charge}`;
    if (sig !== lastSig) { lastSig = sig; remote.touch(); syncHud(); }
  }

  if (state.started && !state.hudPinned && $('help-modal').hidden && $('remote-modal').hidden && now - state.lastActivity > 2200) {
    $('hud').classList.add('is-hidden');
    document.body.classList.add('cursor-hidden');
  }
}

requestAnimationFrame(frame);
