// Dataset verificati (CO2·info + Atlante del clima Copernicus) e partitura dello show:
// 8 scene da 16 battute = 128 battute (3 min 12 s a 160 BPM, in loop).
// La scena e' l'animazione; le scritte sono due frasi per scena, grandi e al centro, fatte
// dagli stessi punti luce: una la apre, una la chiude; in mezzo e' solo luce.

// Due colori di luce: bianco per cio' che e' naturale o misurato, rosso per l'eccesso umano.
// Il ghiaccio (azzurro freddo) serve solo alle anomalie negative delle mappe.
export const LIGHT = {
  white: [0.90, 0.94, 1.00],
  red: [1.00, 0.13, 0.17],
  ice: [0.42, 0.68, 1.00],
};

// Carote glaciali antartiche (Bereiter et al. 2015, NOAA Paleoclimatology)
export const ICE_CORES = [
  [-803719, 207.3], [-794903, 198.8], [-785406, 269.4], [-773009, 238.4], [-761152, 214.0],
  [-746387, 187.5], [-739380, 184.8], [-734157, 217.2], [-719740, 219.0], [-716005, 189.9],
  [-705361, 238.8], [-691624, 243.7], [-680790, 219.1], [-675651, 216.6], [-665460, 173.7],
  [-654183, 200.3], [-640907, 191.6], [-627820, 205.3], [-609651, 259.7], [-596380, 219.0],
  [-588090, 248.1], [-581624, 206.7], [-566980, 253.0], [-555888, 250.5], [-547770, 202.5],
  [-533745, 190.5], [-518872, 245.5], [-502227, 232.2], [-488076, 252.8], [-478777, 218.8],
  [-472142, 245.6], [-460464, 190.7], [-447621, 208.1], [-437113, 200.3], [-424287, 270.0],
  [-406869, 284.5], [-392956, 260.7], [-371508, 199.9], [-360618, 185.8], [-349726, 221.1],
  [-341974, 200.7], [-333152, 298.6], [-321433, 257.2], [-315200, 272.6], [-304631, 248.6],
  [-292505, 206.7], [-282485, 231.3], [-270200, 184.7], [-262634, 228.1], [-252637, 195.4],
  [-241189, 280.2], [-234476, 252.1], [-224310, 203.3], [-210583, 257.4], [-199802, 250.9],
  [-182421, 199.7], [-166796, 183.8], [-158205, 187.5], [-138000, 192.8], [-126517, 285.8],
  [-116708, 277.7], [-104040, 257.6], [-94525, 245.8], [-81991, 250.8], [-73901, 249.9],
  [-63097, 199.2], [-57155, 231.3], [-47353, 200.1], [-37453, 191.5], [-28579, 182.9],
  [-23401, 182.7], [-16190, 184.9], [-14259, 227.3], [-12581, 243.2], [-9486, 270.1],
  [-5088, 257.6], [-2019, 274.9], [-1000, 278.5], [1750, 278.0], [1850, 285.0],
  [1900, 296.0], [1950, 311.0],
];

// Medie annue Mauna Loa (NOAA GML)
export const KEELING_ANNUAL = [
  [1959, 315.98], [1960, 316.91], [1961, 317.64], [1962, 318.45], [1963, 318.99], [1964, 319.62],
  [1965, 320.04], [1966, 321.37], [1967, 322.18], [1968, 323.05], [1969, 324.62], [1970, 325.68],
  [1971, 326.32], [1972, 327.46], [1973, 329.68], [1974, 330.19], [1975, 331.13], [1976, 332.03],
  [1977, 333.84], [1978, 335.41], [1979, 336.84], [1980, 338.76], [1981, 340.12], [1982, 341.48],
  [1983, 343.15], [1984, 344.88], [1985, 346.35], [1986, 347.61], [1987, 349.31], [1988, 351.69],
  [1989, 353.20], [1990, 354.45], [1991, 355.70], [1992, 356.54], [1993, 357.21], [1994, 358.96],
  [1995, 360.97], [1996, 362.74], [1997, 363.88], [1998, 366.84], [1999, 368.54], [2000, 369.71],
  [2001, 371.32], [2002, 373.45], [2003, 375.98], [2004, 377.70], [2005, 379.98], [2006, 382.09],
  [2007, 384.02], [2008, 385.83], [2009, 387.64], [2010, 390.10], [2011, 391.85], [2012, 394.06],
  [2013, 396.74], [2014, 398.87], [2015, 401.01], [2016, 404.41], [2017, 406.76], [2018, 408.72],
  [2019, 411.65], [2020, 414.21], [2021, 416.41], [2022, 418.53], [2023, 421.08], [2024, 424.61],
  [2025, 427.35],
];

// Anomalia temperatura globale NOAAGlobalTemp (°C vs 1850-1900)
export const TEMP_ANNUAL = [
  [1950, 0.04], [1951, 0.15], [1952, 0.21], [1953, 0.27], [1954, 0.09], [1955, 0.04],
  [1956, 0.00], [1957, 0.23], [1958, 0.26], [1959, 0.25], [1960, 0.16], [1961, 0.25],
  [1962, 0.21], [1963, 0.23], [1964, -0.01], [1965, 0.09], [1966, 0.13], [1967, 0.16],
  [1968, 0.12], [1969, 0.26], [1970, 0.21], [1971, 0.09], [1972, 0.22], [1973, 0.34],
  [1974, 0.12], [1975, 0.16], [1976, 0.11], [1977, 0.37], [1978, 0.28], [1979, 0.36],
  [1980, 0.46], [1981, 0.50], [1982, 0.32], [1983, 0.49], [1984, 0.34], [1985, 0.31],
  [1986, 0.39], [1987, 0.50], [1988, 0.55], [1989, 0.43], [1990, 0.59], [1991, 0.57],
  [1992, 0.40], [1993, 0.43], [1994, 0.49], [1995, 0.63], [1996, 0.51], [1997, 0.65],
  [1998, 0.78], [1999, 0.57], [2000, 0.57], [2001, 0.70], [2002, 0.76], [2003, 0.77],
  [2004, 0.70], [2005, 0.83], [2006, 0.80], [2007, 0.79], [2008, 0.69], [2009, 0.82],
  [2010, 0.88], [2011, 0.77], [2012, 0.80], [2013, 0.83], [2014, 0.90], [2015, 1.05],
  [2016, 1.17], [2017, 1.10], [2018, 1.03], [2019, 1.16], [2020, 1.18], [2021, 1.03],
  [2022, 1.06], [2023, 1.34], [2024, 1.42], [2025, 1.29],
];

export const CARBON_BUDGET = {
  total: 40.9,
  fossil: 35.9,
  landUse: 5.0,
  ocean: 11.8,        // 29%
  land: 8.7,          // 21%
  atmosphere: 20.4,   // 50%
  counterfactual2025: 574.4,
  observed2025: 427.35,
  sinksSavedPpm: 147,
};

export const ENERGY_BUDGET = {
  solarIn: 340,
  reflected: 100,
  absorbed: 240,
  infraredOut: 238.88,
  imbalance: 1.12,
  totalHeatZJ: 381,
  ocean2000mZJ: 325,
  oceanPerYearZJ: 11,
  splits: [
    { key: 'ocean', label: 'Oceani', pct: 89 },
    { key: 'land', label: 'Terre', pct: 6 },
    { key: 'ice', label: 'Ghiacci', pct: 4 },
    { key: 'atmos', label: 'Aria', pct: 1 },
  ],
};

// Grandi emettitori con etichette brevi per la proiezione 3D sul globo
export const EMITTERS = [
  { id: 'cn', name: 'CINA', lat: 35.0, lon: 104.0, total2024: 12.29, share2024: 31.8, perCapita: 8.7, cumulative: 15.4 },
  { id: 'us', name: 'USA', lat: 39.5, lon: -98.5, total2024: 4.90, share2024: 12.7, perCapita: 14.2, cumulative: 23.5 },
  { id: 'in', name: 'INDIA', lat: 21.5, lon: 78.9, total2024: 3.19, share2024: 8.3, perCapita: 2.2, cumulative: 3.6 },
  { id: 'eu', name: 'UE 27', lat: 50.0, lon: 10.5, total2024: 2.43, share2024: 6.3, perCapita: 5.4, cumulative: 16.3 },
  { id: 'ru', name: 'RUSSIA', lat: 60.0, lon: 90.0, total2024: 1.78, share2024: 4.6, perCapita: 12.3, cumulative: 6.6 },
  { id: 'jp', name: 'GIAPPONE', lat: 36.2, lon: 138.2, total2024: 0.96, share2024: 2.5, perCapita: 7.8, cumulative: 4.0 },
  { id: 'it', name: 'ITALIA', lat: 42.5, lon: 12.5, total2024: 0.30, share2024: 0.8, perCapita: 5.1, cumulative: 1.4 },
];

// Budget residuo per 1,5 °C: 170 GtCO2 dal 1° gennaio 2026, consumato a 42,2 GtCO2 l'anno.
export const BUDGET_15 = { gt: 170, perYear: 42.2, fromYear: 2026 };

export function remainingBudget15(nowMs = Date.now()) {
  const from = Date.UTC(BUDGET_15.fromYear, 0, 1);
  const yrs = Math.max(0, (nowMs - from) / (365.25 * 24 * 3600 * 1000));
  const left = Math.max(0, BUDGET_15.gt - yrs * BUDGET_15.perYear);
  return { gt: Math.round(left), years: +(left / BUDGET_15.perYear).toFixed(1) };
}

export function budgetEndYear() {
  return BUDGET_15.fromYear + BUDGET_15.gt / BUDGET_15.perYear;
}

export const LIVE_STATE = {
  co2Ppm: 427.35,
  co2Year: 2025,
  co2AbovePreindPct: 53,
  tempLast: 1.29,
  tempDecade: 1.18,
  isLive: false,
};

export async function tryFetchLiveNOAA() {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    const res = await fetch('https://gml.noaa.gov/webdata/ccgg/trends/co2/co2_annmean_mlo.txt', { signal: ctl.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const text = await res.text();
    let last = null;
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (!t || t[0] === '#') continue;
      const p = t.split(/\s+/).map(Number);
      if (p.length >= 2 && p[0] >= 2024 && p[1] > 410 && p[1] < 500) last = [p[0], p[1]];
    }
    if (last && last[0] >= 2025) {
      LIVE_STATE.co2Year = last[0];
      LIVE_STATE.co2Ppm = last[1];
      LIVE_STATE.co2AbovePreindPct = Math.round((last[1] / 280 - 1) * 100);
      LIVE_STATE.isLive = true;
      return true;
    }
  } catch {
    // Offline: restano i dati verificati incorporati
  }
  return false;
}

const it = (v, d = 1) => v.toFixed(d).replace('.', ',');

export const SCENE_BARS = 16;

// Ogni scena ha due frasi, composte dagli stessi punti luce della figura (vedi engine.js):
//   - l'apertura: la scena comincia dalla frase, che poi si sbriciola e diventa la figura;
//   - il finale: la figura collassa nel numero che conta, e li' resta fino al cambio.
// from/to sono battute dentro la scena (0..16): la figura vive fra la fine dell'apertura e
// l'inizio del finale. `red` elenca le righe rosse (l'eccesso umano), `style` e' il modo in cui
// la frase si disfa nella figura e la figura nella frase.
// Al massimo tre righe corte (16 lettere), tutte maiuscole: devono leggersi da lontano,
// fatte di caratteri. Piu' la riga e' corta, piu' le lettere sono grandi.
export const TEXT_IN = 3;        // fine dell'apertura: le lettere cominciano a sbriciolarsi
export const TEXT_OUT = 13.5;    // inizio del finale: la figura comincia a collassare

export const SCENES = [
  {
    id: 'ice',
    name: '800.000 anni',
    style: 'sweep',
    source: 'Carote di ghiaccio antartiche (Bereiter et al. 2015) · NOAA Mauna Loa',
    texts: () => [
      // il titolo dello show apre il giro, poi si rimescola nella prima frase
      { from: 0, to: 2.5, lines: ['IL CARBONIO', 'CHE RESTA'], source: 'NOAA · Global Carbon Budget 2025 · Copernicus' },
      { from: 2.5, to: 5, lines: ['800.000 ANNI', 'CO₂ MAI SOPRA', '300 PPM'] },
      { from: TEXT_OUT, to: SCENE_BARS, lines: [`OGGI: ${Math.round(LIVE_STATE.co2Ppm)} PPM`], red: [0] },
    ],
  },
  {
    id: 'pair',
    name: 'CO₂ e gradi',
    style: 'fall',
    source: 'NOAA GML Mauna Loa · NOAAGlobalTemp (rispetto al 1850–1900)',
    texts: () => [
      { from: 0, to: TEXT_IN, lines: ['PIÙ CO₂', 'PIÙ CALDO'] },
      { from: TEXT_OUT, to: SCENE_BARS, lines: [`+${PAIR_RISE.ppm} PPM`, `+${it(PAIR_RISE.temp, 1)} °C`, `DAL ${PAIR_RISE.from}`], red: [1] },
    ],
  },
  {
    id: 'air',
    name: 'L’aria',
    style: 'wrap',
    source: 'Copernicus C3S ERA5 · NOAAGlobalTemp (rispetto al 1850–1900)',
    texts: () => [
      { from: 0, to: TEXT_IN, lines: ['L’ARIA SI SCALDA', 'DAL 1993 A OGGI'] },
      { from: TEXT_OUT, to: SCENE_BARS, lines: [`${HOTTEST[0]}: +${it(HOTTEST[1], 2)} °C`, 'IL LIMITE È 1,5'], red: [0] },
    ],
  },
  {
    id: 'ocean',
    name: 'Il mare',
    style: 'wrap',
    source: 'Copernicus Marine GLORYS12 · von Schuckmann et al. 2023',
    texts: () => [
      { from: 0, to: TEXT_IN, lines: ['ANCHE IL MARE', 'SI SCALDA'] },
      { from: TEXT_OUT, to: SCENE_BARS, lines: [`L’${ENERGY_BUDGET.splits[0].pct}% DEL CALORE`, 'FINISCE IN MARE'] },
    ],
  },
  {
    id: 'flow',
    name: 'Dove finisce',
    style: 'stream',
    source: 'Global Carbon Budget 2025 (medie 2015–2024)',
    texts: () => [
      { from: 0, to: TEXT_IN, lines: ['METÀ DELLA CO₂', 'RESTA NELL’ARIA'] },
      { from: TEXT_OUT, to: SCENE_BARS, lines: ['SENZA MARI', 'E FORESTE', `${Math.round(CARBON_BUDGET.counterfactual2025)} PPM`], red: [2] },
    ],
  },
  {
    id: 'emitters',
    name: 'Chi emette',
    style: 'fall',
    source: 'Global Carbon Budget 2025 · Our World in Data',
    texts: () => [
      { from: 0, to: TEXT_IN, lines: ['CHI EMETTE?'] },
      { from: TEXT_OUT, to: SCENE_BARS, lines: ['DAL 1850', `USA ${cumulativeShare('us')}%`, `UE ${cumulativeShare('eu')}%`] },
    ],
  },
  {
    id: 'budget',
    name: 'Quanto resta',
    style: 'snap',
    source: 'Global Carbon Budget 2025 · budget residuo dal 1° gennaio 2026',
    texts: () => [
      { from: 0, to: TEXT_IN, lines: ['QUANTA CO₂', 'CI RESTA?'] },
      { from: TEXT_OUT, to: SCENE_BARS, lines: ['AL RITMO DI OGGI', `FINISCE NEL ${Math.floor(budgetEndYear())}`], red: [1] },
    ],
  },
  {
    id: 'zero',
    name: 'Zero',
    style: 'wrap',
    source: 'CREA / Carbon Brief · IPCC AR6 · co2-info.duckdns.org',
    texts: () => [
      { from: 0, to: TEXT_IN, lines: ['RIDURRE RALLENTA'] },
      { from: TEXT_OUT, to: SCENE_BARS, lines: ['ZERO FERMA', 'IL RISCALDAMENTO'] },
    ],
  },
];

export const TOTAL_BARS = SCENES.length * SCENE_BARS;

export function sceneAtBar(barFloat) {
  const wrapped = ((barFloat % TOTAL_BARS) + TOTAL_BARS) % TOTAL_BARS;
  const index = Math.min(SCENES.length - 1, Math.floor(wrapped / SCENE_BARS));
  const localBar = wrapped - index * SCENE_BARS;
  return { index, scene: SCENES[index], startBar: index * SCENE_BARS, localBar, progress: localBar / SCENE_BARS };
}

export function startBarOfScene(index) {
  return Math.max(0, Math.min(SCENES.length - 1, index)) * SCENE_BARS;
}

// Di quanto sono salite CO₂ e temperatura dal primo anno di Mauna Loa all'ultimo della serie.
export const PAIR_RISE = (() => {
  const temps = new Map(TEMP_ANNUAL);
  const [y0, p0] = KEELING_ANNUAL[0];
  const [y1, p1] = KEELING_ANNUAL[KEELING_ANNUAL.length - 1];
  return { from: y0, to: y1, ppm: Math.round(p1 - p0), temp: temps.get(y1) - temps.get(y0) };
})();

// L'anno piu' caldo della serie: [anno, °C sopra il 1850–1900].
const HOTTEST = TEMP_ANNUAL.reduce((a, b) => (b[1] > a[1] ? b : a));

// Quota delle emissioni cumulate dal 1850, arrotondata (dal dataset EMITTERS).
function cumulativeShare(id) {
  return Math.round(EMITTERS.find((e) => e.id === id).cumulative);
}

// Le tappe di una scena, in ordine: frase, (frase), figura, frase. Con le scritte spente
// (tasto S) resta solo la figura, per tutte e 16 le battute.
// fly e' quanto dura il volo dei punti verso la tappa, in battute.
export function stagesOf(scene, withText = true) {
  const texts = withText ? scene.texts() : [];
  if (!texts.length) {
    return { stages: [{ kind: 'figure', start: 0, fly: 1.5 }], figStart: 0, figEnd: SCENE_BARS };
  }
  const opening = texts.filter((t) => t.from < SCENE_BARS / 2);
  const finale = texts.find((t) => t.from >= SCENE_BARS / 2) || null;
  const stages = opening.map((t, i) => ({ kind: 'text', start: t.from, fly: i === 0 ? 1.5 : 0.75, text: t, first: i === 0 }));
  const figStart = opening.length ? opening[opening.length - 1].to : 0;
  stages.push({ kind: 'figure', start: figStart, fly: 1 });
  if (finale) stages.push({ kind: 'text', start: finale.from, fly: 1, text: finale, first: false });
  // La figura continua a muoversi per mezza battuta mentre collassa, poi il suo tempo si ferma.
  return { stages, figStart, figEnd: finale ? finale.from + 0.5 : SCENE_BARS };
}

export { it as fmtIt };
