// La batteria dello show. Uno stile e' un disegno di cassa, rullante e charleston sui 16
// sedicesimi della battuta; da li' escono tre inviluppi (0..1, attacco secco e coda che cala)
// che le scene traducono in gesti: la cassa spinge, il rullante da' uno scatto, il charleston
// fa scintillare. Tutto dipende solo dal punto della battuta: niente stato, niente memoria.
//
// Nei disegni: x = colpo pieno, o = colpo leggero, . = silenzio.

export const STYLES = [
  { id: 'dritto', name: 'Dritto', hint: 'cassa in quattro',
    k: 'x...x...x...x...', s: '....x.......x...', h: '..x...x...x...x.' },
  { id: 'spezzato', name: 'Spezzato', hint: 'cassa sincopata',
    k: 'x.....x...x.....', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' },
  { id: 'half', name: 'Half-time', hint: 'lento e pesante',
    k: 'x.........o.....', s: '........x.......', h: 'x...x...x...x...' },
  { id: 'galoppo', name: 'Galoppo', hint: 'cassa e due sedicesimi',
    k: 'x.oox.oox.oox.oo', s: '....x.......x...', h: '..x...x...x...x.' },
  // niente cassa: la figura respira piano, restano le scintille (per quando il DJ la toglie)
  { id: 'sospeso', name: 'Sospeso', hint: 'senza cassa', breath: true,
    k: '................', s: '................', h: 'x.x.x.x.x.x.x.x.' },
];
export const SOSPESO = STYLES.findIndex((s) => s.id === 'sospeso');

// Il fill: nell'ultima battuta di ogni frase di 4 il rullante raddoppia sull'ultimo quarto.
const FILL = '............xoxx';
const PHRASE = 4;
const GAIN = { x: 1, o: 0.5, '.': 0 };
const DECAY = { k: 5.2, s: 7.5, h: 11 };      // quanto in fretta cala ogni voce, per quarto

// Forza del colpo della voce `v` al sedicesimo assoluto `step` (0 = primo sedicesimo dello show).
function hit(style, v, step, fill) {
  const s = ((step % 16) + 16) % 16;
  let g = GAIN[style[v][s]];
  if (v === 's' && fill && !style.breath && Math.floor(step / 16) % PHRASE === PHRASE - 1) g = Math.max(g, GAIN[FILL[s]]);
  return g;
}

// Stato della batteria al quarto `beat` (beatFloat del clock).
//   opts.roll   colpi di rullante per quarto (2, 4, 8): la rullata della carica. 0 = nessuna
//   opts.mute   durante la rullata la cassa tace (il colpo grosso arriva al rilascio)
//   opts.fill   il fill di fine frase (di norma si')
// Scrive in `out`:
//   kick, snare, hat   inviluppi 0..1
//   kickAge            quarti dall'ultimo colpo di cassa (99 se non ce n'e' di recenti)
//   kickGain           forza di quel colpo
//   snareAge           quarti dall'ultimo colpo di rullante
//   snareN             quanti colpi di rullante ci sono stati fin qui: serve pari/dispari, per
//                      alternare il verso dello scatto
//   hitAge, hitPrev    quarti dall'ultimo colpo (cassa o rullante) e da quello prima: il passo
//                      con cui avanzano i grafici
export function voices(beat, style, opts = {}, out = {}) {
  const roll = opts.roll || 0;
  const fill = opts.fill !== false;
  const p = Math.max(0, beat) * 4;
  const cur = Math.floor(p);
  const find = (v) => {
    for (let s = cur; s > cur - 32 && s >= 0; s--) {
      const g = hit(style, v, s, fill);
      if (g > 0) return [(p - s) / 4, g, s];
    }
    return [99, 0, -1];
  };
  let [kAge, kGain] = find('k');
  let [sAge, sGain, sStep] = find('s');
  const [hAge, hGain] = find('h');
  if (roll) {
    // la rullata: colpi regolari, sempre piu' fitti (lo decide chi chiama), sempre piu' forti
    const n = Math.floor(beat * roll);
    sAge = beat - n / roll;
    sGain = Math.min(1, 0.55 + 0.06 * roll);
    sStep = n;
    if (opts.mute) { kAge = 99; kGain = 0; }
  }
  out.kickAge = kAge;
  out.kickGain = kGain;
  out.kick = kGain * Math.exp(-kAge * DECAY.k);
  out.snare = sGain * Math.exp(-sAge * (roll ? DECAY.s * Math.max(1, roll / 2) : DECAY.s));
  out.hat = hGain * Math.exp(-hAge * DECAY.h);
  // quanti colpi di rullante fin qui: quelli delle battute passate piu' quelli di questa
  if (!roll && sStep >= 0) {
    const bar = Math.floor(sStep / 16);
    let per = 0, here = 0;
    for (let q = 0; q < 16; q++) {
      if (hit(style, 's', q, false) > 0) per++;
      if (q <= sStep - bar * 16 && hit(style, 's', bar * 16 + q, fill) > 0) here++;
    }
    sStep = bar * per + here;
  }
  out.snareN = sStep;
  out.snareAge = sAge;
  if (style.breath && !roll) {
    // senza cassa: un respiro lento, due battute per andare e tornare
    const ph = (beat / 8) % 1;
    out.kick = 0.32 * (0.5 - 0.5 * Math.cos(ph * Math.PI * 2));
  }
  // i due ultimi colpi «che contano» (cassa o rullante), per far avanzare i grafici a passi
  let a = 99, b = 99;
  for (let s = cur; s > cur - 32 && s >= 0; s--) {
    if (hit(style, 'k', s, false) > 0 || hit(style, 's', s, false) > 0) {
      if (a === 99) a = (p - s) / 4; else { b = (p - s) / 4; break; }
    }
  }
  out.hitAge = a;
  out.hitPrev = b;
  return out;
}

// La rullata della carica tenuta a mano: parte a ottavi e raddoppia a ogni battuta tenuta.
export const rollRate = (heldBeats) => (heldBeats < 4 ? 2 : heldBeats < 8 ? 4 : 8);
