// La regia delle figure. Fra una frase e l'altra la figura resta in scena una decina di battute:
// qui si decide come la si guarda. La camera non sta mai ferma (ogni inquadratura e' una
// carrellata lenta) e a ogni frase musicale di 4 battute stacca su un'inquadratura nuova;
// sullo stacco la figura si rompe e si ricompone, e nell'ultima battuta prima della frase
// finale si carica.
//
// Tutto dipende solo dalla battuta: mettendo in pausa o saltando avanti e indietro, la stessa
// battuta da' sempre la stessa inquadratura.

export const PHRASE = 4;            // battute fra uno stacco e l'altro
const BREAK_AFTER = 0.4;            // battute che la figura impiega a ricomporsi dopo lo stacco
const BREAK_BEFORE = 0.25;          // battute di tremito prima dello stacco
const CHARGE = 1;                   // battute di carica prima che la figura lasci la scena

// Un'inquadratura e' un modo di spostare la camera che la scena dichiara, non una posizione
// assoluta: cosi' i movimenti propri delle scene (l'arretramento sulla punta del ghiaccio)
// restano. Ogni voce e' [inizio, fine] dell'inquadratura:
//   yaw    gradi attorno alla figura, positivo = la camera va a destra
//   pitch  gradi, positivo = la camera sale e guarda dall'alto
//   dist   distanza, in frazione di quella della scena (0,5 = a meta' strada)
//   px, py di quanto si sposta il punto guardato
//   roll   gradi d'inclinazione dell'orizzonte
// La prima inquadratura di ogni scena e' quasi frontale: e' quella in cui il grafico si legge.
const SHOTS = {
  ice: [
    { yaw: [-6, 5], dist: [1.05, 0.97] },
    // la camera corre accanto alla testa della scansione
    { yaw: [-32, 6], pitch: [-4, -3], dist: [0.78, 0.95], px: [-0.5, 0.6], py: [0, 0.6] },
    // la punta rossa in primo piano, 800 mila anni che si perdono in fondo
    { yaw: [34, 24], pitch: [-8, -5], dist: [1, 0.92], px: [0.3, 0.6], py: [0.45, 0.45], roll: [-3, -3] },
  ],
  pair: [
    { yaw: [-6, 6], dist: [1.05, 0.96] },
    // carrello stretto sulla testa delle colonne che crescono
    { yaw: [-26, -10], pitch: [3, 3], dist: [0.6, 0.64], px: [0.7, 2.2], py: [-0.3, -0.15] },
    // tutto il grafico di sbieco, dal lato dove fa piu' caldo
    { yaw: [36, 22], pitch: [-6, -3], dist: [0.95, 0.84], px: [0.5, 0.3], roll: [2.5, 2.5] },
  ],
  air: [
    { yaw: [-5, 5], dist: [1.04, 0.97] },
    // giro attorno al mondo, da vicino
    { yaw: [-28, 28], pitch: [8, 8], dist: [0.72, 0.64], py: [0.75, 0.75] },
    // dal basso: le colonne degli anni davanti, il mondo che incombe
    { yaw: [14, -10], pitch: [-16, -12], dist: [0.74, 0.66], py: [-0.5, -0.45] },
  ],
  ocean: [
    { yaw: [-8, 6], dist: [0.74, 1] },
    // giro largo: l'anello del calore si riempie
    { yaw: [-30, 28], pitch: [10, 4], dist: [0.95, 0.9] },
    // a pelo d'acqua, sulle correnti
    { yaw: [30, 12], pitch: [-8, -8], dist: [0.54, 0.48], px: [0.5, 0.3], py: [0.45, 0.45] },
  ],
  flow: [
    { yaw: [-6, 6], dist: [1.04, 0.97] },
    // dentro la corrente, guardando a valle
    { yaw: [-48, -30], pitch: [6, 4], dist: [0.72, 0.66], px: [-0.6, 0.8] },
    // dalla foce, controcorrente
    { yaw: [18, 28], pitch: [-4, -4], dist: [0.66, 0.58], px: [1.2, 1.2], roll: [3, 3] },
  ],
  emitters: [
    { yaw: [-6, 6], dist: [1.04, 0.97] },
    // dal basso e di lato: le colonne come grattacieli
    { yaw: [-34, -18], pitch: [-8, -8], dist: [0.92, 0.84], px: [-0.5, -0.2] },
    { yaw: [24, 40], pitch: [-4, 6], dist: [0.78, 0.72], roll: [-3, -3] },
  ],
  budget: [
    { yaw: [-6, 6], dist: [1.04, 0.97] },
    // radente, dal basso: un campo di luci che si spegne dal fondo
    { yaw: [-18, 18], pitch: [-52, -44], dist: [0.72, 0.72], py: [-0.5, -0.5] },
    // sugli ultimi quadrati rimasti
    { yaw: [22, 14], pitch: [-6, -6], dist: [0.5, 0.44], px: [1.5, 1.7], py: [-0.9, -1] },
  ],
  zero: [
    { yaw: [-8, 6], dist: [0.88, 1], py: [0.23, 0.12] },
    { yaw: [32, -32], pitch: [12, 6], dist: [1, 0.95], py: [0.2, 0.2] },
    { yaw: [-10, 10], pitch: [-18, -14], dist: [1, 0.8], py: [0.1, 0.1] },
  ],
};

// Varianti della frontale, uguali per tutte le scene: poco angolo, il grafico si legge ancora.
const EXTRA = [
  { yaw: [11, -9], pitch: [4, 4], dist: [0.9, 0.86] },
  { yaw: [-13, 10], pitch: [-5, -5], dist: [0.84, 0.9] },
  { yaw: [8, 14], pitch: [6, 2], dist: [0.94, 0.88] },
];

// Le battute (della scena) in cui si stacca, per una figura in scena da `from` a `to`.
// Cadono sui multipli di 4, cioe' sulla frase musicale; il primo mai prima di tre battute
// dall'ingresso (la figura deve avere il tempo di farsi leggere), l'ultimo mai a meno di una
// battuta dall'uscita.
export function cutsOf(from, to) {
  const out = [];
  for (let c = Math.ceil((from + 3) / PHRASE) * PHRASE; c < to - 1; c += PHRASE) out.push(c);
  return out;
}

// A che punto della regia e' la figura alla battuta `bar`.
//   shot    quale inquadratura (0 = la prima, frontale)
//   k       0..1 quanto dell'inquadratura e' passato
//   brk     0..1 quanto la figura e' rotta (trema prima dello stacco, esplode e si ricompone dopo)
//   charge  0..1 la carica dell'ultima battuta
//   rate    quanti colpi per quarto: 1 di norma, 2 e poi 4 durante la carica (la rullata)
export function direct(from, to, bar, out = {}) {
  const cuts = cutsOf(from, to);
  let shot = 0;
  while (shot < cuts.length && bar >= cuts[shot]) shot++;
  const a = shot ? cuts[shot - 1] : from;
  const b = shot < cuts.length ? cuts[shot] : to;
  out.shot = shot;
  out.count = cuts.length + 1;                     // quante inquadrature ha questa figura
  out.k = Math.min(1, Math.max(0, (bar - a) / (b - a)));
  const since = shot ? bar - a : Infinity;
  const until = shot < cuts.length ? b - bar : Infinity;
  let brk = 0;
  if (since < BREAK_AFTER) { const u = 1 - since / BREAK_AFTER; brk = u * u * u; }
  else if (until < BREAK_BEFORE) { const u = 1 - until / BREAK_BEFORE; brk = 0.22 * u * u; }
  out.brk = brk;
  out.fresh = since < BREAK_AFTER;                 // si e' appena staccato
  const left = to - bar;
  const c = left < CHARGE && left >= 0 ? 1 - left / CHARGE : 0;
  out.charge = c * c;
  out.rate = c <= 0 ? 1 : left < CHARGE / 2 ? 4 : 2;
  return out;
}

const DEG = Math.PI / 180;
const span = (v, k, rest) => (v ? v[0] + (v[1] - v[0]) * k : rest);

// La camera dell'inquadratura `shot` della scena `id`, a partire da quella che la scena dichiara
// (base: { x, y, z, lx, ly, lz }). amount 0..1 dosa il movimento: a 0 resta la camera della scena.
// count: quante inquadrature ha la figura in tutto. Le ultime due sono sempre le due mosse
// della scena, che sono pensate per quello che la figura fa verso la fine; se ce ne sono di piu'
// (succede senza le scritte, quando la figura dura tutta la scena) prima vengono la frontale e
// le sue varianti.
export function frame(out, base, id, shot, k, amount = 1, count = 3) {
  const list = SHOTS[id] || SHOTS.pair;
  const fromEnd = count - shot;                    // 1 = l'ultima
  const def = fromEnd <= list.length - 1 ? list[Math.max(1, list.length - fromEnd)]
    : shot === 0 ? list[0] : EXTRA[(shot - 1) % EXTRA.length];
  const yaw = span(def.yaw, k, 0) * DEG * amount;
  const pitch = span(def.pitch, k, 0) * DEG * amount;
  const dist = 1 + (span(def.dist, k, 1) - 1) * amount;
  const vx = base.x - base.lx, vy = base.y - base.ly, vz = base.z - base.lz;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const y1 = vy * cp + vz * sp, z1 = -vy * sp + vz * cp;
  const cw = Math.cos(yaw), sw = Math.sin(yaw);
  out.lx = base.lx + span(def.px, k, 0) * amount;
  out.ly = base.ly + span(def.py, k, 0) * amount;
  out.lz = base.lz;
  out.x = out.lx + (vx * cw + z1 * sw) * dist;
  out.y = out.ly + y1 * dist;
  out.z = out.lz + (-vx * sw + z1 * cw) * dist;
  out.roll = span(def.roll, k, 0) * DEG * amount;
  return out;
}

export const SHOT_IDS = Object.keys(SHOTS);
export const shotsOf = (id) => SHOTS[id];
