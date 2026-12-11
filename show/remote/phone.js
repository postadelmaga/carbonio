// Il telecomando sul telefono: mostra dove si trova lo show e manda i comandi allo schermo.
// Lo stato arriva dallo schermo ogni due secondi; fra un arrivo e l'altro la battuta la si
// calcola qui, cosi' i quattro led battono a tempo anche sul telefono.

import { SCENES, SCENE_BARS, TOTAL_BARS } from '../js/data.js';
import { RemoteClient, apiBase, validCode } from '../js/remote.js';

const $ = (id) => document.getElementById(id);
const KEY = 'show-telecomando-telefono';

// ── Il codice: dal QR (dopo il #), oppure quello dell'ultima volta ──────────
let code = decodeURIComponent(location.hash.slice(1)).trim().toLowerCase();
if (!validCode(code)) {
  try { code = localStorage.getItem(KEY) || ''; } catch { code = ''; }
}

if (!validCode(code)) {
  $('gate').hidden = false;
  $('link').hidden = true;
  $('gate-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const typed = $('gate-code').value.trim().toLowerCase();
    if (!validCode(typed)) { $('gate-code').focus(); return; }
    location.hash = typed;
    location.reload();
  });
} else {
  try { localStorage.setItem(KEY, code); } catch { /* modalita' privata */ }
  // Il codice e' un segreto: via dalla barra dell'indirizzo, cosi' non finisce in uno screenshot.
  history.replaceState(null, '', location.pathname + location.search);
  run(code);
}

function run(roomCode) {
  $('deck').hidden = false;

  let st = null;              // ultimo stato arrivato dallo schermo
  const LINK_TEXT = {
    cerca: 'Cerco lo schermo…',
    ok: 'Collegato',
    muto: 'Lo schermo non risponde',
    codice: 'Show non trovato',
    rete: 'Senza rete',
  };

  const client = new RemoteClient({
    api: apiBase(),
    code: roomCode,
    onState: (next) => { st = settle(next); paint(); },
    onStatus: (s) => {
      $('link').dataset.status = s;
      $('link-text').textContent = LINK_TEXT[s];
      document.body.classList.toggle('is-off', s !== 'ok');
    },
  });

  // ── Tasti ────────────────────────────────────────────────────────────────
  // Si agisce quando il dito tocca, non quando si alza: sul tempo fa la differenza.
  function press(el, fn) {
    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      el.classList.add('hit');
      setTimeout(() => el.classList.remove('hit'), 130);
      navigator.vibrate?.(8);
      keepAwake();
      fn();
    });
    // la tastiera (e i lettori di schermo) arrivano di qui
    el.addEventListener('click', (e) => { if (e.detail === 0) fn(); });
  }

  // Manda il comando e intanto aggiorna la pagina: la conferma vera arriva dallo schermo un attimo dopo.
  // Nel frattempo puo' ancora arrivare uno stato partito PRIMA del comando: per poco piu' di un
  // secondo quello che ho appena cambiato vale piu' di quello che mi viene detto, altrimenti un
  // secondo tocco veloce partirebbe da un valore vecchio (pausa, pausa invece di pausa, play).
  const pending = new Map();   // chiave → { value, until }
  function send(c, v = 0, patch = null) {
    if (patch && st) {
      const until = performance.now() + 1200;
      for (const [k, value] of Object.entries(patch)) pending.set(k, { value, until });
      Object.assign(st, patch);
      paint();
    }
    client.send(c, v);
  }
  function settle(next) {
    const now = performance.now();
    for (const [k, p] of pending) {
      if (now > p.until || next[k] === p.value) pending.delete(k);
      else next[k] = p.value;
    }
    return next;
  }

  const sceneKeys = SCENES.map((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'k scene';
    b.append(String(i + 1));
    const name = document.createElement('small');
    name.textContent = s.name;
    b.append(name);
    $('scenes').append(b);
    press(b, () => send('scena', i, { on: true, i, bf: i * SCENE_BARS, t: client.serverNow() }));
    return b;
  });

  for (const el of document.querySelectorAll('[data-c]')) {
    press(el, () => send(el.dataset.c, Number(el.dataset.v) || 0));
  }
  const modeKeys = [...document.querySelectorAll('[data-mode]')];
  for (const el of modeKeys) press(el, () => send('resa', Number(el.dataset.mode), { resa: Number(el.dataset.mode) }));

  press($('b-start'), () => send('avvia', 0, { on: true }));
  press($('b-play'), () => {
    if (!st) return;
    // si ferma dov'e' adesso, non dov'era all'ultimo stato arrivato
    const here = barNow();
    send('play', st.play ? 0 : 1, { play: !st.play, on: true, bf: here, t: client.serverNow() });
  });
  press($('b-loop'), () => st && send('loop', st.loop ? 0 : 1, { loop: !st.loop }));
  press($('b-text'), () => st && send('scritte', st.scritte ? 0 : 1, { scritte: !st.scritte }));
  press($('b-black'), () => st && send('buio', st.buio ? 0 : 1, { buio: !st.buio }));
  press($('b-sync'), () => send('sync'));
  press($('b-bpm-m'), () => st && send('bpm', st.bpm - 1, { bpm: st.bpm - 1 }));
  press($('b-bpm-p'), () => st && send('bpm', st.bpm + 1, { bpm: st.bpm + 1 }));

  // Tap tempo: gli intervalli si misurano qui, sotto il dito, e allo schermo va solo il BPM.
  // Cosi' il ritardo della rete non entra nel conto.
  const taps = [];
  press($('b-tap'), () => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps.length = 0;
    taps.push(now);
    if (taps.length > 7) taps.shift();
    if (taps.length < 2) { $('tap-hint').textContent = 'ancora…'; return; }
    const avg = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
    if (avg <= 280 || avg >= 800) { $('tap-hint').textContent = 'fuori tempo'; return; }
    const bpm = Math.max(80, Math.min(200, Math.round(600000 / avg) / 10));
    $('tap-hint').textContent = `${bpm.toFixed(1).replace('.', ',')} BPM`;
    send('bpm', bpm, { bpm });
  });

  // ── Schermo acceso finche' la pagina e' aperta ───────────────────────────
  let wakeLock = null;
  async function keepAwake() {
    if (wakeLock || !navigator.wakeLock) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch { /* batteria scarica o permesso negato */ }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAwake(); });
  keepAwake();

  // ── Disegno ──────────────────────────────────────────────────────────────
  // Battuta di adesso: quella dell'ultimo stato piu' il tempo passato, sull'orologio comune.
  function barNow() {
    if (!st) return 0;
    let bf = st.bf;
    if (st.on && st.play) bf += Math.max(0, client.serverNow() - st.t) / 1000 * (st.bpm / 240);
    if (st.loop) {
      const start = st.i * SCENE_BARS;
      bf = start + (((bf - start) % SCENE_BARS) + SCENE_BARS) % SCENE_BARS;
    }
    return ((bf % TOTAL_BARS) + TOTAL_BARS) % TOTAL_BARS;
  }

  const set = (el, on) => { if (el.classList.contains('is-on') !== on) el.classList.toggle('is-on', on); };
  const text = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  const leds = [...$('leds').children];

  // Quello che cambia solo quando arriva uno stato.
  function paint() {
    if (!st) return;
    $('b-start').hidden = !!st.on;
    text($('b-play'), st.on && st.play ? '❚❚' : '▶');
    text($('now-bpm'), `${st.bpm.toFixed(1).replace('.', ',')} BPM`);
    text($('cell-name'), String(st.grana || '').toLowerCase());
    modeKeys.forEach((el, i) => set(el, i === st.resa));
    set($('b-loop'), !!st.loop);
    set($('b-text'), !!st.scritte);
    set($('b-black'), !!st.buio);
  }

  // Quello che si muove a tempo.
  function tick() {
    requestAnimationFrame(tick);
    if (!st) return;
    const bf = barNow();
    const idx = Math.min(SCENES.length - 1, Math.floor(bf / SCENE_BARS));
    const local = bf - idx * SCENE_BARS;
    text($('now-num'), String(idx + 1));
    text($('now-name'), SCENES[idx].name);
    text($('now-bar'), `battuta ${Math.floor(local) + 1}/${SCENE_BARS}`);
    $('now-fill').style.width = `${((local / SCENE_BARS) * 100).toFixed(1)}%`;
    const beat = Math.floor(bf * 4) % 4;
    const moving = st.on && st.play;
    leds.forEach((el, i) => set2(el, moving && i === beat));
    sceneKeys.forEach((el, i) => set(el, i === idx));
  }
  const set2 = (el, on) => { if (el.classList.contains('on') !== on) el.classList.toggle('on', on); };

  client.start();
  requestAnimationFrame(tick);
}
