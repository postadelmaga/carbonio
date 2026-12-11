// Il telecomando sul telefono: mostra dove si trova lo show e manda i comandi allo schermo.
// Lo stato arriva dallo schermo ogni due secondi; fra un arrivo e l'altro la battuta la si
// calcola qui, cosi' i quattro led battono a tempo anche sul telefono.

import { SCENES, SCENE_START, TOTAL_BARS, sceneAtBar, wrapMessage } from '../js/data.js';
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
    press(b, () => send('scena', i, { on: true, i, bf: SCENE_START[i], t: client.serverNow() }));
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

  // ── Regia avanzata ───────────────────────────────────────────────────────
  // I comandi di questa sezione partono uno dopo l'altro, in fila: un «lascia» non puo' arrivare
  // allo schermo prima del suo «premi», e l'ultimo valore di un fader e' davvero l'ultimo.
  let queue = Promise.resolve();
  const sendInOrder = (c, v, s) => { queue = queue.then(() => client.send(c, v, s)).catch(() => {}); };

  const ADV_KEY = 'show-telecomando-avanzate';
  const openAdv = (on) => {
    $('adv').hidden = !on;
    $('b-adv').setAttribute('aria-expanded', String(on));
    try { localStorage.setItem(ADV_KEY, on ? '1' : ''); } catch { /* modalita' privata */ }
  };
  press($('b-adv'), () => openAdv($('adv').hidden));
  try { if (localStorage.getItem(ADV_KEY)) openAdv(true); } catch { /* pazienza */ }

  // Fader: il dito sulla riga decide il valore (0..100). Allo schermo ne arrivano al massimo
  // dieci al secondo, e sempre l'ultimo.
  const faders = [...document.querySelectorAll('.fader')].map((el) => {
    const f = { el, c: el.dataset.fx, key: el.dataset.k, def: Number(el.dataset.def), value: -1, drag: false, timer: null, lastTap: 0 };
    const fill = el.querySelector('i');
    const val = el.querySelector('.f-val');
    f.show = (v) => {
      v = Math.round(Math.max(0, Math.min(100, v)));
      if (v === f.value) return;
      f.value = v;
      fill.style.width = `${v}%`;
      val.textContent = String(v);
      el.setAttribute('aria-valuenow', String(v));
    };
    const push = () => { f.timer = null; sendInOrder(f.c, f.value); };
    f.set = (v) => {
      f.show(v);
      if (st) { st[f.key] = f.value; pending.set(f.key, { value: f.value, until: performance.now() + 1500 }); }
      if (!f.timer) f.timer = setTimeout(push, 100);
    };
    const at = (e) => { const r = el.getBoundingClientRect(); return ((e.clientX - r.left - 8) / (r.width - 16)) * 100; };
    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.preventDefault();
      el.setPointerCapture?.(e.pointerId);
      keepAwake();
      const now = performance.now();
      if (now - f.lastTap < 320) { f.lastTap = 0; f.set(f.def); navigator.vibrate?.(12); return; }   // due tocchi: valore di partenza
      f.lastTap = now;
      f.drag = true;
      el.classList.add('is-drag');
      f.set(at(e));
    });
    el.addEventListener('pointermove', (e) => { if (f.drag) f.set(at(e)); });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      el.addEventListener(ev, () => { f.drag = false; el.classList.remove('is-drag'); });
    }
    el.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
      if (d) { e.preventDefault(); f.set(f.value + d); }
    });
    f.show(f.def);
    return f;
  });

  // Velocita' dello show rispetto al BPM, e specchio (no → sinistra/destra → a quattro).
  const rateKeys = [...document.querySelectorAll('[data-rate]')];
  for (const el of rateKeys) press(el, () => send('tempo', Number(el.dataset.rate), { tm: Number(el.dataset.rate), vel: Number(el.dataset.rate), bf: barNow(), t: client.serverNow() }));
  // Lo stile della batteria: il disegno di cassa, rullante e charleston che muove le figure.
  const styleKeys = [...document.querySelectorAll('[data-style]')];
  for (const el of styleKeys) press(el, () => send('ritmo', Number(el.dataset.style), { rt: Number(el.dataset.style) }));
  const MIRROR = ['no', 'sinistra ↔ destra', 'a quattro'];
  press($('b-mirror'), () => { if (!st) return; const sp = (((st.sp | 0) + 1) % 3); send('specchio', sp, { sp }); });

  // Pad: valgono finche' il dito resta giu'. Chi tiene premuto a lungo lo ripete ogni tre secondi,
  // perche' lo schermo rilascia da solo un pad di cui non sente piu' parlare.
  const pads = [...document.querySelectorAll('[data-hold]')].map((el) => {
    const p = { el, bit: Number(el.dataset.bit), held: false, timer: null };
    const c = el.dataset.hold;
    const v = Number(el.dataset.v);
    const down = (e) => {
      if (e.button || p.held) return;
      e.preventDefault();
      el.setPointerCapture?.(e.pointerId);
      p.held = true;
      el.classList.add('is-on');
      navigator.vibrate?.(8);
      keepAwake();
      sendInOrder(c, v);
      p.timer = setInterval(() => sendInOrder(c, v), 3000);
    };
    const up = () => {
      if (!p.held) return;
      p.held = false;
      clearInterval(p.timer);
      el.classList.remove('is-on');
      sendInOrder(c, 0);
    };
    el.addEventListener('pointerdown', down);
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());   // il tocco lungo non apre menu
    document.addEventListener('visibilitychange', () => { if (document.hidden) up(); });
    return p;
  });

  // Messaggio: sotto il campo si vede come andra' a capo sullo schermo.
  const preview = () => {
    const lines = wrapMessage($('msg-text').value);
    $('msg-preview').classList.remove('is-sent');
    $('msg-preview').textContent = lines.join('\n');
    return lines;
  };
  $('msg-text').addEventListener('input', preview);
  $('msg-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const lines = preview();
    if (!lines.length) return;
    sendInOrder('testo', 0, lines.join('/'));
    $('msg-preview').classList.add('is-sent');
    navigator.vibrate?.(12);
    $('msg-text').select();
  });

  press($('b-reset'), () => {
    for (const f of faders) { clearTimeout(f.timer); f.timer = null; f.show(f.def); }
    send('reset', 0, { ms: 100, sc: 50, di: 0, co: 0, mo: 100, tm: 1, vel: 1, sp: 0, pad: 0 });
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
    // (vel: la velocita' scelta nelle avanzate, 0 se l'immagine e' ferma; un vecchio schermo non la manda)
    if (st.on && st.play) bf += Math.max(0, client.serverNow() - st.t) / 1000 * (st.bpm / 240) * (st.vel ?? 1);
    if (st.loop) {
      const start = SCENE_START[st.i];
      const len = SCENE_START[st.i + 1] - start;
      bf = start + (((bf - start) % len) + len) % len;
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
    // avanzate
    for (const f of faders) if (!f.drag && !f.timer) f.show(st[f.key] ?? f.def);
    rateKeys.forEach((el) => set(el, Number(el.dataset.rate) === (st.tm ?? 1)));
    // lo stile scelto; se il microfono non sente piu' la cassa lo show e' passato da solo a «sospeso»
    styleKeys.forEach((el) => {
      const i = Number(el.dataset.style);
      set(el, i === (st.rt | 0));
      el.classList.toggle('is-auto', !!st.au && i === 4 && (st.rt | 0) !== 4);
    });
    text($('style-auto'), st.au && (st.rt | 0) !== 4 ? 'ora: il microfono non sente cassa' : 'senza cassa');
    set($('b-mirror'), !!st.sp);
    text($('mirror-name'), MIRROR[st.sp | 0] || MIRROR[0]);
    // un pad acceso sullo schermo ma non sotto questo dito (un altro telefono, o un «lascia» perso)
    for (const p of pads) if (!p.held) set(p.el, p.el.dataset.hold !== 'rullo' && !!((st.pad | 0) & p.bit));
  }

  // Quello che si muove a tempo.
  function tick() {
    requestAnimationFrame(tick);
    if (!st) return;
    const bf = barNow();
    const { index: idx, localBar: local, bars } = sceneAtBar(bf);
    text($('now-num'), String(idx + 1));
    text($('now-name'), SCENES[idx].name);
    text($('now-bar'), `battuta ${Math.floor(local) + 1}/${bars}`);
    $('now-fill').style.width = `${((local / bars) * 100).toFixed(1)}%`;
    const beat = Math.floor(bf * 4) % 4;
    const moving = st.on && st.play;
    leds.forEach((el, i) => set2(el, moving && i === beat));
    sceneKeys.forEach((el, i) => set(el, i === idx));
  }
  const set2 = (el, on) => { if (el.classList.contains('on') !== on) el.classList.toggle('on', on); };

  client.start();
  requestAnimationFrame(tick);
}
