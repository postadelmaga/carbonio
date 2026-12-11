// Telecomando: lo schermo che proietta e il telefono che comanda si parlano attraverso una
// "stanza" sul server del sito (server/bacheca.py, rotte /api/show/<codice>/...).
// Il codice della stanza lo sceglie lo schermo, a caso, e finisce nel QR: e' l'unico segreto.
//
// Lo usano tutti e due i lati: RemoteHost gira nello show, RemoteClient nella pagina del telefono.
// Le richieste "lunghe" restano aperte finche' non c'e' qualcosa di nuovo, quindi un tasto
// premuto sul telefono arriva allo schermo subito, senza chiedere di continuo.

import qrcode from '../vendor/qrcode.mjs';

// Senza i, l, o, 0, 1: un codice dettato a voce o copiato a mano non si sbaglia.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function newCode(len = 10) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

export const validCode = (s) => /^[a-z0-9]{8,16}$/.test(s || '');

// Dove sta il servizio: sul sito e' /api/show/; ?api=... serve solo per le prove in locale.
export function apiBase() {
  const fromQuery = new URLSearchParams(location.search).get('api');
  const fromMeta = document.querySelector('meta[name="remote-api"]')?.content;
  const base = fromQuery || fromMeta || '/api/show/';
  return base.endsWith('/') ? base : `${base}/`;
}

// Il QR come SVG: moduli neri su bianco, perche' cosi' lo leggono tutte le fotocamere.
export function qrSvg(text, quiet = 3) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!qr.isDark(y, x)) continue;
      let w = 1;
      while (x + w < n && qr.isDark(y, x + w)) w++;
      d += `M${x + quiet} ${y + quiet}h${w}v1h-${w}z`;
      x += w - 1;
    }
  }
  const size = n + quiet * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="Codice QR del telecomando"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

// ── Collegamento ────────────────────────────────────────────────────────────
// Oltre a chiamare il servizio tiene un orologio comune: ogni risposta porta l'ora del server,
// e dal tempo di andata e ritorno si ricava di quanto sbaglia l'orologio di questo apparecchio.
// Serve a una cosa sola: sapere quanto e' vecchio un comando quando arriva, per non agganciare
// la battuta in ritardo di un viaggio in rete.
class Link {
  constructor(api, code) {
    this.api = api;
    this.code = code;
    this.offset = 0;          // ora del server − ora di qui, in ms
    this.rtt = 120;           // andata e ritorno della misura migliore
    this._best = Infinity;
  }

  serverNow() { return Date.now() + this.offset; }

  async call(what, { body = null, after = null, timeout = 8000 } = {}) {
    const url = `${this.api}${this.code}/${what}${after != null ? `?dopo=${after}` : ''}`;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    const t0 = Date.now();
    try {
      const res = await fetch(url, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
        signal: ctl.signal,
      });
      const t1 = Date.now();
      let data = null;
      try { data = await res.json(); } catch { /* risposta non JSON: il servizio non c'e' */ }
      // Una richiesta lunga ha aspettato sul server: quel tempo (data.attesa) non e' viaggio.
      if (res.ok && data && typeof data.ora === 'number') this._measure(t0, t1, data.ora, data.attesa || 0);
      // Una risposta che non e' JSON non viene dal servizio: vale come «non c'e'».
      return { status: data ? res.status : 0, data };
    } catch {
      return { status: 0, data: null };
    } finally {
      clearTimeout(timer);
    }
  }

  _measure(t0, t1, serverMs, waited) {
    const rtt = Math.max(0, t1 - t0 - waited);
    // La misura col viaggio piu' corto e' la piu' precisa; il primato invecchia piano,
    // cosi' se la rete cambia ci si riadatta.
    this._best *= 1.03;
    if (rtt <= this._best) {
      this._best = rtt;
      this.rtt = rtt;
      this.offset = serverMs - (t1 - rtt / 2);   // l'ora del server e' quella della partenza della risposta
    }
  }
}

// ── Lato schermo ────────────────────────────────────────────────────────────
// status: 'off' il servizio non risponde (succede in locale) · 'attesa' pronto, nessun telefono
//         'telefono' almeno un telefono collegato
export class RemoteHost extends Link {
  constructor({ api, getState, onCommand, onStatus }) {
    const KEY = 'show-telecomando';
    let code = null;
    try { code = localStorage.getItem(KEY); } catch { /* modalita' privata */ }
    if (!validCode(code)) code = newCode();
    super(api, code);
    this._key = KEY;
    this._store();
    this.getState = getState;
    this.onCommand = onCommand;
    this.onStatus = onStatus;
    this.status = 'off';
    this._after = null;       // numero dell'ultimo comando visto
    this._wake = null;
  }

  _store() { try { localStorage.setItem(this._key, this.code); } catch { /* pazienza */ } }

  get phoneUrl() {
    const page = new URL('remote/', new URL('.', location.href));
    const api = new URLSearchParams(location.search).get('api');
    if (api) page.searchParams.set('api', api);
    page.hash = this.code;
    return page.href;
  }

  // Codice nuovo: chi aveva quello vecchio resta fuori.
  renew() {
    this.code = newCode();
    this._store();
    this._after = null;
    this._setStatus('attesa');
    this.touch();
  }

  // Lo stato e' cambiato: dillo al telefono subito, non al prossimo giro.
  touch() { if (this._wake) this._wake(); }

  _setStatus(s) {
    if (s === this.status) return;
    this.status = s;
    this.onStatus?.(s);
  }

  start() {
    this._stateLoop();
    this._commandLoop();
  }

  async _stateLoop() {
    for (;;) {
      const code = this.code;
      const r = await this.call('stato', { body: { stato: this.getState(this) } });
      if (code !== this.code) continue;          // nel frattempo il codice e' cambiato
      if (r.status === 200) {
        if (this._after == null) this._after = r.data.n;
        this._setStatus(r.data.telefono ? 'telefono' : 'attesa');
      } else {
        this._setStatus('off');
      }
      // Ogni due secondi comunque, perche' il telefono sappia a che battuta siamo;
      // se il servizio non c'e' si riprova ogni cinque secondi.
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, r.status === 200 ? 2000 : 5000);
        this._wake = () => { clearTimeout(timer); setTimeout(resolve, 90); };
      });
      this._wake = null;
    }
  }

  async _commandLoop() {
    for (;;) {
      if (this._after == null) { await sleep(300); continue; }
      const code = this.code;
      const r = await this.call('comandi', { after: this._after, timeout: 35000 });
      if (code !== this.code) continue;
      if (r.status === 200) {
        this._after = r.data.n;
        if (r.data.telefono) this._setStatus('telefono');
        for (const cmd of r.data.comandi) {
          // quanto tempo fa e' stato premuto il tasto: viaggio telefono → server (lo stima
          // il telefono) piu' attesa e viaggio server → schermo (lo misura l'orologio comune)
          const age = Math.max(0, this.serverNow() - cmd.t) + Math.max(0, cmd.r || 0);
          try { this.onCommand(cmd, age); } catch (e) { console.warn('telecomando:', e); }
        }
      } else if (r.status === 404) {
        this._after = null;                      // il servizio e' ripartito: si riapre la stanza
        this.touch();
        await sleep(500);
      } else {
        await sleep(2000);
      }
    }
  }
}

// ── Lato telefono ───────────────────────────────────────────────────────────
// status: 'cerca' · 'ok' · 'muto' la stanza c'e' ma lo schermo tace · 'codice' stanza sconosciuta
//         'rete' il servizio non risponde
export class RemoteClient extends Link {
  constructor({ api, code, onState, onStatus }) {
    super(api, code);
    this.onState = onState;
    this.onStatus = onStatus;
    this.status = 'cerca';
    this._version = 0;
  }

  _setStatus(s) {
    if (s === this.status) return;
    this.status = s;
    this.onStatus?.(s);
  }

  // r e' la stima del viaggio di sola andata: lo schermo la aggiunge all'eta' del comando.
  // s e' il testo del messaggio, solo per il comando «testo».
  async send(c, v = 0, s = undefined) {
    const body = { c, v, r: Math.round(this.rtt / 2) };
    if (s !== undefined) body.s = s;
    const r = await this.call('comando', { body });
    if (r.status === 200) this._setStatus(r.data.schermo ? 'ok' : 'muto');
    else if (r.status === 404) this._setStatus('codice');
    else if (r.status === 0) this._setStatus('rete');
    return r.status === 200;
  }

  async start() {
    for (;;) {
      const r = await this.call('stato', { after: this._version, timeout: 35000 });
      if (r.status === 200) {
        this._version = r.data.v;
        this._setStatus(r.data.schermo ? 'ok' : 'muto');
        this.onState?.(r.data.stato);
      } else if (r.status === 404) {
        this._version = 0;
        this._setStatus('codice');
        await sleep(3000);
      } else {
        this._setStatus(r.status === 429 ? this.status : 'rete');
        await sleep(2500);
      }
    }
  }
}
