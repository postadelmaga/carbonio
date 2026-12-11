// Shader dello show. Tutto quello che si vede e' fatto di punti luce additivi:
// 1. POINT   — un punto = un LED (dimensione in unita' di mondo, prospettica)
// 2. TRAIL   — persistenza: il fotogramma precedente decade invece di sparire (scie di luce)
// 3. BLUR    — alone gaussiano separabile a bassa risoluzione
// 4. FINAL   — composizione e tre modi di resa: LUCE / LED / ASCII

export const POINT_VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute vec3 aSwirl;       // una direzione a caso per punto, fissa
  uniform float uPxPerUnit;
  uniform float uTime;
  uniform float uBreak;        // di quanto la figura e' esplosa (unita' di mondo)
  uniform float uJit;          // di quanto trema ogni punto
  uniform float uRing;         // raggio dell'onda del colpo di cassa, dal centro del quadro
  uniform float uRingAmp;      // quanto l'onda spinge i punti verso chi guarda (0 = nessuna onda)
  uniform float uSnap;         // lo scatto del rullante: una frustata di lato, con segno
  varying vec3 vColor;

  void main() {
    if (aSize <= 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      vColor = vec3(0.0);
      return;
    }
    // La figura in movimento: tutto qui, sulla scheda grafica. I punti che la scena scrive
    // restano dove sono, quindi i voli fra frase e figura non ne sanno niente.
    vec3 p = position + aSwirl * uBreak
      + sin(uTime * vec3(71.0, 83.0, 67.0) + aSwirl * 40.0) * uJit;
    p.x += uSnap * sin(position.y * 2.6 + 0.8);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float ring = 0.0;
    if (uRingAmp > 0.0) {
      // A ogni colpo di cassa un'onda parte dal centro del quadro e si allarga: dove passa
      // i punti vengono avanti, si scostano e si accendono.
      float r = length(mv.xy);
      float w = (r - uRing) / 0.6;
      ring = exp(-w * w) * uRingAmp;
      mv.xy += mv.xy / (r + 0.3) * ring * 0.6;
      mv.z += ring;
    }
    gl_Position = projectionMatrix * mv;
    float px = aSize * uPxPerUnit / max(0.1, -mv.z);
    // Sotto i 2 px il punto non rimpicciolisce: si attenua (niente sfarfallio da aliasing).
    float k = min(1.0, px / 2.0);
    vColor = aColor * k * k * (1.0 + ring * 2.5);
    gl_PointSize = max(px, 2.0);
  }
`;

export const POINT_FRAG = /* glsl */ `
  precision mediump float;
  varying vec3 vColor;

  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.45, r);
    gl_FragColor = vec4(vColor, a);
  }
`;

export const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const TRAIL_FRAG = /* glsl */ `
  precision mediump float;
  uniform sampler2D uCurrent;
  uniform sampler2D uPrev;
  uniform float uDecay;
  varying vec2 vUv;

  void main() {
    vec3 cur = texture2D(uCurrent, vUv).rgb;
    // La sottrazione fissa serve agli 8 bit: la sola moltiplicazione non arriva mai a zero.
    vec3 old = max(texture2D(uPrev, vUv).rgb * uDecay - 0.008, 0.0);
    gl_FragColor = vec4(max(cur, old), 1.0);
  }
`;

export const BLUR_FRAG = /* glsl */ `
  precision mediump float;
  uniform sampler2D uTex;
  uniform vec2 uStep;
  varying vec2 vUv;

  void main() {
    vec3 c = texture2D(uTex, vUv).rgb * 0.2270;
    c += (texture2D(uTex, vUv + uStep * 1.3846).rgb + texture2D(uTex, vUv - uStep * 1.3846).rgb) * 0.3162;
    c += (texture2D(uTex, vUv + uStep * 3.2308).rgb + texture2D(uTex, vUv - uStep * 3.2308).rgb) * 0.0703;
    gl_FragColor = vec4(c, 1.0);
  }
`;

export const FINAL_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uBase;
  uniform sampler2D uGlowA;   // alone stretto (1/4)
  uniform sampler2D uGlowB;   // alone largo (1/8)
  uniform sampler2D uGlyphs;
  uniform vec2 uResolution;
  uniform float uCell;        // lato della cella LED / ASCII in pixel
  uniform float uGlyphCount;
  uniform float uMode;        // 0 LUCE, 1 LED, 2 ASCII
  uniform float uTime;
  uniform float uPulse;
  uniform float uGlitch;      // 0..1 strappi e sdoppiamento
  uniform float uLoss;        // 0..1 segnale perso: neve, buchi
  uniform float uRoll;        // di quanto il quadro e' scivolato in verticale (0..1)
  uniform float uBars;        // 0..1 bande nere del formato cinema
  uniform float uMirror;      // 0 niente · 1 specchio sinistra/destra · 2 specchio a quattro
  uniform float uPump;        // 0..1 quanto la luce pompa sulla cassa
  uniform float uGate;        // 1 aperto · 0 chiuso: lo strobo taglia al nero, non lampeggia di bianco
  uniform float uFade;        // 0..1 dissolvenza al nero
  uniform float uText;        // 0..1 quanto e' in scena una frase: accende l'ASCII delle lettere
  uniform float uTextCell;    // lato dei caratteri delle frasi, in pixel
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  vec3 lit(vec2 uv) {
    return texture2D(uBase, uv).rgb
      + texture2D(uGlowA, uv).rgb * 0.75
      + texture2D(uGlowB, uv).rgb * (0.85 + 0.25 * uPulse);
  }

  // Parete LED (ascii = 0) o ASCII (ascii = 1) con celle di lato cellPx.
  vec3 cells(vec2 uv, float cellPx, float ascii) {
    vec2 frag = uv * uResolution;
    vec2 cell = floor(frag / cellPx);
    vec2 cuv = fract(frag / cellPx);
    vec2 suv = (cell + 0.5) * cellPx / uResolution;
    // Quattro letture per cella, non una al centro: una figura fatta di file di punti (le colonne
    // di un grafico) altrimenti batte con la griglia delle celle ed esce a chiazze.
    vec2 q = 0.25 * cellPx / uResolution;
    vec3 src = (texture2D(uBase, suv + vec2(q.x, q.y)).rgb + texture2D(uBase, suv + vec2(-q.x, q.y)).rgb
              + texture2D(uBase, suv + vec2(q.x, -q.y)).rgb + texture2D(uBase, suv - vec2(q.x, q.y)).rgb) * 0.25
      + texture2D(uGlowA, suv).rgb * 0.75
      + texture2D(uGlowB, suv).rgb * (0.85 + 0.25 * uPulse);
    float lum = clamp(max(src.r, max(src.g, src.b)), 0.0, 1.5);
    vec3 glow = texture2D(uGlowB, uv).rgb * 0.35;
    if (ascii < 0.5) {
      // Parete LED: un disco per cella, raggio dalla luminosita'.
      float radius = 0.12 + 0.34 * sqrt(min(lum, 1.0));
      float d = length(cuv - 0.5);
      float m = smoothstep(radius, radius - 0.1, d) * smoothstep(0.02, 0.10, lum);
      return src * 1.25 * m + glow;
    }
    // ASCII: il glifo cresce di densita' con la luminosita'.
    float g = floor(clamp(sqrt(min(lum, 1.0)) * uGlyphCount, 0.0, uGlyphCount - 1.0));
    float m = lum > 0.03 ? texture2D(uGlyphs, vec2((g + cuv.x) / uGlyphCount, cuv.y)).r : 0.0;
    return src / max(lum, 0.25) * (0.35 + 0.9 * min(lum, 1.0)) * m + glow;
  }

  // Le lettere delle frasi: ASCII letto dall'immagine nitida (senza alone), cosi' il bordo
  // di ogni lettera resta netto; l'alone si aggiunge dopo, leggero, come luce attorno.
  vec3 letters(vec2 uv, float cellPx) {
    vec2 frag = uv * uResolution;
    vec2 cell = floor(frag / cellPx);
    vec2 cuv = fract(frag / cellPx);
    vec2 o = 0.25 * cellPx / uResolution;
    vec2 suv = (cell + 0.5) * cellPx / uResolution;
    vec3 src = (texture2D(uBase, suv + vec2(o.x, o.y)).rgb + texture2D(uBase, suv + vec2(-o.x, o.y)).rgb
              + texture2D(uBase, suv + vec2(o.x, -o.y)).rgb + texture2D(uBase, suv - vec2(o.x, o.y)).rgb) * 0.25;
    float lum = clamp(max(src.r, max(src.g, src.b)), 0.0, 1.5);
    // Ogni tanto una cella cambia carattere: la frase resta ferma ma non sta mai zitta.
    float flick = hash(cell + floor(uTime * 9.0) * 17.0);
    float g = floor(clamp(sqrt(min(lum, 1.0)) * uGlyphCount + (flick > 0.7 ? (flick - 0.85) * 14.0 : 0.0), 1.0, uGlyphCount - 1.0));
    float m = lum > 0.04 ? texture2D(uGlyphs, vec2((g + cuv.x) / uGlyphCount, cuv.y)).r : 0.0;
    vec3 glow = texture2D(uGlowA, uv).rgb * 0.2 + texture2D(uGlowB, uv).rgb * (0.28 + 0.2 * uPulse);
    // Luce vera, non normalizzata: una lettera piena brilla, una nube di punti in volo resta tenue.
    return src * 1.25 * m + glow;
  }

  // Il segnale disturbato. uGlitch strappa l'immagine a bande e la sdoppia; uLoss e' il segnale
  // che se ne va: l'immagine perde il sincronismo verticale, si riempie di neve e di buchi.
  const vec3 RED = vec3(1.00, 0.13, 0.17);
  const vec3 ICE = vec3(0.42, 0.68, 1.00);

  void main() {
    vec2 uv = vUv;
    // Specchio (dal telecomando): la meta' sinistra si ripete a destra, e in quello a quattro
    // anche la meta' alta in basso.
    if (uMirror > 0.5) uv.x = 0.5 - abs(uv.x - 0.5);
    if (uMirror > 1.5) uv.y = 0.5 + abs(uv.y - 0.5);
    float amt = max(uGlitch, uLoss);
    float tq = floor(uTime * 18.0);

    if (amt > 0.02) {
      // righe strappate: bande sottili che scivolano di lato, e ogni tanto una fascia intera
      float band = floor(uv.y * 34.0 + hash(vec2(tq, 3.0)) * 34.0);
      float rnd = hash(vec2(band, tq));
      float slab = hash(vec2(floor(uv.y * 5.0 + hash(vec2(tq, 9.0)) * 5.0), tq + 7.0));
      if (rnd > 0.7) uv.x += (rnd - 0.85) * 0.07 * amt;
      if (slab > 0.82) uv.x += (slab - 0.91) * 0.5 * amt * amt;
      // il quadro che rulla: scivola in verticale e torna al suo posto quando il segnale si aggancia
      uv.y = fract(uv.y + uRoll);
    }

    // La resa scelta dalla regia...
    vec3 col = vec3(0.0);
    if (uText < 0.999) {
      if (uMode < 0.5) col = lit(uv);
      else col = cells(uv, uCell, uMode < 1.5 ? 0.0 : 1.0);
    }
    // ...e sopra, quando in scena c'e' una frase, l'ASCII delle lettere.
    if (uText > 0.001) col = mix(col, letters(uv, uTextCell), uText);

    if (amt > 0.02) {
      // il fantasma dell'immagine, sdoppiato ai lati: rosso da una parte, ghiaccio dall'altra
      float off = 0.012 * amt + 0.004;
      vec3 ga = texture2D(uGlowA, uv + vec2(off, 0.0)).rgb + texture2D(uBase, uv + vec2(off, 0.0)).rgb;
      vec3 gb = texture2D(uGlowA, uv - vec2(off, 0.0)).rgb + texture2D(uBase, uv - vec2(off, 0.0)).rgb;
      col = col * (1.0 - 0.3 * amt)
        + RED * max(ga.r, max(ga.g, ga.b)) * 0.55 * amt
        + ICE * max(gb.r, max(gb.g, gb.b)) * 0.45 * amt;
      // righe di scansione
      col *= 1.0 - 0.3 * amt * step(0.5, fract(gl_FragCoord.y * 0.5));
    }

    // Curva che conserva la tinta: si comprime il canale piu' forte e gli altri lo seguono,
    // cosi' il rosso resta rosso anche dove mille punti si sommano. Solo i nuclei davvero
    // sovraesposti virano al bianco, come un LED guardato da vicino.
    float peak = max(col.r, max(col.g, col.b));
    if (peak > 0.0) {
      col *= (1.0 - exp(-peak * 1.5)) / peak;
      col = mix(col, vec3(1.0), smoothstep(3.0, 30.0, peak) * 0.55);
    }

    if (uLoss > 0.01) {
      // neve: grani grossi quanto una riga di un vecchio televisore, mai bianco pieno
      float grainPx = max(2.0, floor(uResolution.y / 300.0));
      vec2 gp = floor(gl_FragCoord.xy / grainPx);
      float n = hash(gp + vec2(tq * 13.1, tq * 7.7) + fract(uTime) * 31.0);
      float snow = step(1.0 - 0.09 * uLoss, n);
      float streak = step(0.94, hash(vec2(floor(vUv.y * 110.0), tq + 2.0)));
      // buchi di segnale: fasce che vanno al nero
      float hole = step(1.0 - 0.28 * uLoss, hash(vec2(floor(vUv.y * 9.0 + tq * 0.37), tq + 5.0)));
      col = col * (1.0 - 0.45 * uLoss) * (1.0 - 0.85 * hole)
        + vec3(0.78, 0.84, 1.0) * (snow * (0.35 + 0.4 * n) + streak * 0.07) * uLoss * (1.0 - 0.6 * hole);
    }

    // Pellicola: un filo di vignettatura, la luce che trema appena, la grana. La grana
    // moltiplica la luce e non si somma: dove non c'e' immagine il nero del proiettore resta nero.
    vec2 vc = vUv - 0.5;
    col *= 1.0 - dot(vc, vc) * 0.55;
    col *= 0.97 + 0.03 * hash(vec2(floor(uTime * 24.0), 1.7));
    col *= 1.0 + (hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.26;

    // Dal telecomando: la luce che pompa sulla cassa (cala fra un colpo e l'altro) e lo strobo.
    col *= mix(1.0, 0.25 + 1.0 * uPulse, uPump) * uGate;

    // Formato cinema: sulle frasi due bande nere chiudono il quadro a 2,39:1.
    float visible = mix(1.0, min(1.0, (uResolution.x / uResolution.y) / 2.39), uBars);
    col *= step(abs(vUv.y - 0.5), 0.5 * visible);

    gl_FragColor = vec4(col * (1.0 - uFade), 1.0);
  }
`;

// Riduzione 4:1 senza buchi: quattro campioni bilineari coprono i 4×4 texel di origine.
export const DOWN_FRAG = /* glsl */ `
  precision mediump float;
  uniform sampler2D uTex;
  uniform vec2 uTexel;   // dimensione di un texel della sorgente
  varying vec2 vUv;

  void main() {
    vec3 c = texture2D(uTex, vUv + uTexel * vec2(-1.0, -1.0)).rgb
           + texture2D(uTex, vUv + uTexel * vec2( 1.0, -1.0)).rgb
           + texture2D(uTex, vUv + uTexel * vec2(-1.0,  1.0)).rgb
           + texture2D(uTex, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
    gl_FragColor = vec4(c * 0.25, 1.0);
  }
`;
