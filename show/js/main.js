// Regia dello show: clock a 160 BPM, cambio scena, le poche scritte a tempo, comandi live.
// La figura la disegnano engine.js e scenes.js; qui si decide solo quando parla una didascalia.

import { SCENES, TOTAL_BARS, sceneAtBar, startBarOfScene, captionAt, tryFetchLiveNOAA } from './data.js';
import { RhythmClock, AudioReactivity } from './clock.js';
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
const atlas = new AtlasData();
const engine = new Engine($('stage'), { float8: params.get('float') === '0' });
engine.scenes = buildScenes(atlas);
// ?adapt=0 blocca la risoluzione (prove e riprese video).
if (params.get('adapt') === '0') engine.adaptive = false;

const modeParam = MODE_PARAM[(params.get('mode') || '').toLowerCase()];
if (modeParam) engine.cycleMode(modeParam);

const state = {
  started: false,
  loopScene: false,
  clean: params.get('clean') === '1',
  blackout: false,
  hudPinned: false,
  sceneIdx: initScene,
  captionKey: '',
  lastActivity: performance.now(),
};

if (initScene > 0) clock.seekBar(startBarOfScene(initScene));

// ── Didascalie ─────────────────────────────────────────────────────────────
// Entrano decifrandosi per un terzo di secondo, restano qualche battuta, svaniscono.
const SCRAMBLE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+/=';
const decode = { el: null, text: '', startedAt: 0, dur: 340 };

function showText(el, text) {
  decode.el = el;
  decode.text = text;
  decode.startedAt = performance.now();
}

function stepDecode(now) {
  const { el, text, startedAt, dur } = decode;
  if (!el) return;
  const k = Math.min(1, (now - startedAt) / dur);
  if (k >= 1) { el.textContent = text; decode.el = null; return; }
  const locked = Math.floor(k * text.length);
  let out = text.slice(0, locked);
  for (let i = locked; i < text.length; i++) {
    out += text[i] === ' ' ? ' ' : SCRAMBLE[(i * 7 + Math.floor(now / 28)) % SCRAMBLE.length];
  }
  el.textContent = out;
}

function updateCaption(info) {
  const cap = captionAt(info.scene, info.localBar);
  const key = cap ? `${info.index}:${cap.idx}` : '';
  if (key === state.captionKey) return;
  state.captionKey = key;
  const isTitle = !!cap?.title;
  $('caption').classList.toggle('is-on', !!cap && !isTitle);
  $('title').classList.toggle('is-on', isTitle);
  if (!cap) return;
  const src = cap.source || info.scene.source;
  if (isTitle) {
    showText($('title-text'), cap.text);
    $('title-src').textContent = src;
  } else {
    showText($('cap-text'), cap.text);
    $('cap-src').textContent = src;
  }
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
    labelPool.push({ el, text: '', red: false });
  }
  for (let i = 0; i < labelPool.length; i++) {
    const slot = labelPool[i];
    const l = list[i];
    if (!l) { slot.el.style.opacity = '0'; continue; }
    if (slot.text !== l.text) { slot.el.textContent = l.text; slot.text = l.text; }
    if (slot.red !== l.red) { slot.el.classList.toggle('is-red', l.red); slot.red = l.red; }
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

function jumpToScene(idx) {
  const n = SCENES.length;
  clock.seekBar(startBarOfScene(((idx % n) + n) % n));
}

function startShow(withFullscreen = false) {
  state.started = true;
  $('splash').classList.add('is-hidden');
  document.body.classList.remove('waiting');
  clock.playing = true;
  syncHud();
  if (withFullscreen) document.documentElement.requestFullscreen?.().catch(() => {});
}

async function toggleMic() {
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
  document.body.classList.toggle('clean', state.clean);
  $('blackout').hidden = !state.blackout;
}

function pokeHud() {
  state.lastActivity = performance.now();
  $('hud').classList.remove('is-hidden');
  document.body.classList.remove('cursor-hidden');
}

const ACTIONS = {
  play: () => { clock.playing = !clock.playing; },
  mode: () => { engine.cycleMode(); },
  cell: () => { engine.cycleCell(); },
  glitch: () => { engine.triggerGlitch(1.0); },
  loop: () => { state.loopScene = !state.loopScene; },
  clean: () => { state.clean = !state.clean; },
  black: () => { state.blackout = !state.blackout; },
  fs: toggleFullscreen,
  tap: () => { clock.tap(); },
  sync: () => { clock.resyncDownbeat(); engine.triggerGlitch(0.5); },
  nudgeM: () => { clock.nudge(-25); },
  nudgeP: () => { clock.nudge(25); },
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
  nudge: (v) => { clock.nudge(clampNum(v, -200, 200)); },
  resa: (v) => { engine.cycleMode(clampNum(v, 0, 2) | 0); },
  grana: () => { engine.cycleCell(); },
  glitch: () => { engine.triggerGlitch(1.0); },
  loop: (v) => { state.loopScene = !!v; },
  scritte: (v) => { state.clean = !v; },
  buio: (v) => { state.blackout = !!v; },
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
  }),
  onCommand: (cmd, age) => {
    REMOTE[cmd.c]?.(cmd.v, age);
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
  ['hud-mic', 'mic'], ['hud-help', 'help'], ['hud-remote', 'remote'],
]) $(id).addEventListener('click', () => run(name));
$('help-close').addEventListener('click', () => { $('help-modal').hidden = true; });
$('help-modal').addEventListener('click', (e) => { if (e.target === $('help-modal')) $('help-modal').hidden = true; });
$('remote-close').addEventListener('click', () => { $('remote-modal').hidden = true; });
$('remote-modal').addEventListener('click', (e) => { if (e.target === $('remote-modal')) $('remote-modal').hidden = true; });
$('remote-renew').addEventListener('click', () => { remote.renew(); renderRemote(); });

const KEYS = {
  a: 'mode', g: 'cell', x: 'glitch', l: 'loop', s: 'clean', b: 'black', f: 'fs',
  t: 'tap', r: 'sync', '[': 'nudgeM', ']': 'nudgeP', m: 'mic', '?': 'help', q: 'remote',
};

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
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

// Aggiorna il valore di Mauna Loa se la rete risponde; le didascalie lo leggono a ogni cambio.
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

window.__show = { clock, audio, atlas, engine, state, remote, jumpToScene, startShow, SCENES, TOTAL_BARS };

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.08, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;

  // Dietro la schermata di avvio lo show scorre lento, come anteprima.
  const rhythm = clock.step(state.started ? dt : dt * 0.45);
  let info = sceneAtBar(rhythm.barFloat);
  if (state.started && state.loopScene && info.index !== state.sceneIdx) {
    clock.seekBar(startBarOfScene(state.sceneIdx));
    info = sceneAtBar(clock.barFloat);
  }
  if (info.index !== state.sceneIdx) {
    state.sceneIdx = info.index;
    state.captionKey = '';
  }

  const audioFrame = audio.sample(rhythm);
  engine.update(dt, info, rhythm, audioFrame);

  updateCaption(info);
  stepDecode(now);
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
    const sig = `${state.started}${clock.playing}${info.index}${clock.bpm}${engine.mode}${engine.cellName}${state.loopScene}${state.clean}${state.blackout}`;
    if (sig !== lastSig) { lastSig = sig; remote.touch(); }
  }

  if (state.started && !state.hudPinned && $('help-modal').hidden && $('remote-modal').hidden && now - state.lastActivity > 2200) {
    $('hud').classList.add('is-hidden');
    document.body.classList.add('cursor-hidden');
  }
}

requestAnimationFrame(frame);
