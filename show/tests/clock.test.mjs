import test from 'node:test';
import assert from 'node:assert/strict';

import { RhythmClock } from '../js/clock.js';
import {
  SCENES,
  SCENE_BARS,
  TOTAL_BARS,
  sceneAtBar,
  startBarOfScene,
  captionAt,
  CARBON_BUDGET,
  ENERGY_BUDGET,
  KEELING_ANNUAL,
  ICE_CORES,
  TEMP_ANNUAL,
  EMITTERS,
  BUDGET_15,
  budgetEndYear,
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

test('Didascalie: poche, brevi, mai sovrapposte e mai durante la transizione', () => {
  for (const sc of SCENES) {
    const caps = sc.captions();
    assert.ok(caps.length >= 1 && caps.length <= 3, `${sc.id}: da 1 a 3 didascalie`);
    let prevTo = 0;
    let shown = 0;
    for (const c of caps) {
      assert.ok(c.from >= 1 || c.title, `${sc.id}: la didascalia aspetta la fine della transizione`);
      assert.ok(c.from >= prevTo, `${sc.id}: le didascalie non si sovrappongono`);
      assert.ok(c.to > c.from && c.to <= SCENE_BARS);
      assert.ok(c.text.length <= 64, `${sc.id}: "${c.text}" e' troppo lunga per una riga`);
      assert.equal(captionAt(sc, (c.from + c.to) / 2).text, c.text);
      prevTo = c.to;
      shown += c.to - c.from;
    }
    // l'animazione resta sola almeno per un terzo della scena
    assert.ok(shown <= SCENE_BARS * 0.67, `${sc.id}: troppe battute con una scritta`);
    assert.equal(captionAt(sc, SCENE_BARS - 0.05), null);
  }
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
