import test from 'node:test';
import assert from 'node:assert/strict';

import { RhythmClock } from '../js/clock.js';
import {
  SCENES,
  SCENE_BARS,
  LEAD_BARS,
  TAIL_BARS,
  SCENE_START,
  TOTAL_BARS,
  ALERTS,
  sceneAtBar,
  startBarOfScene,
  barsOfScene,
  stagesOf,
  wrapMessage,
  MESSAGE_MAX,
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
import { cutsOf, direct, frame, shotsOf, SHOT_IDS, PHRASE } from '../js/regia.js';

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

test('Struttura: 8 scene, coda di pellicola in testa e titoli di coda in fondo = 140 battute (3m 30s a 160 BPM)', () => {
  assert.equal(SCENES.length, 8);
  assert.equal(SCENE_BARS, 16);
  assert.equal(TOTAL_BARS, 8 * SCENE_BARS + LEAD_BARS + TAIL_BARS);
  assert.equal(TOTAL_BARS, 140);
  assert.equal(TOTAL_BARS * 1.5, 210); // 3 minuti e 30 secondi esatti
  assert.equal(SCENE_START.length, SCENES.length + 1);
  assert.equal(SCENE_START[SCENES.length], TOTAL_BARS);

  for (let i = 0; i < SCENES.length; i++) {
    const sb = startBarOfScene(i);
    const len = barsOfScene(i);
    assert.equal(sb, SCENE_START[i]);
    assert.equal(len, i === 0 ? SCENE_BARS + LEAD_BARS : i === SCENES.length - 1 ? SCENE_BARS + TAIL_BARS : SCENE_BARS);
    const info = sceneAtBar(sb + 0.01);
    assert.equal(info.index, i);
    assert.equal(info.scene, SCENES[i]);
    assert.equal(info.bars, len);
    assert.equal(info.lap, 0);
    assert.ok(Math.abs(info.localBar - 0.01) < 1e-9);
    assert.equal(sceneAtBar(sb + len - 0.01).index, i);
  }
  // il giro ricomincia dalla prima scena, e conta un giro in piu'
  assert.equal(sceneAtBar(TOTAL_BARS + 0.1).index, 0);
  assert.equal(sceneAtBar(TOTAL_BARS + 0.1).lap, 1);
  assert.equal(sceneAtBar(TOTAL_BARS * 3 - 0.1).index, SCENES.length - 1);
  assert.equal(sceneAtBar(TOTAL_BARS * 3 - 0.1).lap, 2);
});

test('Frasi: aperture e chiusure per scena, righe corte, la figura resta sola piu\' di meta\' scena', () => {
  for (const lap of [0, 1, 2, 3]) {
    SCENES.forEach((sc, idx) => {
      const texts = sc.texts(lap);
      const bars = barsOfScene(idx);
      assert.ok(texts.length >= 2, `${sc.id}: apertura e finale`);
      assert.equal(texts[0].from, 0, `${sc.id}: la scena comincia dalla frase`);
      assert.equal(texts[texts.length - 1].to, bars, `${sc.id}: l'ultima frase resta fino al cambio`);
      let prevTo = 0;
      for (const t of texts) {
        assert.ok(t.from >= prevTo && t.to > t.from, `${sc.id}: le frasi non si sovrappongono`);
        if (t.roll) { assert.equal(t.lines.length, 0); prevTo = t.to; continue; }
        assert.ok(t.lines.length >= 1 && t.lines.length <= 3, `${sc.id}: al massimo tre righe`);
        for (const line of t.lines) {
          assert.ok(line.length <= 16, `${sc.id}: "${line}" e' troppo lunga per leggersi da lontano`);
          assert.equal(line, line.toUpperCase(), `${sc.id}: "${line}" va in maiuscolo`);
          assert.ok(!/undefined|NaN/.test(line), `${sc.id}: "${line}" ha un dato mancante`);
        }
        for (const r of t.red || []) assert.ok(r < t.lines.length, `${sc.id}: riga rossa inesistente`);
        prevTo = t.to;
      }

      const plan = stagesOf(sc, true, lap);
      assert.equal(plan.bars, bars);
      const kinds = plan.stages.map((st) => st.kind).filter((k, i, a) => k !== a[i - 1]);
      assert.deepEqual(kinds.slice(0, 3), ['text', 'figure', 'text'], `${sc.id}: frase, figura, frase`);
      assert.deepEqual(kinds.slice(3), idx === SCENES.length - 1 ? ['snow'] : [], `${sc.id}: la neve solo in fondo allo show`);
      // ogni volo finisce prima che cominci la tappa dopo, e ogni frase resta ferma almeno mezza battuta
      plan.stages.forEach((st, i) => {
        const next = plan.stages[i + 1]?.start ?? bars;
        assert.ok(st.start + st.fly <= next, `${sc.id}: il volo verso la tappa ${i} non fa in tempo a finire`);
        if (st.kind === 'text') assert.ok(next - st.start - st.fly >= 0.5, `${sc.id}: la frase ${i} non resta ferma abbastanza`);
      });
      // la scena si apre dalla neve del segnale (la prima, dal conto alla rovescia)
      assert.equal(plan.stages[0].enter, idx === 0 ? 'cut' : 'tune');
      const fi = plan.stages.findIndex((st) => st.kind === 'figure');
      const figure = plan.stages[fi];
      const finale = plan.stages[fi + 1];
      assert.equal(finale.enter, 'gather', `${sc.id}: la figura collassa nel finale`);
      assert.ok(finale.start - figure.start - figure.fly >= SCENE_BARS * 0.45, `${sc.id}: la figura resta troppo poco`);

      // con le scritte spente la figura ha tutta la scena
      const bare = stagesOf(sc, false, lap);
      assert.deepEqual(bare.stages.map((st) => st.kind), ['figure']);
      assert.equal(bare.figStart, 0);
      assert.equal(bare.figEnd, bars);
    });
  }
});

test('Frasi: a ogni giro cambia l\'apertura, mai il finale con i dati', () => {
  const opening = (sc, lap) => { const p = stagesOf(sc, true, lap); const fi = p.stages.findIndex((st) => st.kind === 'figure'); return p.stages.slice(0, fi).map((st) => st.text.lines.join('/')).join(' | '); };
  const closing = (sc, lap) => { const p = stagesOf(sc, true, lap); const fi = p.stages.findIndex((st) => st.kind === 'figure'); return p.stages.slice(fi + 1).map((st) => st.text.lines.join('/')).join(' | '); };
  for (const sc of SCENES) {
    const seen = new Set([0, 1, 2].map((lap) => opening(sc, lap)));
    assert.equal(seen.size, 3, `${sc.id}: tre aperture diverse`);
    assert.equal(opening(sc, 3), opening(sc, 0), `${sc.id}: al quarto giro si ricomincia`);
    for (const lap of [1, 2, 3]) assert.equal(closing(sc, lap), closing(sc, 0), `${sc.id}: il finale non cambia`);
    // nelle aperture non ci sono numeri: le cifre stanno solo dove c'e' un dato (o nel conto alla rovescia)
    for (const lap of [0, 1, 2]) {
      const p = stagesOf(sc, true, lap);
      const first = p.stages.find((st) => st.enter === 'tune');
      const allowed = ['L’ARIA SI SCALDA/DAL 1993 A OGGI'];
      const line = first.text.lines.join('/');
      assert.ok(!/\d/.test(line) || allowed.includes(line), `${sc.id}: "${line}" porta un numero che nessun test controlla`);
    }
  }
  for (const lines of ALERTS) {
    assert.ok(lines.length <= 3);
    for (const line of lines) { assert.ok(line.length <= 16); assert.equal(line, line.toUpperCase()); }
  }
});

test('Frasi: i numeri vengono dai dataset, non sono scritti a mano', () => {
  const all = SCENES.flatMap((sc) => sc.texts(0).flatMap((t) => t.lines)).join(' | ');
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

test('Messaggio dal telecomando: maiuscolo, ripulito, al massimo tre righe da 16 lettere', () => {
  assert.deepEqual(wrapMessage('buon compleanno marta!!'), ['BUON COMPLEANNO', 'MARTA!!']);
  assert.deepEqual(wrapMessage('co2 fuori, bassi dentro'), ['CO₂ FUORI, BASSI', 'DENTRO']);
  assert.deepEqual(wrapMessage('ciao/a tutti'), ['CIAO', 'A TUTTI'], 'la barra forza l\'a capo');
  assert.deepEqual(wrapMessage('è già +1,5 °C'), ['È GIÀ +1,5 °C']);
  assert.deepEqual(wrapMessage(''), []);
  assert.deepEqual(wrapMessage(null), []);
  assert.deepEqual(wrapMessage('   '), []);
  // niente che non sia lettere, cifre e pochi segni: i punti luce non compongono altro
  assert.deepEqual(wrapMessage('<img src=x> "ok" 🔥'), ['IMG SRC X OK']);
  for (const t of ['Supercalifragilistichespiralidoso', 'questa frase è decisamente troppo lunga per stare in tre righe da sedici lettere', 'a'.repeat(500), 'x / y / z / w / k']) {
    const lines = wrapMessage(t);
    assert.ok(lines.length >= 1 && lines.length <= 3, `"${t.slice(0, 20)}…": al massimo tre righe`);
    for (const l of lines) {
      assert.ok(l.length >= 1 && l.length <= 16, `"${l}" non sta in una riga`);
      assert.equal(l, l.toUpperCase());
      assert.equal(l, l.trim());
    }
  }
  assert.ok(MESSAGE_MAX <= 16 * 3);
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

test('regia: stacchi sulla frase musicale, mai a ridosso di ingresso e uscita', () => {
  assert.deepEqual(SHOT_IDS, SCENES.map((s) => s.id));
  for (const withText of [true, false]) {
    SCENES.forEach((scene, i) => {
      const plan = stagesOf(scene, withText, 0);
      const fi = plan.stages.findIndex((s) => s.kind === 'figure');
      const from = plan.stages[fi].start;
      const to = plan.stages[fi + 1] ? plan.stages[fi + 1].start : plan.bars;
      const cuts = cutsOf(from, to);
      assert.ok(cuts.length >= 2, `${scene.id}: almeno due stacchi`);
      for (const c of cuts) {
        // la scena comincia su un multiplo di 4: lo stacco cade sulla frase di tutto lo show
        assert.equal((SCENE_START[i] + c) % PHRASE, 0, `${scene.id}: stacco a ${c} fuori frase`);
        assert.ok(c - from >= 3, `${scene.id}: stacco troppo presto`);
        assert.ok(to - c > 1, `${scene.id}: stacco troppo tardi`);
      }
      // con le scritte ogni scena ha le sue tre inquadrature, tutte usate
      if (withText) assert.equal(cuts.length + 1, shotsOf(scene.id).length);
    });
  }
});

test('regia: inquadratura, rottura e carica dipendono solo dalla battuta', () => {
  // figura da 3 a 13,5: stacchi a 8 e a 12
  assert.deepEqual(cutsOf(3, 13.5), [8, 12]);
  assert.deepEqual(cutsOf(9, 17.5), [12, 16]);
  assert.deepEqual(cutsOf(0, 16), [4, 8, 12]);
  const at = (bar) => direct(3, 13.5, bar, {});
  assert.equal(at(3).shot, 0);
  assert.equal(at(7.99).shot, 0);
  assert.equal(at(8).shot, 1);
  assert.equal(at(12.5).shot, 2);
  assert.equal(at(5).brk, 0);
  assert.ok(at(7.9).brk > 0 && at(7.9).brk < 0.3, 'prima dello stacco trema soltanto');
  assert.equal(at(8).brk, 1);                       // sullo stacco la figura e' esplosa
  assert.ok(at(8.2).brk < at(8.1).brk);             // poi si ricompone
  assert.equal(at(8.5).brk, 0);
  assert.equal(at(12.4).charge, 0);
  assert.ok(at(13).charge > 0 && at(13.4).charge > at(13).charge);
  assert.equal(at(10).rate, 1);
  assert.equal(at(12.7).rate, 2);                   // la rullata: ottavi, poi sedicesimi
  assert.equal(at(13.2).rate, 4);
  for (let bar = 3; bar < 13.5; bar += 0.05) {
    const d = at(bar);
    assert.ok(d.k >= 0 && d.k <= 1 && d.brk >= 0 && d.brk <= 1 && d.charge >= 0 && d.charge <= 1);
  }
});

test('regia: la camera resta attorno alla figura; a movimento zero e\' quella della scena', () => {
  const base = { x: 0.1, y: 0.2, z: 7.3, lx: 0, ly: 0.2, lz: 0 };
  for (const id of SHOT_IDS) {
    for (let shot = 0; shot < 6; shot++) {
      for (const k of [0, 0.5, 1]) {
        const c = frame({}, base, id, shot, k, 1, 6);
        const d = Math.hypot(c.x - c.lx, c.y - c.ly, c.z - c.lz);
        assert.ok(d > 3 && d < 8.2, `${id} ${shot}: distanza ${d}`);
        assert.ok(c.z > 1, `${id} ${shot}: la camera non passa dietro la figura`);
        assert.ok(Math.abs(c.roll) < 0.1);
        const still = frame({}, base, id, shot, k, 0, 6);
        for (const key of ['x', 'y', 'z', 'lx', 'ly', 'lz']) assert.ok(Math.abs(still[key] - base[key]) < 1e-9);
        assert.ok(still.roll === 0);
      }
    }
    // qualunque sia il numero di inquadrature, le ultime due sono le due mosse della scena
    for (const count of [3, 4, 6]) {
      const got = (shot) => JSON.stringify(frame({}, base, id, shot, 0.5, 1, count));
      assert.equal(got(count - 1), JSON.stringify(frame({}, base, id, 2, 0.5, 1, 3)));
      assert.equal(got(count - 2), JSON.stringify(frame({}, base, id, 1, 0.5, 1, 3)));
      assert.equal(got(0), JSON.stringify(frame({}, base, id, 0, 0.5, 1, 3)));
    }
    // la prima inquadratura e' quella in cui il grafico si legge: quasi di fronte
    const first = shotsOf(id)[0];
    assert.ok(Math.max(...first.yaw.map(Math.abs)) <= 8 && !first.pitch && !first.roll, `${id}: prima inquadratura non frontale`);
  }
});
