import test from 'node:test';
import assert from 'node:assert/strict';

import { RhythmClock } from '../js/clock.js';
import {
  SCENES,
  SCENE_BARS,
  TOTAL_BARS,
  sceneAtBar,
  startBarOfScene,
  stagesOf,
  CARBON_BUDGET,
  ENERGY_BUDGET,
  KEELING_ANNUAL,
  ICE_CORES,
  TEMP_ANNUAL,
  EMITTERS,
  BUDGET_15,
  budgetEndYear,
  LIVE_STATE,
  remainingBudget15,
} from '../js/data.js';

test('RhythmClock: matematica esatta a 160 BPM (beat = 0.375s, bar = 1.5s)', () => {
  const clk = new RhythmClock(160);
  assert.equal(clk.beatDuration, 0.375);
  assert.equal(clk.barDuration, 1.5);

  const s0 = clk.step(0);
  assert.equal(s0.beatIndex, 0);
  assert.equal(s0.barIndex, 0);
  assert.equal(s0.barBeat, 0);

  const s1 = clk.step(1.5);
  assert.equal(s1.beatIndex, 4);
  assert.equal(s1.barIndex, 1);
  assert.equal(s1.barBeat, 0);
  assert.ok(s1.barHit);

  const s2 = clk.step(0.375);
  assert.equal(s2.beatIndex, 5);
  assert.equal(s2.barBeat, 1);
  assert.ok(s2.beatHit);
});

test('RhythmClock: tap-tempo, resync downbeat e nudge fase', () => {
  const clk = new RhythmClock(120);
  for (let i = 0; i < 5; i++) clk.tap(1000 + i * 375);
  assert.equal(clk.bpm, 160);

  clk.step(0.5);
  clk.resyncDownbeat();
  assert.equal(clk.step(0).barBeat, 0);

  const before = clk.beatFloat;
  clk.nudge(375);
  assert.ok(Math.abs(clk.beatFloat - (before + 1)) < 1e-6);
});

test('Struttura: 8 scene da 16 battute = 128 battute (3m 12s a 160 BPM)', () => {
  assert.equal(SCENES.length, 8);
  assert.equal(SCENE_BARS, 16);
  assert.equal(TOTAL_BARS, 128);
  assert.equal(TOTAL_BARS * 1.5, 192); // 3 minuti e 12 secondi esatti

  for (let i = 0; i < SCENES.length; i++) {
    const sb = startBarOfScene(i);
    assert.equal(sb, i * SCENE_BARS);
    const info = sceneAtBar(sb + 0.01);
    assert.equal(info.index, i);
    assert.equal(info.scene, SCENES[i]);
    assert.ok(Math.abs(info.localBar - 0.01) < 1e-9);
    assert.equal(sceneAtBar(sb + SCENE_BARS - 0.01).index, i);
  }
  // il giro ricomincia dalla prima scena
  assert.equal(sceneAtBar(TOTAL_BARS + 0.1).index, 0);
});

test('Frasi: un\'apertura e un finale per scena, righe corte, la figura resta sola piu\' di meta\' scena', () => {
  for (const sc of SCENES) {
    const texts = sc.texts();
    assert.ok(texts.length >= 2 && texts.length <= 3, `${sc.id}: apertura e finale (piu' il titolo nella prima)`);
    assert.equal(texts[0].from, 0, `${sc.id}: la scena comincia dalla frase`);
    assert.equal(texts[texts.length - 1].to, SCENE_BARS, `${sc.id}: il finale resta fino al cambio`);
    let prevTo = 0;
    for (const t of texts) {
      assert.ok(t.from >= prevTo && t.to > t.from, `${sc.id}: le frasi non si sovrappongono`);
      assert.ok(t.lines.length >= 1 && t.lines.length <= 3, `${sc.id}: al massimo tre righe`);
      for (const line of t.lines) {
        assert.ok(line.length <= 16, `${sc.id}: "${line}" e' troppo lunga per leggersi da lontano`);
        assert.equal(line, line.toUpperCase(), `${sc.id}: "${line}" va in maiuscolo`);
        assert.ok(!/undefined|NaN/.test(line), `${sc.id}: "${line}" ha un dato mancante`);
      }
      for (const r of t.red || []) assert.ok(r < t.lines.length, `${sc.id}: riga rossa inesistente`);
      prevTo = t.to;
    }

    const plan = stagesOf(sc, true);
    assert.deepEqual(plan.stages.map((st) => st.kind).filter((k, i, a) => k !== a[i - 1]), ['text', 'figure', 'text']);
    // ogni volo finisce prima che cominci la tappa dopo
    plan.stages.forEach((st, i) => {
      const next = plan.stages[i + 1]?.start ?? SCENE_BARS;
      assert.ok(st.start + st.fly <= next, `${sc.id}: il volo verso la tappa ${i} non fa in tempo a finire`);
    });
    const figure = plan.stages.find((st) => st.kind === 'figure');
    const finale = plan.stages[plan.stages.length - 1];
    assert.ok(finale.start - figure.start - figure.fly >= SCENE_BARS * 0.45, `${sc.id}: la figura resta troppo poco`);

    // con le scritte spente la figura ha tutta la scena
    const bare = stagesOf(sc, false);
    assert.deepEqual(bare.stages.map((st) => st.kind), ['figure']);
    assert.equal(bare.figStart, 0);
    assert.equal(bare.figEnd, SCENE_BARS);
  }
});

test('Frasi: i numeri vengono dai dataset, non sono scritti a mano', () => {
  const all = SCENES.flatMap((sc) => sc.texts().flatMap((t) => t.lines)).join(' | ');
  assert.ok(all.includes(`OGGI: ${Math.round(LIVE_STATE.co2Ppm)} PPM`));
  assert.ok(all.includes(`${Math.round(CARBON_BUDGET.counterfactual2025)} PPM`));
  assert.ok(all.includes(`FINISCE NEL ${Math.floor(budgetEndYear())}`));
  assert.ok(all.includes(`L’${ENERGY_BUDGET.splits[0].pct}% DEL CALORE`));
  const cum = (id) => Math.round(EMITTERS.find((e) => e.id === id).cumulative);
  assert.ok(all.includes(`USA ${cum('us')}%`) && all.includes(`UE ${cum('eu')}%`));
  const hot = TEMP_ANNUAL.reduce((a, b) => (b[1] > a[1] ? b : a));
  assert.ok(all.includes(`${hot[0]}: +${hot[1].toFixed(2).replace('.', ',')} °C`));
  // CO₂ e temperatura: dal primo all'ultimo anno di Mauna Loa
  const temps = new Map(TEMP_ANNUAL);
  const [y0, p0] = KEELING_ANNUAL[0];
  const [y1, p1] = KEELING_ANNUAL.at(-1);
  assert.ok(temps.has(y0) && temps.has(y1), 'la serie delle temperature copre tutti gli anni di Mauna Loa');
  assert.ok(all.includes(`+${Math.round(p1 - p0)} PPM`));
  assert.ok(all.includes(`+${(temps.get(y1) - temps.get(y0)).toFixed(1).replace('.', ',')} °C`));
  assert.ok(all.includes(`DAL ${y0}`));
  // l'aumento non dipende dalla scelta dei due anni estremi: le medie dei decenni dicono lo stesso
  const mean = (a, b) => { let t = 0; for (let y = a; y <= b; y++) t += temps.get(y); return t / (b - a + 1); };
  assert.ok(Math.abs(mean(y1 - 9, y1) - mean(y0, y0 + 9) - (temps.get(y1) - temps.get(y0))) < 0.1);
});

test('Coerenza scientifica dei dataset con CO2·info', () => {
  assert.ok(Math.abs(CARBON_BUDGET.fossil + CARBON_BUDGET.landUse - CARBON_BUDGET.total) < 1e-9);
  assert.ok(Math.abs(CARBON_BUDGET.ocean + CARBON_BUDGET.land + CARBON_BUDGET.atmosphere - CARBON_BUDGET.total) < 1e-9);
  assert.equal(ENERGY_BUDGET.splits.reduce((s, x) => s + x.pct, 0), 100);
  assert.equal(KEELING_ANNUAL[0][0], 1959);
  assert.equal(KEELING_ANNUAL[KEELING_ANNUAL.length - 1][0], 2025);
  assert.equal(KEELING_ANNUAL.length, 67);
  assert.ok(ICE_CORES.filter(([yr]) => yr <= 1900).every(([, ppm]) => ppm <= 300));
  assert.ok(TEMP_ANNUAL.length >= 75);
  assert.equal(EMITTERS.length, 7);

  const bud = remainingBudget15(Date.UTC(2026, 8, 12));
  assert.ok(bud.gt > 120 && bud.gt < 160);
  // 170 Gt dal 1° gennaio 2026 a 42,2 Gt l'anno: finisce nel corso del 2030
  assert.equal(Math.floor(budgetEndYear()), 2030);
  assert.ok(Math.abs(budgetEndYear() - (BUDGET_15.fromYear + BUDGET_15.gt / BUDGET_15.perYear)) < 1e-9);
});

test('Telecomando: codici senza lettere ambigue e QR che contiene l\'indirizzo', async () => {
  const { newCode, validCode, qrSvg } = await import('../js/remote.js');
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const c = newCode();
    assert.equal(c.length, 10);
    assert.ok(validCode(c));
    assert.ok(!/[ilo01]/.test(c), `"${c}" contiene un carattere che si confonde`);
    seen.add(c);
  }
  assert.equal(seen.size, 200);
  assert.ok(!validCode('ABCDEFGH'));
  assert.ok(!validCode('corto'));
  assert.ok(!validCode('../../etc/passwd'));

  const svg = qrSvg('https://co2-info.duckdns.org/show/remote/#abcdefgh23');
  assert.ok(svg.startsWith('<svg') && svg.includes('<path d="M'));
});
