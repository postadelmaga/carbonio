// Le frasi dello show non sono testo sopra l'animazione: le compongono gli stessi punti luce.
// Qui una frase diventa una posizione per ogni punto: la si disegna grande su una tela nascosta,
// si guarda quali pixel sono accesi e ci si distribuiscono sopra i punti, in modo uniforme.
// Il filtro ASCII del motore fa il resto: ogni lettera esce fatta di piccoli caratteri.

// Il riquadro della frase nel mondo dello show (la camera sta a z = 7,2 e vede ±4 × ±2,27).
export const TEXT_BOX = { w: 7.2, h: 3.3, cy: 0.2 };

const CW = 1440;
const CH = 660;
const FONT = '"Archivo", system-ui, sans-serif';
const cache = new Map();
let canvas = null;

// Finche' il carattere non e' arrivato la tela userebbe quello di sistema: quando arriva,
// le frasi gia' preparate si buttano e chi le sta mostrando le rifa' (guarda fontEpoch).
let epoch = 0;
export const fontEpoch = () => epoch;
export const fontReady = typeof document !== 'undefined' && document.fonts?.load
  ? document.fonts.load(`700 100px ${FONT}`).then(() => { cache.clear(); epoch++; }, () => {})
  : Promise.resolve();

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

// lines: righe gia' in maiuscolo · red: indici delle righe rosse · n: quanti punti.
// Restituisce, per punto: x, y nel mondo, nx/ny in −1..1 dentro il riquadro, la parola a cui
// appartiene (in ordine di lettura) e se e' rosso; piu' il numero di parole e l'area accesa.
// deco 'leader': la cifra della coda di pellicola, enorme, dentro il mirino (due cerchi e la croce).
export function textPoints(lines, red, n, deco = '') {
  const key = `${n}|${deco}|${red.join(',')}|${lines.join('\n')}`;
  const hit = cache.get(key);
  if (hit) return hit;
  // Ogni frase pesa quasi un megabyte: se ne tengono le ultime, le piu' vecchie si rifanno.
  if (cache.size >= 40) cache.delete(cache.keys().next().value);

  canvas ||= document.createElement('canvas');
  canvas.width = CW;
  canvas.height = CH;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000';
  g.fillRect(0, 0, CW, CH);
  g.fillStyle = '#fff';
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  if ('letterSpacing' in g) g.letterSpacing = '0.03em';

  // Il corpo piu' grande che fa stare la riga piu' lunga in larghezza e tutte le righe in altezza.
  const LH = 1.0;                                   // interlinea in em: sono tutte maiuscole
  g.font = `700 100px ${FONT}`;
  let widest = 1;
  for (const l of lines) widest = Math.max(widest, g.measureText(l).width);
  const leader = deco === 'leader';
  const px = leader
    ? Math.floor(CH * 0.74)
    : Math.floor(Math.min((CW * 0.95 * 100) / widest, (CH * 0.94) / (lines.length * LH), CH * 0.42));
  g.font = `700 ${px}px ${FONT}`;
  const cap = g.measureText('H').actualBoundingBoxAscent || px * 0.7;
  const lh = px * LH;
  const top = (CH - lines.length * lh) / 2;

  // Per ogni riga: dove comincia e dove finisce ogni parola, per sapere a quale appartiene un pixel.
  const rows = [];
  let words = 0;
  lines.forEach((line, li) => {
    const w = g.measureText(line).width;
    const x0 = (CW - w) / 2;
    const base = top + li * lh + lh / 2 + cap / 2;
    g.fillText(line, x0, base);
    const ends = [];                                // fine di ogni parola (a meta' dello spazio dopo)
    const parts = line.split(' ');
    let prefix = '';
    parts.forEach((part, pi) => {
      prefix += (pi ? ' ' : '') + part;
      const end = x0 + g.measureText(prefix).width + (pi < parts.length - 1 ? g.measureText(' ').width / 2 : 1e9);
      ends.push(end);
    });
    rows.push({ ends, first: words, red: red.includes(li) });
    words += parts.length;
  });

  if (leader) {
    g.strokeStyle = '#fff';
    g.lineWidth = 5;
    for (const r of [CH * 0.45, CH * 0.37]) { g.beginPath(); g.arc(CW / 2, CH / 2, r, 0, Math.PI * 2); g.stroke(); }
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, CH / 2); g.lineTo(CW, CH / 2);
    g.moveTo(CW / 2, 0); g.lineTo(CW / 2, CH);
    g.stroke();
  }

  const img = g.getImageData(0, 0, CW, CH).data;
  const lit = [];
  for (let y = 0; y < CH; y++) {
    for (let x = 0; x < CW; x++) if (img[(y * CW + x) * 4] > 127) lit.push(y * CW + x);
  }

  const out = {
    x: new Float32Array(n), y: new Float32Array(n), nx: new Float32Array(n), ny: new Float32Array(n),
    word: new Uint8Array(n), red: new Uint8Array(n), words: Math.max(1, words),
    area: (lit.length / (CW * CH)) * TEXT_BOX.w * TEXT_BOX.h,
  };
  if (!lit.length) { cache.set(key, out); return out; }

  // Un punto ogni tanti pixel accesi, in ordine, cosi' la luce e' uniforme; poi le posizioni si
  // mescolano fra i punti, cosi' nessun pezzo di figura finisce tutto nella stessa lettera.
  const rnd = mulberry32(lit.length * 31 + n);
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = order[i]; order[i] = order[j]; order[j] = t;
  }
  for (let s = 0; s < n; s++) {
    const p = lit[Math.min(lit.length - 1, Math.floor(((s + rnd()) * lit.length) / n))];
    const pxX = (p % CW) + rnd();
    const pxY = Math.floor(p / CW) + rnd();
    const i = order[s];
    const row = rows[Math.max(0, Math.min(rows.length - 1, Math.floor((pxY - top) / lh)))];
    let w = 0;
    while (w < row.ends.length - 1 && pxX > row.ends[w]) w++;
    out.nx[i] = (pxX / CW) * 2 - 1;
    out.ny[i] = 1 - (pxY / CH) * 2;
    out.x[i] = out.nx[i] * TEXT_BOX.w * 0.5;
    out.y[i] = out.ny[i] * TEXT_BOX.h * 0.5 + TEXT_BOX.cy;
    out.word[i] = row.first + w;
    out.red[i] = row.red ? 1 : 0;
  }
  cache.set(key, out);
  return out;
}
