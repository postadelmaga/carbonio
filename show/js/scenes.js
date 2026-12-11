// Le 8 scene dello show. Ogni scena e' una funzione fill(ctx) che a ogni fotogramma
// scrive posizione, colore e misura dei punti (ctx.P), dichiara la camera, il contatore
// (ctx.readout) e le poche etichette ancorate alla figura (ctx.labels).
//
// Spazio: la camera guarda da z ≈ 7,2; il quadro utile va da x −3,9 a 3,9 e da y −1,6 a 2,2.
// Sotto y −1,6 resta libera la fascia della fonte e del contatore.
//
// Il ritmo: ogni scena traduce la batteria (ctx.kick, ctx.snare, ctx.hat, vedi ritmo.js) negli
// stessi tre gesti. La cassa spinge (la figura si gonfia e torna giu'), il rullante da' uno
// scatto di lato (ctx.sign ne alterna il verso), il charleston fa scintillare i punti appena
// accesi. ctx.move (0..1) dosa quanto ci si sposta; ctx.step e' il tempo della figura che
// avanza a passi sui colpi: lo usano le teste dei grafici. Gli spostamenti sono passeggeri:
// a riposo ogni punto torna dove dice il dato.
//
// Costo: 40 mila punti a 60 fotogrammi al secondo si scrivono in JavaScript, quindi cio' che
// non cambia si scrive una volta sola, al primo fotogramma della scena (ctx.fresh), e nel
// ciclo restano solo somme e prodotti: niente pow, exp o seni per punto.

import {
  ICE_CORES, KEELING_ANNUAL, TEMP_ANNUAL, EMITTERS, CARBON_BUDGET, ENERGY_BUDGET,
  BUDGET_15, LIGHT, LIVE_STATE, fmtIt,
} from './data.js';
import { gridIndex } from './atlas-data.js';

const TAU = Math.PI * 2;
const [WR, WG, WB] = LIGHT.white;
const [RR, RG, RB] = LIGHT.red;
const [IR, IG, IB] = LIGHT.ice;

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const ramp = (x, a, b) => clamp01((x - a) / (b - a));
const smooth = (x) => { const k = clamp01(x); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;
// Un dosso che viaggia: 1 al centro, 0 a distanza w.
const bump = (d, w) => { const u = 1 - (d < 0 ? -d : d) / w; return u <= 0 ? 0 : u * u; };
const thousands = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

function put(P, i, x, y, z, r, g, b, s) {
  const j = i * 3;
  P.pos[j] = x; P.pos[j + 1] = y; P.pos[j + 2] = z;
  P.col[j] = r; P.col[j + 1] = g; P.col[j + 2] = b;
  P.size[i] = s;
}

// Solo luce: la posizione resta quella scritta all'ingresso in scena.
function paint(P, i, r, g, b, s) {
  const j = i * 3;
  P.col[j] = r; P.col[j + 1] = g; P.col[j + 2] = b;
  P.size[i] = s;
}

// Pulviscolo: i punti che la scena non usa restano una polvere rada e ferma, uguale in tutte
// le scene, cosi' il fondo non salta mai. Si scrive una volta, all'ingresso.
function dust(ctx, from, to) {
  if (!ctx.fresh) return;
  const { P, r1, r2, r3 } = ctx;
  for (let i = from; i < to; i++) {
    const lit = i % 5 === 0;
    const b = lit ? 0.05 + 0.15 * r3[i] : 0;
    put(P, i, (r1[i] - 0.5) * 14, (r2[i] - 0.5) * 8, -6 + r3[i] * 5, WR * b, WG * b, WB * b, lit ? 0.02 + 0.02 * r3[i] : 0);
  }
}

function tempAt(year) {
  const first = TEMP_ANNUAL[0][0];
  const last = TEMP_ANNUAL.length - 1;
  const f = Math.max(0, Math.min(last, year - first));
  const i0 = Math.floor(f);
  const i1 = Math.min(last, i0 + 1);
  return lerp(TEMP_ANNUAL[i0][1], TEMP_ANNUAL[i1][1], f - i0);
}

// ── 1 · 800.000 anni ─────────────────────────────────────────────────────────
// Una linea di luce scorre da sinistra: la CO₂ nelle carote di ghiaccio. Per 800 mila anni
// resta sotto la riga dei 300 ppm; all'ultimo istante parte in verticale, rossa.
function makeIce() {
  const X0 = -3.75, XW = 7.5, YB = -1.3;
  const YR0 = ICE_CORES[0][0], YR1 = 2025;
  const xOf = (yr) => X0 + ((yr - YR0) / (YR1 - YR0)) * XW;
  // Scala lineare unica: 170–300 ppm riempie il quadro, e i 427 di oggi ne escono dall'alto.
  const yOf = (ppm) => YB + ((ppm - 170) / 130) * 2.2;
  const pre = ICE_CORES.filter(([yr]) => yr <= 1850);
  const PRE_PPM = pre[pre.length - 1][1];
  const Y300 = yOf(300);

  // Tabella ppm(x) della curva preindustriale. Interpolazione cubica monotona (Fritsch–Carlson):
  // passa per ogni misura e non la scavalca mai, quindi non inventa picchi sopra i 300.
  const TAB = 1024;
  const tab = new Float32Array(TAB);
  {
    const m = pre.length;
    const d = new Float64Array(m - 1), tg = new Float64Array(m);
    for (let k = 0; k < m - 1; k++) d[k] = (pre[k + 1][1] - pre[k][1]) / (pre[k + 1][0] - pre[k][0]);
    tg[0] = d[0]; tg[m - 1] = d[m - 2];
    for (let k = 1; k < m - 1; k++) tg[k] = d[k - 1] * d[k] <= 0 ? 0 : (d[k - 1] + d[k]) / 2;
    for (let k = 0; k < m - 1; k++) {
      if (d[k] === 0) { tg[k] = 0; tg[k + 1] = 0; continue; }
      const a = tg[k] / d[k], b = tg[k + 1] / d[k], h = a * a + b * b;
      if (h > 9) { const q = 3 / Math.sqrt(h); tg[k] = q * a * d[k]; tg[k + 1] = q * b * d[k]; }
    }
    for (let k = 0, s = 0; k < TAB; k++) {
      const yr = YR0 + (k / (TAB - 1)) * (1850 - YR0);
      while (s < m - 2 && pre[s + 1][0] < yr) s++;
      const h = pre[s + 1][0] - pre[s][0];
      const u = clamp01((yr - pre[s][0]) / h);
      const u2 = u * u, u3 = u2 * u;
      tab[k] = (2 * u3 - 3 * u2 + 1) * pre[s][1] + (u3 - 2 * u2 + u) * h * tg[s]
        + (-2 * u3 + 3 * u2) * pre[s + 1][1] + (u3 - u2) * h * tg[s + 1];
    }
  }
  const XE = xOf(1850);
  const ppmAtX = (x) => tab[Math.round(clamp01((x - X0) / (XE - X0)) * (TAB - 1))];

  const N_LINE = 9000, N_SPIKE = 2600, N_SPARK = 400, N_CURT = 20000, N_CEIL = 800;
  const I_SPIKE = N_LINE, I_CURT = I_SPIKE + N_SPIKE, I_CEIL = I_CURT + N_CURT, I_DUST = I_CEIL + N_CEIL;

  // Linea: punti distribuiti per lunghezza d'arco.
  const lineX = new Float32Array(N_LINE), lineY = new Float32Array(N_LINE);
  {
    const acc = new Float32Array(TAB);
    const dx = (XE - X0) / (TAB - 1);
    for (let k = 1; k < TAB; k++) acc[k] = acc[k - 1] + Math.hypot(dx, yOf(tab[k]) - yOf(tab[k - 1]));
    for (let i = 0, k = 0; i < N_LINE; i++) {
      const dd = (i / (N_LINE - 1)) * acc[TAB - 1];
      while (k < TAB - 2 && acc[k + 1] < dd) k++;
      const f = clamp01((dd - acc[k]) / (acc[k + 1] - acc[k] || 1));
      lineX[i] = X0 + ((k + f) / (TAB - 1)) * (XE - X0);
      lineY[i] = yOf(lerp(tab[k], tab[k + 1], f));
    }
  }

  // Tenda sotto la curva: colonne di LED, come uno spettro. Posizioni e luce di base fisse.
  const COL_PITCH = 0.026, ROW_PITCH = 0.032;
  const N_COLS = Math.ceil((XE - X0) / COL_PITCH) + 1;
  const curtX = new Float32Array(N_CURT), curtY = new Float32Array(N_CURT), curtB = new Float32Array(N_CURT);
  const curtCol = new Uint16Array(N_CURT);
  const wave = new Float32Array(N_COLS);
  const jump = new Float32Array(N_COLS);
  const colR = Float32Array.from({ length: N_COLS }, (_, c) => ((Math.imul(c + 1, 2654435761) >>> 0) / 4294967296));
  let built = false;
  const build = (r1, r2) => {
    for (let k = 0; k < N_CURT; k++) {
      const c = Math.round((r1[I_CURT + k] * (XE - X0)) / COL_PITCH);
      const x = X0 + c * COL_PITCH;
      const top = yOf(ppmAtX(x));
      const f = 1 - r2[I_CURT + k] * r2[I_CURT + k];
      curtCol[k] = c;
      curtX[k] = x;
      curtY[k] = Math.min(Math.round((YB + (top - YB) * f) / ROW_PITCH) * ROW_PITCH, top - 0.03);
      curtB[k] = 0.05 + 0.34 * f * f * f;
    }
    built = true;
  };

  const ySpike0 = yOf(PRE_PPM);

  return function fill(ctx) {
    const { P, r1, r2, r3, bar, t, kick, hat, move, n } = ctx;
    if (!built) build(r1, r2);
    const ySpike1 = yOf(LIVE_STATE.co2Ppm);
    // la scansione avanza a passi, un tratto a ogni colpo
    const reveal = X0 + (XE - X0) * smooth(ramp(ctx.step, 0.5, 9.2));
    const spike = 1 - Math.pow(1 - ramp(bar, 10, 11.6), 3);
    const after = ramp(bar, 10, 11);

    if (ctx.fresh) {
      for (let k = 0; k < N_LINE; k++) put(P, k, lineX[k], lineY[k], 0, 0, 0, 0, 0);
      for (let k = 0; k < N_SPIKE - N_SPARK; k++) {
        const i = I_SPIKE + k;
        put(P, i, XE + (r2[i] - 0.5) * 0.03, lerp(ySpike0, ySpike1, k / (N_SPIKE - N_SPARK - 1)), 0, 0, 0, 0, 0);
      }
      for (let k = 0; k < N_CURT; k++) put(P, I_CURT + k, curtX[k], curtY[k], 0, 0, 0, 0, 0);
      for (let k = 0; k < N_CEIL; k++) put(P, I_CEIL + k, -3.95 + (k / (N_CEIL - 1)) * 7.9, Y300, 0, 0, 0, 0, 0);
    }

    // Linea, con la testa della scansione piu' accesa.
    const dimLine = 1 - 0.35 * after;
    const base = (0.62 + 0.18 * kick) * dimLine;
    for (let k = 0; k < N_LINE; k++) {
      const x = lineX[k];
      if (x > reveal) { P.size[k] = 0; continue; }
      const gap = reveal - x;
      const head = gap < 0.35 && after < 1 ? (1 - gap / 0.35) * (1 - gap / 0.35) * (1 - after) : 0;
      const b = base + (0.45 + 0.5 * hat) * head;
      paint(P, k, WR * b, WG * b, WB * b, 0.024 + 0.012 * head);
    }

    // Punta rossa. Poca luce per punto: sono fitti e si sommano.
    const nBody = N_SPIKE - N_SPARK;
    for (let k = 0; k < nBody; k++) {
      const i = I_SPIKE + k;
      const u = k / nBody;
      if (spike <= 0 || u > spike) { P.size[i] = 0; continue; }
      const gap = (spike - u) * 12;
      const tip = gap < 1 ? (1 - gap) * (1 - gap) : 0;
      const b = 0.5 + 0.35 * kick + 1.4 * tip;
      paint(P, i, RR * b, RG * b, RB * b, 0.036 + 0.03 * tip);
    }
    // Scintille che salgono dalla punta.
    for (let k = nBody; k < N_SPIKE; k++) {
      const i = I_SPIKE + k;
      const life = (t * 0.35 + r1[i]) % 1;
      const b = spike >= 0.98 ? (1 - life) * 0.8 : 0;
      put(P, i, XE + (r2[i] - 0.5) * 0.45 * life, ySpike1 + life * 0.42, (r3[i] - 0.5) * 0.3,
        RR * b, RG * b, RB * b, b > 0 ? 0.022 : 0);
    }

    // Tenda: un'onda lenta per colonna, il colpo di cassa la fa vibrare.
    for (let c = 0; c < N_COLS; c++) wave[c] = (0.65 + 0.35 * Math.sin(c * COL_PITCH * 2.6 - t * 1.4)) * (1 - 0.3 * after);
    // Sulla cassa le colonne della tenda saltano fino alla curva, come uno spettro; a riposo
    // stanno un poco piu' basse. La curva, che e' il dato, non si muove.
    for (let c = 0; c < N_COLS; c++) jump[c] = 1 - 0.17 * move * (1 - kick * (0.5 + 0.5 * colR[c]));
    const beat = 0.5 * kick;
    for (let k = 0; k < N_CURT; k++) {
      const i = I_CURT + k;
      if (curtX[k] > reveal) { P.size[i] = 0; continue; }
      P.pos[i * 3 + 1] = YB + (curtY[k] - YB) * jump[curtCol[k]];
      const b = curtB[k] * wave[curtCol[k]] * (1 + beat * r3[i]);
      paint(P, i, IR * b, IG * b, IB * b, 0.02);
    }

    // Riga dei 300 ppm: si accende con la scansione, lampeggia quando la curva la sfonda.
    const flash = bar > 9.6 ? Math.exp(-(bar - 9.6) * 1.2) : 0;
    const bCeil = 0.2 + 0.8 * flash;
    for (let k = 0; k < N_CEIL; k++) {
      const i = I_CEIL + k;
      const on = P.pos[i * 3] < reveal + 0.2 || bar > 9.2;
      paint(P, i, WR * bCeil, WG * bCeil, WB * bCeil, on ? 0.015 : 0);
    }
    dust(ctx, I_DUST, n);

    // Finche' la curva resta sotto i 300 ppm riempie il quadro; quando parte la punta
    // la camera arretra e sale: la scala di prima non basta piu'.
    const back = smooth(ramp(bar, 9.8, 11.4));
    ctx.cam.x = lerp(Math.sin(t * 0.12) * 0.12, 0.9, back); ctx.cam.lx = lerp(0, 0.9, back);
    ctx.cam.y = lerp(0.1, 0.78, back); ctx.cam.ly = lerp(0.1, 0.78, back);
    ctx.cam.z = lerp(7.2, 9.4, back);
    ctx.trail = 0.86;

    if (bar > 2) ctx.labels.push({ x: X0, y: Y300 + 0.1, text: '300 ppm', align: 'left', alpha: ramp(bar, 2, 3) });
    if (bar < 0.5) ctx.readout = '';
    else if (bar < 9.2) {
      const yr = YR0 + ((reveal - X0) / (XE - X0)) * (1850 - YR0);
      ctx.readout = `${thousands(Math.round(-yr / 1000) * 1000)} anni fa · ${Math.round(ppmAtX(reveal))} ppm`;
    } else {
      const yr = Math.round(lerp(1850, LIVE_STATE.co2Year, spike));
      ctx.readout = `${yr} · ${Math.round(lerp(PRE_PPM, LIVE_STATE.co2Ppm, spike))} ppm`;
    }
  };
}

// ── 2 · CO₂ e temperatura ────────────────────────────────────────────────────
// Le due misure nello stesso quadro, anno per anno dal 1959: la temperatura globale e' una
// fila di colonne rosse, la CO₂ di Mauna Loa una linea bianca che ci corre sopra. Le due scale
// sono allineate con una retta ai minimi quadrati (temperatura in funzione della CO₂), cosi'
// la linea passa dove starebbero le colonne se dipendessero solo da lei: salgono insieme.
function makePair() {
  const X0 = -3.5, X1 = 3.5, YB = -1.35, SY = 2.0;       // SY: unita' di quadro per grado
  const temps = new Map(TEMP_ANNUAL);
  const rows = KEELING_ANNUAL.filter(([yr]) => temps.has(yr)).map(([yr, ppm]) => ({ yr, ppm, temp: temps.get(yr) }));
  const NY = rows.length;
  const xOf = (i) => X0 + ((i + 0.5) / NY) * (X1 - X0);
  const yT = (temp) => YB + temp * SY;
  // temperatura ≈ A + B · ppm
  let B = 0, A = 0;
  {
    const mp = rows.reduce((a, r) => a + r.ppm, 0) / NY, mt = rows.reduce((a, r) => a + r.temp, 0) / NY;
    let sxy = 0, sxx = 0;
    for (const r of rows) { sxy += (r.ppm - mp) * (r.temp - mt); sxx += (r.ppm - mp) * (r.ppm - mp); }
    B = sxy / sxx; A = mt - B * mp;
  }
  const yC = (ppm) => yT(A + B * ppm);
  const T_MAX = Math.max(...rows.map((r) => r.temp));

  // Colonne: 4 LED di larghezza, una riga ogni 0,024.
  const COLS = 4, COL_P = 0.021, ROW_P = 0.024;
  const bars = [];
  rows.forEach((r, i) => {
    const nRows = Math.max(1, Math.round((yT(r.temp) - YB) / ROW_P));
    for (let q = 0; q < nRows; q++) for (let c = 0; c < COLS; c++) {
      bars.push([xOf(i) + (c - (COLS - 1) / 2) * COL_P, YB + (q + 0.5) * ROW_P, i, (q + 1) / nRows, q === nRows - 1 ? 1 : 0]);
    }
  });
  const N_BAR = bars.length;
  const barX = new Float32Array(N_BAR), barY = new Float32Array(N_BAR), barU = new Float32Array(N_BAR);
  const barI = new Uint8Array(N_BAR), barTop = new Uint8Array(N_BAR);
  bars.forEach((v, k) => { barX[k] = v[0]; barY[k] = v[1]; barI[k] = v[2]; barU[k] = v[3]; barTop[k] = v[4]; });

  // Linea della CO₂: punti distribuiti per lunghezza d'arco, su tre corsie per darle spessore.
  const N_LINE = 7000;
  const lineX = new Float32Array(N_LINE), lineY = new Float32Array(N_LINE), lineF = new Float32Array(N_LINE);
  {
    const acc = new Float32Array(NY);
    for (let i = 1; i < NY; i++) acc[i] = acc[i - 1] + Math.hypot(xOf(i) - xOf(i - 1), yC(rows[i].ppm) - yC(rows[i - 1].ppm));
    for (let k = 0, i = 0; k < N_LINE; k++) {
      const d = (k / (N_LINE - 1)) * acc[NY - 1];
      while (i < NY - 2 && acc[i + 1] < d) i++;
      const f = clamp01((d - acc[i]) / (acc[i + 1] - acc[i] || 1));
      lineF[k] = i + f;                                   // anno (frazionario) a cui appartiene
      lineX[k] = lerp(xOf(i), xOf(i + 1), f);
      lineY[k] = lerp(yC(rows[i].ppm), yC(rows[i + 1].ppm), f) + ((k % 3) - 1) * 0.011;
    }
  }

  // Righe di riferimento della temperatura (punteggiate) e linea di base.
  const GRID = [0.5, 1.0];
  const N_GRID = 240, N_BASE = 500;
  const I_LINE = N_BAR, I_GRID = I_LINE + N_LINE, I_BASE = I_GRID + GRID.length * N_GRID, I_DUST = I_BASE + N_BASE;
  const N_DUST = 6000;
  const TICKS = rows.map((r, i) => [r.yr, i]).filter(([yr]) => yr % 20 === 0);
  const signed = (v) => `${v < 0 ? '−' : '+'}${fmtIt(Math.abs(v), 2)}`;

  const lift = new Float32Array(NY);
  return function fill(ctx) {
    const { P, bar, t, kick, hat, move, n } = ctx;
    if (ctx.fresh) {
      for (let k = 0; k < N_BAR; k++) put(P, k, barX[k], barY[k], 0, 0, 0, 0, 0);
      for (let k = 0; k < N_LINE; k++) put(P, I_LINE + k, lineX[k], lineY[k], 0.06, 0, 0, 0, 0);
      GRID.forEach((g, gi) => {
        for (let k = 0; k < N_GRID; k++) put(P, I_GRID + gi * N_GRID + k, X0 + (k / (N_GRID - 1)) * (X1 - X0), yT(g), -0.02, 0, 0, 0, 0);
      });
      for (let k = 0; k < N_BASE; k++) put(P, I_BASE + k, X0 + (k / (N_BASE - 1)) * (X1 - X0), YB - 0.02, 0, 0, 0, 0, 0);
      // Il grafico usa meta' dei punti: del resto solo una parte fa da pulviscolo, gli altri restano spenti.
      for (let i = I_DUST + N_DUST; i < n; i++) put(P, i, 0, YB, 0, 0, 0, 0, 0);
    }

    // La testa avanza di un anno alla volta, da sinistra; l'ultimo quarto di scena il quadro e' pieno.
    // (a passi: un paio d'anni a ogni colpo)
    const head = (NY - 1) * ramp(ctx.step, 0.5, 11);
    const done = ramp(bar, 11, 11.8);
    const beat = 1 + 0.3 * kick;
    // Sulla cassa le colonne rimbalzano dalla base, di piu' quelle appena nate.
    for (let i = 0; i < NY; i++) {
      const recent = 1 - (head - i) / 8;
      lift[i] = 1 + move * kick * (0.06 + 0.1 * (recent > 0 ? recent : 0));
    }

    // Colonne: ognuna cresce mentre la testa le passa sopra, poi resta. Piu' caldo, piu' luce.
    for (let k = 0; k < N_BAR; k++) {
      const i = barI[k];
      const grow = head - i + 0.5;
      if (grow <= 0 || barU[k] > grow * 1.6) { P.size[k] = 0; continue; }
      const warm = rows[i].temp / T_MAX;
      const fresh = grow < 2 ? 1 - grow / 2 : 0;                  // appena nata: piu' accesa
      const wave = done > 0 ? 0.85 + 0.15 * Math.sin(i * 0.32 - t * 2.2) : 1;
      let b = (0.26 + 0.36 * warm + (0.45 + 0.4 * hat) * fresh * (1 - done)) * beat * wave;
      if (barTop[k]) b += 0.35 + 0.25 * kick;
      P.pos[k * 3 + 1] = YB + (barY[k] - YB) * lift[i];
      paint(P, k, RR * b, RG * b, RB * b, 0.02);
    }

    // Linea, con la testa piu' accesa.
    // Sul rullante una frustata corre lungo la linea, da sinistra fino alla testa, in tre
    // quarti di battito.
    const whipAt = head * Math.min(1, ctx.snareAge / 0.75);
    const whip = 0.16 * move * ctx.snare * ctx.sign;
    const bLine = 0.55 + 0.2 * kick + 0.15 * done;
    for (let k = 0; k < N_LINE; k++) {
      const i = I_LINE + k;
      const gap = head - lineF[k];
      if (gap < 0) { P.size[i] = 0; continue; }
      P.pos[i * 3 + 1] = lineY[k] + whip * bump(lineF[k] - whipAt, 4);
      const tip = gap < 2.5 && done < 1 ? (1 - gap / 2.5) * (1 - gap / 2.5) * (1 - done) : 0;
      const b = bLine + 0.6 * tip;
      paint(P, i, WR * b, WG * b, WB * b, 0.022 + 0.014 * tip);
    }

    const show = ramp(bar, 0.2, 1);
    for (let k = 0; k < GRID.length * N_GRID; k++) paint(P, I_GRID + k, WR * 0.16 * show, WG * 0.16 * show, WB * 0.16 * show, k % 3 === 0 ? 0.013 : 0);
    for (let k = 0; k < N_BASE; k++) paint(P, I_BASE + k, WR * 0.3 * show, WG * 0.3 * show, WB * 0.3 * show, 0.014);
    dust(ctx, I_DUST, I_DUST + N_DUST);

    ctx.cam.x = Math.sin(t * 0.12) * 0.14; ctx.cam.y = 0.2; ctx.cam.z = 7.3;
    ctx.cam.lx = 0; ctx.cam.ly = 0.2; ctx.cam.lz = 0;
    ctx.trail = 0.8;

    // Legenda, scala dei gradi a sinistra, anni sotto, ppm scritti sulla linea.
    ctx.labels.push({ x: X0, y: yT(T_MAX) + 0.42, text: '━ CO₂ nell’aria (ppm)', align: 'left', alpha: show });
    ctx.labels.push({ x: X0, y: yT(T_MAX) + 0.2, text: '▮ temperatura globale (°C)', align: 'left', alpha: show, red: true });
    for (const g of GRID) ctx.labels.push({ x: X0, y: yT(g) + 0.09, text: `+${fmtIt(g, 1)} °C`, align: 'left', alpha: show * 0.9, red: true });
    for (const [yr, i] of TICKS) {
      const a = ramp(head, i - 1, i + 1);
      ctx.labels.push({ x: xOf(i), y: YB - 0.17, text: String(yr), alpha: a });
      ctx.labels.push({ x: xOf(i), y: yC(rows[i].ppm) + 0.3, text: `${Math.round(rows[i].ppm)} ppm`, alpha: a * ramp(head, i + 1, i + 3) });
    }
    const hi = Math.min(NY - 1, Math.round(head));
    ctx.readout = bar < 0.5 ? '' : `${rows[hi].yr} · ${Math.round(rows[hi].ppm)} ppm · ${signed(rows[hi].temp)} °C`;
  };
}

// ── Globo di punti (scene 3, 4, 8) ───────────────────────────────────────────
// 30 mila LED su una sfera di Fibonacci; ognuno legge il suo dato dalle griglie Copernicus.
// Attorno, un anello che fa da strumento: e' il numero della scena, disegnato.
const N_GLOBE = 30000, N_RING = 2400, N_TRACE = 6000;
const I_RING = N_GLOBE, I_TRACE = N_GLOBE + N_RING;
const GLOBE_R = 1.5, GLOBE_Y = 0.33, RING_R = 1.9, TILT = 0.34;
const LIMB0 = 0.2, LIMB1 = 0.42;   // sotto LIMB0 il punto e' oltre il bordo visibile

function makeGlobe(atlas) {
  const ux = new Float32Array(N_GLOBE), uy = new Float32Array(N_GLOBE), uz = new Float32Array(N_GLOBE);
  const lon = new Float32Array(N_GLOBE), lat = new Float32Array(N_GLOBE);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N_GLOBE; i++) {
    const y = 1 - (2 * (i + 0.5)) / N_GLOBE;
    const r = Math.sqrt(1 - y * y);
    const th = i * golden;
    // lon 0° guarda +Z, est verso +X, nord verso +Y
    ux[i] = Math.sin(th) * r; uy[i] = y; uz[i] = Math.cos(th) * r;
    lon[i] = (Math.atan2(ux[i], uz[i]) * 180) / Math.PI;
    lat[i] = (Math.asin(y) * 180) / Math.PI;
  }
  const cosT = Math.cos(TILT), sinT = Math.sin(TILT);

  const g = { land: null, air: null, sea: null, seaMask: null, nx: 0, ny: 0, nz: 0, cy: 1, sy: 0, vx: 0, vy: 0, vz: 1, l0: LIMB0, l1: LIMB1, R: GLOBE_R };

  // Tabelle per punto, costruite una volta sola quando l'atlante e' arrivato. Ogni mappa diventa
  // una "forza" con segno in −1..1 (la curva di contrasto e' gia' applicata: nel ciclo si interpola).
  g.prepare = () => {
    if (g.land || !atlas.ready) return;
    const land = new Uint8Array(N_GLOBE);
    if (atlas.land) for (let i = 0; i < N_GLOBE; i++) land[i] = atlas.land.v[gridIndex(atlas.land, lon[i], lat[i])] > 110 ? 1 : 0;
    const table = (frames, full, gamma) => frames.map((f) => {
      const v = new Float32Array(N_GLOBE);
      for (let i = 0; i < N_GLOBE; i++) {
        const a = f.v[gridIndex(f, lon[i], lat[i])];
        v[i] = a !== a ? 0 : Math.sign(a) * Math.pow(Math.min(1, Math.abs(a) / full), gamma);
      }
      return { year: f.year, v };
    });
    g.air = table(atlas.t2m, 3.5, 0.7);
    g.sea = table(atlas.sst, 2.6, 0.75);
    if (atlas.sst.length) {
      const f = atlas.sst[0];
      g.seaMask = new Uint8Array(N_GLOBE);
      for (let i = 0; i < N_GLOBE; i++) { const a = f.v[gridIndex(f, lon[i], lat[i])]; g.seaMask[i] = a === a ? 1 : 0; }
    }
    g.land = land;
  };

  // eye: dov'e' la camera. Il globo mostra la faccia rivolta a lei, cosi' la regia puo' girargli
  // attorno; da vicino il bordo visibile si stringe (si vede meno di mezza sfera).
  // twist: lo scatto del rullante, in radianti (il globo gira di colpo e torna).
  g.setYaw = (spin, eye, twist = 0) => {
    const yaw = spin * (TAU / 16) + 0.4 + twist;
    g.cy = Math.cos(yaw); g.sy = Math.sin(yaw);
    if (!eye) return;
    const dx = eye.x, dy = eye.y - GLOBE_Y, dz = eye.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    g.vx = dx / d; g.vy = dy / d; g.vz = dz / d;
    g.l0 = Math.max(0.1, Math.min(0.6, GLOBE_R / d));
    g.l1 = g.l0 + (LIMB1 - LIMB0);
  };

  // Ruota un punto unitario; restituisce quanto guarda la camera (0 = oltre il bordo) e
  // lascia la normale ruotata in g.nx/ny/nz.
  g.turn = (x0, y0, z0) => {
    const x1 = x0 * g.cy + z0 * g.sy;
    const z1 = -x0 * g.sy + z0 * g.cy;
    g.nx = x1; g.ny = y0 * cosT - z1 * sinT; g.nz = y0 * sinT + z1 * cosT;
    const f = g.nx * g.vx + g.ny * g.vy + g.nz * g.vz;
    return f <= g.l0 ? 0 : f >= g.l1 ? 1 : smooth((f - g.l0) / (g.l1 - g.l0));
  };

  // Scrive la sfera: per ogni punto visibile chiama shade(i, facing), che lascia colore e
  // misura in g.o; i punti dietro si spengono senza altro calcolo.
  // Il raggio e' g.R (la cassa lo gonfia: lo decide la scena); shade puo' lasciare in g.o.lift
  // di quanto il punto si alza dalla superficie.
  g.o = { r: 0, g: 0, b: 0, s: 0, lift: 0 };
  g.sphere = (ctx, shade) => {
    const P = ctx.P;
    const o = g.o;
    const R = g.R;
    for (let i = 0; i < N_GLOBE; i++) {
      const facing = g.turn(ux[i], uy[i], uz[i]);
      const j = i * 3;
      if (facing === 0) {
        P.pos[j] = g.nx * R; P.pos[j + 1] = g.ny * R + GLOBE_Y; P.pos[j + 2] = g.nz * R;
        P.size[i] = 0;
        continue;
      }
      o.lift = 0;
      shade(i, facing);
      const r = R + o.lift;
      P.pos[j] = g.nx * r; P.pos[j + 1] = g.ny * r + GLOBE_Y; P.pos[j + 2] = g.nz * r;
      P.col[j] = o.r; P.col[j + 1] = o.g; P.col[j + 2] = o.b;
      P.size[i] = o.s;
    }
  };

  // Due mappe adiacenti e il peso per l'anno dato.
  g.bracket = (frames, year) => {
    if (!frames || !frames.length) return null;
    let k = 0;
    while (k < frames.length - 2 && frames[k + 1].year <= year) k++;
    const a = frames[k], b = frames[Math.min(frames.length - 1, k + 1)];
    return { a: a.v, b: b.v, mix: b.year > a.year ? clamp01((year - a.year) / (b.year - a.year)) : 0 };
  };

  // Anello: parte in alto e gira in senso orario. fn(frazione 0..1) lascia colore e misura in g.o.
  // scale: il rullante lo fa scattare in fuori.
  const ringS = Float32Array.from({ length: N_RING }, (_, k) => Math.sin((k / N_RING) * TAU));
  const ringC = Float32Array.from({ length: N_RING }, (_, k) => Math.cos((k / N_RING) * TAU));
  g.ring = (ctx, fn, scale = 1) => {
    const P = ctx.P;
    const o = g.o;
    const R = RING_R * scale;
    for (let k = 0; k < N_RING; k++) {
      const i = I_RING + k;
      const j = i * 3;
      P.pos[j] = ringS[k] * R; P.pos[j + 1] = GLOBE_Y + ringC[k] * R; P.pos[j + 2] = 0;
      fn(k / N_RING);
      paint(P, i, o.r, o.g, o.b, o.s);
    }
  };
  // Etichetta sull'anello: fuori dal cerchio, tranne in cima, dove fuori non c'e' posto.
  g.ringLabel = (ctx, f, text, alpha, red = false) => {
    const th = f * TAU;
    const top = Math.abs(Math.sin(th)) < 0.2 && Math.cos(th) > 0;
    const r = top ? RING_R - 0.16 : RING_R + 0.14;
    const x = Math.sin(th) * r;
    ctx.labels.push({
      x, y: GLOBE_Y + Math.cos(th) * r, text, alpha, red,
      align: top ? 'center' : x > 0 ? 'left' : 'right',
    });
  };
  return g;
}

// Colore di un'anomalia: sotto la soglia il punto resta neutro e fioco, sopra prende la tinta
// piena (rosso caldo, ghiaccio freddo). Niente mezze tinte: bianco piu' rosso fa rosa.
// lift: di quanto le zone calde si alzano dalla superficie (sulla cassa: la febbre che batte).
function anomaly(o, s, facing, nr, ng, nb, hotGain, lift = 0) {
  const f = s < 0 ? -s : s;
  const w = f <= 0.06 ? 0 : f >= 0.28 ? 1 : smooth((f - 0.06) / 0.22);
  if (s > 0) o.lift = lift * f * w;
  const v = (s > 0 ? 0.22 + hotGain * f : 0.2 + 0.6 * f) * w * facing;
  const k = (1 - w) * facing;
  if (s > 0) { o.r = nr * k + RR * v; o.g = ng * k + RG * v; o.b = nb * k + RB * v; }
  else { o.r = nr * k + IR * v; o.g = ng * k + IG * v; o.b = nb * k + IB * v; }
  o.s = 0.021 + 0.016 * f;
}

// ── 3 · L'aria ───────────────────────────────────────────────────────────────
// Anomalia della temperatura dell'aria (ERA5), agosto 1993 → 2025, sul globo. Sotto, il grafico
// che avanza con lui: una colonna per anno (media globale NOAAGlobalTemp), quella dell'anno in
// corso accesa e con il suo valore scritto sopra; in alto la riga del limite di 1,5 °C.
function makeAir(g) {
  const Y0 = 1993, Y1 = 2025, NY = Y1 - Y0 + 1;
  const X0 = -3.2, X1 = 3.2, YB = -2.55, SY = 1.1 / 1.5;
  const temps = new Map(TEMP_ANNUAL);
  const tempOf = (i) => temps.get(Y0 + i) ?? tempAt(Y0 + i);
  const xOf = (i) => X0 + ((i + 0.5) / NY) * (X1 - X0);
  const yT = (temp) => YB + temp * SY;
  let record = 0;
  for (let i = 1; i < NY; i++) if (tempOf(i) > tempOf(record)) record = i;

  const COLS = 5, COL_P = 0.027, ROW_P = 0.027;
  const bars = [];
  for (let i = 0; i < NY; i++) {
    const nRows = Math.max(1, Math.round((yT(tempOf(i)) - YB) / ROW_P));
    for (let q = 0; q < nRows; q++) for (let c = 0; c < COLS; c++) {
      bars.push([xOf(i) + (c - (COLS - 1) / 2) * COL_P, YB + (q + 0.5) * ROW_P, i, (q + 1) / nRows, q === nRows - 1 ? 1 : 0]);
    }
  }
  const N_BAR = bars.length, N_LIM = 420, N_BASE = 420;
  const I_BAR = I_RING, I_LIM = I_BAR + N_BAR, I_BASE = I_LIM + N_LIM, I_DUST = I_BASE + N_BASE;
  const TICKS = [1993, 2000, 2010, 2020, 2025];

  return function fill(ctx) {
    const { P, bar, spin, t, kick, move, n } = ctx;
    g.prepare();
    // La cassa gonfia il mondo e alza le zone calde; il rullante gli da' uno scatto.
    g.setYaw(spin, ctx.eye, 0.08 * move * ctx.snare * ctx.sign);
    g.R = GLOBE_R * (1 + 0.05 * move * kick);
    const lift = 0.16 * move * kick;
    // (un anno a ogni colpo, o quasi)
    const year = Y0 + (Y1 - Y0) * ramp(ctx.step, 0.8, 11.5);
    const fr = g.bracket(g.air, year);
    const land = g.land;
    const o = g.o;
    const hot = 0.95 + 0.3 * kick;

    g.sphere(ctx, (i, facing) => {
      const base = land && land[i] ? 0.3 : 0.085;
      if (!fr) { const b = (land ? base : 0.16) * facing; o.r = WR * b; o.g = WG * b; o.b = WB * b; o.s = 0.021; return; }
      anomaly(o, fr.a[i] + (fr.b[i] - fr.a[i]) * fr.mix, facing, WR * base, WG * base, WB * base, hot, lift);
    });

    if (ctx.fresh) {
      for (let k = 0; k < N_BAR; k++) put(P, I_BAR + k, bars[k][0], bars[k][1], 0, 0, 0, 0, 0);
      for (let k = 0; k < N_LIM; k++) put(P, I_LIM + k, X0 + (k / (N_LIM - 1)) * (X1 - X0), yT(1.5), 0, 0, 0, 0, 0);
      for (let k = 0; k < N_BASE; k++) put(P, I_BASE + k, X0 + (k / (N_BASE - 1)) * (X1 - X0), YB - 0.025, 0, 0, 0, 0, 0);
    }

    // Colonne: gli anni passati restano accesi, quello in corso e' il piu' luminoso e cresce
    // mentre l'anno scorre; quelli a venire non ci sono ancora.
    const show = ramp(bar, 0.3, 1.2);
    const head = year - Y0;
    const cur = Math.min(NY - 1, Math.floor(head + 1e-6));
    const done = ramp(bar, 11.5, 12.3);
    for (let k = 0; k < N_BAR; k++) {
      const v = bars[k];
      const i = v[2];
      const idx = I_BAR + k;
      if (i > cur || show <= 0) { P.size[idx] = 0; continue; }
      const isCur = i === cur && done < 1;
      if (isCur && i > 0 && v[3] > (head - cur) * 3 + 0.08) { P.size[idx] = 0; continue; }
      let b = isCur ? 0.8 + 0.45 * kick : 0.36 + 0.12 * kick;
      // le colonne rimbalzano dalla base sulla cassa, quella dell'anno in corso di piu'
      P.pos[idx * 3 + 1] = YB + (v[1] - YB) * (1 + move * kick * (isCur ? 0.2 : 0.09));
      if (i === record && done > 0) b = lerp(b, 0.85 + 0.4 * kick, done);
      if (v[4]) b += 0.3;
      b *= show;
      paint(P, idx, RR * b, RG * b, RB * b, isCur ? 0.026 : 0.021);
    }
    // Limite di 1,5 °C: tratteggiato; linea di base continua.
    const bLim = (0.34 + 0.2 * kick) * show;
    for (let k = 0; k < N_LIM; k++) paint(P, I_LIM + k, WR * bLim, WG * bLim, WB * bLim, (k >> 2) % 2 === 0 ? 0.016 : 0);
    for (let k = 0; k < N_BASE; k++) paint(P, I_BASE + k, WR * 0.3 * show, WG * 0.3 * show, WB * 0.3 * show, 0.014);
    dust(ctx, I_DUST, n);

    // La camera arretra e scende un poco: il mondo sopra, il grafico sotto.
    ctx.cam.x = 0; ctx.cam.y = -0.4; ctx.cam.z = 7.9;
    ctx.cam.lx = 0; ctx.cam.ly = -0.4; ctx.cam.lz = 0;
    ctx.trail = 0.62;

    ctx.labels.push({ x: X0, y: yT(1.5) + 0.09, text: 'limite 1,5 °C', align: 'left', alpha: show });
    for (const yr of TICKS) ctx.labels.push({ x: xOf(yr - Y0), y: YB - 0.16, text: String(yr), alpha: show * (yr - Y0 <= cur ? 1 : 0.45) });
    // Il valore dell'anno in corso sta sopra la sua colonna; a serie finita passa all'anno record.
    const at = done >= 0.5 ? record : cur;
    const x = xOf(at);
    ctx.labels.push({
      // se la colonna arriva a ridosso della riga del limite, il valore le sta sopra, non in mezzo
      x, y: yT(tempOf(at)) > yT(1.5) - 0.34 ? yT(1.5) + 0.2 : yT(tempOf(at)) + 0.17, red: true, big: true, alpha: show,
      text: `${done >= 0.5 ? 'record ' : ''}${Y0 + at} · +${fmtIt(tempOf(at), 2)} °C`,
      align: x < X0 + 0.9 ? 'left' : x > X1 - 0.9 ? 'right' : 'center',
    });
    ctx.readout = '';
  };
}

// ── 4 · Il mare ──────────────────────────────────────────────────────────────
// Stesso globo: le terre si spengono, il mare mostra la sua anomalia (GLORYS12) e le correnti
// vere trascinano scie di luce. Poi l'anello dice dove va il calore: 89% in mare, 1% in aria.
function makeOcean(g, atlas) {
  const tlon = new Float32Array(N_TRACE), tlat = new Float32Array(N_TRACE), tage = new Float32Array(N_TRACE);
  for (let k = 0; k < N_TRACE; k++) { tlon[k] = Math.random() * 360 - 180; tlat[k] = Math.random() * 150 - 75; tage[k] = Math.random(); }
  const cur = [0, 0];
  const [OCEAN, LAND, ICE] = ENERGY_BUDGET.splits.map((s) => s.pct / 100);
  const D2R = Math.PI / 180;

  return function fill(ctx) {
    const { P, bar, spin, kick, dt, move, n } = ctx;
    g.prepare();
    g.setYaw(spin, ctx.eye, 0.08 * move * ctx.snare * ctx.sign);
    g.R = GLOBE_R * (1 + 0.05 * move * kick);
    const lift = 0.16 * move * kick;
    const year = 1993 + 32 * ramp(ctx.step, 0.8, 8.2);
    const fr = g.bracket(g.sea, year);
    const mask = g.seaMask;
    const o = g.o;
    const hot = 0.9 + 0.3 * kick;

    g.sphere(ctx, (i, facing) => {
      if (!fr || !mask[i]) {
        // Terra (o mappa assente): un'ombra appena visibile.
        const b = (fr ? 0.03 : 0.12) * facing;
        o.r = WR * b; o.g = WG * b; o.b = WB * b; o.s = 0.017;
        return;
      }
      anomaly(o, fr.a[i] + (fr.b[i] - fr.a[i]) * fr.mix, facing, IR * 0.13, IG * 0.13, IB * 0.13, hot, lift);
    });

    // Correnti: ogni scia segue il campo u, v reale (velocita' esagerata per vederla).
    const speed = 11 * (1 + 0.8 * kick);
    for (let k = 0; k < N_TRACE; k++) {
      const i = I_TRACE + k;
      atlas.sampleCurrent(tlon[k], tlat[k], cur);
      const spd = Math.abs(cur[0]) + Math.abs(cur[1]);
      tage[k] += dt * 0.25;
      if (tage[k] > 1 || (spd < 0.015 && Math.random() < 0.2)) {
        tlon[k] = Math.random() * 360 - 180; tlat[k] = Math.random() * 150 - 75; tage[k] = 0;
      } else {
        tlon[k] += (cur[0] * speed * dt) / Math.max(0.25, Math.cos(tlat[k] * D2R));
        tlat[k] = Math.max(-78, Math.min(78, tlat[k] + cur[1] * speed * dt));
        if (tlon[k] > 180) tlon[k] -= 360; else if (tlon[k] < -180) tlon[k] += 360;
      }
      const cl = Math.cos(tlat[k] * D2R);
      const facing = g.turn(cl * Math.sin(tlon[k] * D2R), Math.sin(tlat[k] * D2R), cl * Math.cos(tlon[k] * D2R));
      const life = tage[k] * (1 - tage[k]) * 4;
      const b = spd < 0.015 ? 0 : life * Math.min(1, 0.25 + spd * 1.8) * 0.5 * facing;
      const R = g.R * 1.012;
      put(P, i, g.nx * R, g.ny * R + GLOBE_Y, g.nz * R, lerp(IR, WR, 0.5) * b, lerp(IG, WG, 0.5) * b, lerp(IB, WB, 0.5) * b, b > 0 ? 0.017 : 0);
    }

    // Anello: dove finisce il calore in eccesso.
    const ringFill = smooth(ramp(bar, 8.6, 10.6));
    const E1 = OCEAN, E2 = OCEAN + LAND, E3 = OCEAN + LAND + ICE, GAP = 0.0025;
    const bSea = 0.5 + 0.2 * kick, bAir = 1.1 + 0.4 * kick;
    g.ring(ctx, (f) => {
      const gap = (f > E1 - GAP && f < E1 + GAP) || (f > E2 - GAP && f < E2 + GAP) || (f > E3 - GAP && f < E3 + GAP);
      if (f > ringFill || ringFill <= 0 || gap) { o.r = o.g = o.b = 0; o.s = 0; return; }
      if (f < E1) { o.r = IR * bSea; o.g = IG * bSea; o.b = IB * bSea; o.s = 0.03; }
      else if (f < E3) { o.r = WR * 0.3; o.g = WG * 0.3; o.b = WB * 0.3; o.s = 0.02; }
      else { o.r = RR * bAir; o.g = RG * bAir; o.b = RB * bAir; o.s = 0.05; }
    }, 1 + 0.04 * move * ctx.snare);
    dust(ctx, I_TRACE + N_TRACE, n);

    ctx.trail = 0.8;
    const la = ramp(bar, 10.3, 11);
    g.ringLabel(ctx, OCEAN / 2, `mare ${Math.round(OCEAN * 100)}%`, la);
    g.ringLabel(ctx, 0.995, 'aria 1%', la, true);
    ctx.readout = bar < 8.6 ? `${Math.floor(year)}` : `calore in eccesso · ${ENERGY_BUDGET.totalHeatZJ} ZJ dal 1971`;
  };
}

// ── 5 · Dove finisce ─────────────────────────────────────────────────────────
// Il fiume della CO₂ emessa in un anno si divide in tre: meta' resta nell'aria (rossa),
// il resto lo assorbono terra e mare e svanisce. Poi il controfattuale: senza pozzi resta tutto.
function makeFlow() {
  const N_FLOW = 30000;
  const SH = [CARBON_BUDGET.atmosphere, CARBON_BUDGET.land, CARBON_BUDGET.ocean].map((v) => v / CARBON_BUDGET.total);
  const CUM = [0, SH[0], SH[0] + SH[1]];
  const TH = 1.1, TOP = 0.78;
  const CEN = [1.3, -0.1, -1.0];
  // Controfattuale: i due pozzi risalgono e si accodano sotto il ramo dell'aria.
  const CF = [CEN[0], CEN[0] - (SH[0] + SH[1]) * TH * 0.5, CEN[0] - (SH[0] + SH[2]) * TH * 0.5 - SH[1] * TH];
  const X_IN = -4.4, X_LEN = 8.8;
  let phase = 0;

  return function fill(ctx) {
    const { P, r1, r2, r3, bar, t, dt, kick, half, move, n } = ctx;
    // Il fiume avanza a ondate: quasi fermo fra un colpo e l'altro, uno scatto sulla cassa.
    phase += dt * lerp(0.085 + 0.06 * half, 0.04 + 0.26 * kick, move);
    // Sul rullante un'increspatura scende a valle; sulla cassa il fiume si allarga.
    const ripAt = X_IN + X_LEN * Math.min(1, ctx.snareAge / 1.2);
    const rip = 0.13 * move * ctx.snare * ctx.sign;
    const swell = 1 + 0.07 * move * kick;
    const cf = smooth(ramp(bar, 9.4, 11)) * (1 - smooth(ramp(bar, 15, 16)));
    const wob = t * 1.6;

    for (let i = 0; i < N_FLOW; i++) {
      const q = i / N_FLOW;
      const br = q < CUM[1] ? 0 : q < CUM[2] ? 1 : 2;
      let u = r2[i] + phase * (0.75 + 0.5 * r3[i]);
      u -= Math.floor(u);
      const x = X_IN + u * X_LEN;
      const sx = (x + 1.7) / 2.6;
      const s = sx <= 0 ? 0 : sx >= 1 ? 1 : sx * sx * (3 - 2 * sx);
      const w = r1[i];
      const yTrunk = TOP - (CUM[br] + w * SH[br]) * TH;
      let yBranch = CEN[br] + (0.5 - w) * SH[br] * TH;
      let sink = 0;
      if (br > 0) {
        yBranch += (CF[br] - CEN[br]) * cf;
        const kx = (x - 1.2) / 2.2;
        sink = (kx <= 0 ? 0 : kx >= 1 ? 1 : kx * kx * (3 - 2 * kx)) * (1 - cf);
      }
      const y = 0.2 + (yTrunk + (yBranch - yTrunk) * s - 0.2) * swell + 0.022 * Math.sin(x * 4 + wob + i * 0.7) - sink * 0.22
        + rip * bump(x - ripAt, 0.7);
      const hot = br === 0 ? s : cf * s;
      const edge = u < 0.05 ? u * 20 : u > 0.95 ? (1 - u) * 20 : 1;
      const b = (0.3 + 0.3 * kick * r3[i] + 0.12 * hot) * edge * (1 - sink);
      const cool = br > 0 ? s * 0.7 * (1 - cf) : 0;
      const j = i * 3;
      P.pos[j] = x; P.pos[j + 1] = y; P.pos[j + 2] = (r3[i] - 0.5) * 0.3;
      const nr = WR + (IR - WR) * cool, ng = WG + (IG - WG) * cool, nb = WB + (IB - WB) * cool;
      P.col[j] = (nr + (RR - nr) * hot) * b; P.col[j + 1] = (ng + (RG - ng) * hot) * b; P.col[j + 2] = (nb + (RB - nb) * hot) * b;
      P.size[i] = 0.022;
    }
    dust(ctx, N_FLOW, n);

    ctx.cam.x = Math.sin(t * 0.1) * 0.25; ctx.cam.y = 0.15; ctx.cam.ly = 0.15;
    ctx.trail = 0.88;

    const la = ramp(bar, 1.6, 2.6) * (1 - cf);
    const pct = (v) => `${Math.round(v * 100)}%`;
    ctx.labels.push({ x: 3.55, y: CEN[0] + SH[0] * TH * 0.5 + 0.14, text: `aria ${pct(SH[0])}`, align: 'right', alpha: la, red: true });
    ctx.labels.push({ x: 3.55, y: CEN[1] + SH[1] * TH * 0.5 + 0.14, text: `terra ${pct(SH[1])}`, align: 'right', alpha: la });
    ctx.labels.push({ x: 3.55, y: CEN[2] + SH[2] * TH * 0.5 + 0.14, text: `mare ${pct(SH[2])}`, align: 'right', alpha: la });
    ctx.readout = cf > 0.02
      ? `senza pozzi · ${Math.round(lerp(CARBON_BUDGET.observed2025, CARBON_BUDGET.counterfactual2025, cf))} ppm`
      : `${fmtIt(CARBON_BUDGET.total, 1)} Gt CO₂ l’anno`;
  };
}

// ── 6 · Chi emette ───────────────────────────────────────────────────────────
// Sette colonne di LED come un VU-meter. Tre letture degli stessi paesi: oggi, a testa,
// dal 1850. La colonna piu' alta e' rossa; le classifiche si ribaltano a tempo.
function makeEmitters() {
  const COLS = 14, ROWS = 66, PITCH = 0.042, Y0 = -1.32, SPACING = 1.02;
  const NC = EMITTERS.length;
  const CELLS = NC * COLS * ROWS;
  const READS = [
    { key: 'share2024', unit: '%', label: '2024 · quota delle emissioni mondiali' },
    { key: 'perCapita', unit: ' t', label: '2024 · tonnellate di CO₂ a testa' },
    { key: 'cumulative', unit: '%', label: '1850–2024 · quota delle emissioni cumulate' },
  ].map((r) => {
    const max = Math.max(...EMITTERS.map((e) => e[r.key]));
    return { ...r, max, top: EMITTERS.findIndex((e) => e[r.key] === max) };
  });
  const SEG = 16 / READS.length;
  const val = new Float32Array(NC), hgt = new Float32Array(NC);
  const xOf = (c) => (c - (NC - 1) / 2) * SPACING;

  return function fill(ctx) {
    const { P, r3, bar, t, kick, hat, move, n } = ctx;
    const ri = Math.min(READS.length - 1, Math.floor(bar / SEG));
    const rd = READS[ri];
    const k = smooth(ramp(bar - ri * SEG, 0, 1.1));
    for (let c = 0; c < NC; c++) {
      const prev = ri > 0 ? EMITTERS[c][READS[ri - 1].key] / READS[ri - 1].max : 0;
      val[c] = lerp(prev, EMITTERS[c][rd.key] / rd.max, k);
      // Il colpo di cassa fa saltare la cima, come l'ago di un VU-meter.
      hgt[c] = val[c] * (ROWS - 1) + kick * (0.6 + 1.6 * r3[c]);
    }

    if (ctx.fresh) {
      // Ogni punto ha la sua cella; i punti in piu' riposano spenti sotto la prima copia.
      for (let i = 0; i < n; i++) {
        const cell = i % CELLS;
        const row = Math.floor((cell % (COLS * ROWS)) / COLS);
        put(P, i, xOf(Math.floor(cell / (COLS * ROWS))) + ((cell % COLS) - (COLS - 1) / 2) * PITCH, Y0 + row * PITCH, 0, 0, 0, 0, 0);
      }
    }
    const redCol = k > 0.5 ? rd.top : -1;
    // Sul rullante le colonne si piegano di lato come canne, una di qua e una di la'.
    const sway = 0.11 * move * ctx.snare * ctx.sign;
    for (let c = 0, i = 0; c < NC; c++) {
      const h = hgt[c];
      const red = c === redCol;
      const cr = red ? RR : WR, cg = red ? RG : WG, cb = red ? RB : WB;
      const x0 = xOf(c) - ((COLS - 1) / 2) * PITCH;
      const lean = sway * (c % 2 ? 1 : -1);
      for (let row = 0; row < ROWS; row++) {
        // Una riga buia ogni sei: i segmenti dello strumento.
        const b = row % 6 === 5 ? 0 : row > h ? -1 : (0.55 + 0.35 * (row / (h > 1 ? h : 1))) * (row > h - 1.5 ? 1.6 + 0.6 * hat : 1);
        const xr = x0 + lean * (row / ROWS) * (row / ROWS);
        for (let col = 0; col < COLS; col++, i++) {
          P.pos[i * 3] = xr + col * PITCH;
          if (b === 0) P.size[i] = 0;
          else if (b < 0) paint(P, i, WR * 0.045, WG * 0.045, WB * 0.045, 0.02);
          else paint(P, i, cr * b, cg * b, cb * b, 0.03);
        }
      }
    }

    ctx.cam.x = Math.sin(t * 0.13) * 0.18; ctx.cam.y = 0.12; ctx.cam.ly = 0.12;
    ctx.trail = 0.7;

    const la = ramp(bar, 0.9, 1.6);
    for (let c = 0; c < NC; c++) {
      const prev = ri > 0 ? EMITTERS[c][READS[ri - 1].key] : 0;
      const v = lerp(prev, EMITTERS[c][rd.key], k);
      ctx.labels.push({ x: xOf(c), y: Y0 - 0.13, text: EMITTERS[c].name, alpha: la });
      ctx.labels.push({
        x: xOf(c), y: Y0 + val[c] * (ROWS - 1) * PITCH + 0.2, text: `${fmtIt(v, 1)}${rd.unit}`,
        alpha: la, red: c === redCol,
      });
    }
    ctx.readout = rd.label;
  };
}

// ── 7 · Quanto resta ─────────────────────────────────────────────────────────
// 170 quadrati di luce: ognuno e' un miliardo di tonnellate di CO₂ che si possono ancora
// emettere per restare sotto 1,5 °C. Si spengono fino a oggi, poi al ritmo attuale fino a zero.
function makeBudget() {
  const GX = 17, GY = 10, CELL = 0.33, DOTS = 6, DP = 0.046, CY = 0.3;
  const TOTAL = GX * GY;               // = BUDGET_15.gt
  const PER = DOTS * DOTS;
  const LIT = TOTAL * PER;
  const TOP = CY + ((GY - 1) / 2) * CELL;
  const LEFT = -((GX - 1) / 2) * CELL;

  return function fill(ctx) {
    const { P, bar, t, kick, hat, move, n } = ctx;
    const yearsIn = Math.max(0, (Date.now() - Date.UTC(BUDGET_15.fromYear, 0, 1)) / (365.25 * 864e5));
    const today = Math.min(TOTAL, yearsIn * BUDGET_15.perYear);
    // (a passi: i quadrati bruciano a raffiche, una a ogni colpo)
    const sb = ctx.step;
    const burned = sb < 8.5
      ? today * smooth(ramp(sb, 2.4, 5.4))
      : lerp(today, TOTAL, Math.pow(ramp(sb, 8.5, 15), 1.15));
    const cur = Math.floor(burned);

    if (ctx.fresh) {
      for (let i = 0; i < n; i++) {
        const d = i % LIT;
        const cell = Math.floor(d / PER);
        const dd = d % PER;
        put(P, i,
          LEFT + (cell % GX) * CELL + ((dd % DOTS) - (DOTS - 1) / 2) * DP,
          TOP - Math.floor(cell / GX) * CELL + (Math.floor(dd / DOTS) - (DOTS - 1) / 2) * DP,
          0, 0, 0, 0, 0);
      }
    }
    const bLit = 0.6 + 0.28 * kick;
    // Sulla cassa i quadrati rimasti si gonfiano (quello che brucia di piu'); sul rullante la
    // riga dove si sta bruciando rabbrividisce di lato.
    const pump = 1 + 0.2 * move * kick;
    const curRow = Math.floor(cur / GX);
    const shiver = 0.08 * move * ctx.snare * ctx.sign;
    for (let cell = 0, i = 0; cell < TOTAL; cell++) {
      let r, g, b, s, k = 1;
      if (cell < cur) {
        // Brace: quello che e' gia' stato emesso.
        const e = 0.16 + 0.06 * Math.sin(t * 2 + cell * 1.3);
        r = RR * e; g = RG * e; b = RB * e; s = 0.026;
      } else if (cell === cur && burned < TOTAL) {
        const e = 1.7 - (burned - cur) * 1.1 + 0.5 * hat;
        r = RR * e; g = RG * e; b = RB * e; s = 0.04; k = 1 + 0.45 * move * kick;
      } else { r = WR * bLit; g = WG * bLit; b = WB * bLit; s = 0.03; k = pump; }
      const row = Math.floor(cell / GX);
      const cx = LEFT + (cell % GX) * CELL + (row === curRow ? shiver : 0);
      const cy = TOP - row * CELL;
      for (let d = 0; d < PER; d++, i++) {
        const j = i * 3;
        P.pos[j] = cx + ((d % DOTS) - (DOTS - 1) / 2) * DP * k;
        P.pos[j + 1] = cy + (Math.floor(d / DOTS) - (DOTS - 1) / 2) * DP * k;
        paint(P, i, r, g, b, s);
      }
    }

    ctx.cam.x = Math.sin(t * 0.11) * 0.2; ctx.cam.y = 0.12; ctx.cam.ly = 0.12;
    ctx.trail = 0.76;

    ctx.labels.push({ x: LEFT - 0.13, y: TOP + 0.3, text: '1 quadrato = 1 Gt CO₂', align: 'left', alpha: ramp(bar, 1.5, 2.5) });
    const date = BUDGET_15.fromYear + burned / BUDGET_15.perYear;
    const yr = Math.floor(date);
    const left = Math.round(TOTAL - burned);
    ctx.readout = left > 0
      ? `${MONTHS[Math.min(11, Math.floor((date - yr) * 12))]} ${yr} · restano ${left} Gt CO₂`
      : `${yr} · budget esaurito`;
  };
}

// ── 8 · Zero ─────────────────────────────────────────────────────────────────
// Il globo torna bianco e un sole gli gira attorno. L'anello e' la manopola delle emissioni:
// scende fino a zero, e quando arriva a zero si chiude in bianco.
function makeZero(g) {
  return function fill(ctx) {
    const { bar, spin, kick, move, n } = ctx;
    g.prepare();
    // Il mondo batte finche' si emette: man mano che le emissioni scendono il battito si
    // spegne, e a zero resta un respiro lento. La febbre che passa.
    const fever = 1 - smooth(ramp(bar, 9, 13));
    const breath = 0.5 - 0.5 * Math.cos(spin * Math.PI);
    g.setYaw(spin, ctx.eye, 0.08 * move * ctx.snare * ctx.sign * fever);
    g.R = GLOBE_R * (1 + move * (0.055 * kick * fever + 0.014 * breath * (1 - fever)));
    const sun = bar * (TAU / 8) + 1.2;
    const lx = Math.sin(sun) * 0.95, ly = 0.25, lz = Math.cos(sun) * 0.95;
    const land = g.land;
    const o = g.o;
    const beat = 0.12 * kick;

    g.sphere(ctx, (i, facing) => {
      const d = g.nx * lx + g.ny * ly + g.nz * lz;
      const lam = d > 0 ? d * Math.sqrt(d) : 0;
      const isLand = land ? land[i] : 0;
      const b = (isLand ? 0.26 + lam + beat : 0.05 + 0.2 * lam) * facing;
      o.r = WR * b; o.g = WG * b; o.b = WB * b; o.s = isLand ? 0.025 : 0.018;
    });

    const emis = 1 - smooth(ramp(bar, 9, 13));
    const zero = bar >= 13;
    const closed = zero ? 0.25 + 0.7 * Math.exp(-(bar - 13) * 1.1) : 0;
    const show = ramp(bar, 0.5, 1.5);
    const bLit = (0.5 + 0.25 * kick) * show;
    g.ring(ctx, (f) => {
      if (zero) { o.r = WR * closed; o.g = WG * closed; o.b = WB * closed; o.s = 0.026; return; }
      const lit = f < emis;
      const b = lit ? bLit : 0.12 * show;
      if (lit) { o.r = RR * b; o.g = RG * b; o.b = RB * b; } else { o.r = WR * b; o.g = WG * b; o.b = WB * b; }
      o.s = lit ? 0.03 : 0.016;
    }, 1 + 0.04 * move * ctx.snare * fever);
    dust(ctx, I_TRACE, n);

    ctx.trail = 0.62;
    ctx.readout = zero ? 'emissioni nette · zero' : `emissioni · ${fmtIt(CARBON_BUDGET.total * emis, 1)} Gt CO₂ l’anno`;
  };
}

export function buildScenes(atlas) {
  const globe = makeGlobe(atlas);
  return [
    { id: 'ice', fill: makeIce() },
    { id: 'pair', fill: makePair() },
    { id: 'air', fill: makeAir(globe) },
    { id: 'ocean', fill: makeOcean(globe, atlas) },
    { id: 'flow', fill: makeFlow() },
    { id: 'emitters', fill: makeEmitters() },
    { id: 'budget', fill: makeBudget() },
    { id: 'zero', fill: makeZero(globe) },
  ];
}
