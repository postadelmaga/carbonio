// Shader dello show. Tutto quello che si vede e' fatto di punti luce additivi:
// 1. POINT   — un punto = un LED (dimensione in unita' di mondo, prospettica)
// 2. TRAIL   — persistenza: il fotogramma precedente decade invece di sparire (scie di luce)
// 3. BLUR    — alone gaussiano separabile a bassa risoluzione
// 4. FINAL   — composizione e tre modi di resa: LUCE / LED / ASCII

export const POINT_VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  uniform float uPxPerUnit;
  varying vec3 vColor;

  void main() {
    if (aSize <= 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 1.0;
      vColor = vec3(0.0);
      return;
    }
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float px = aSize * uPxPerUnit / max(0.1, -mv.z);
    // Sotto i 2 px il punto non rimpicciolisce: si attenua (niente sfarfallio da aliasing).
    float k = min(1.0, px / 2.0);
    vColor = aColor * k * k;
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
  uniform float uGlitch;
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

  void main() {
    vec2 uv = vUv;

    // Glitch a bande orizzontali, solo su comando o al cambio di resa.
    float split = 0.0;
    if (uGlitch > 0.02) {
      float band = floor(uv.y * 28.0);
      float rnd = hash(vec2(band, floor(uTime * 15.0)));
      if (rnd > 0.72) uv.x += (rnd - 0.86) * 0.05 * uGlitch;
      split = uGlitch * 0.004;
    }

    // La resa scelta dalla regia...
    vec3 col = vec3(0.0);
    if (uText < 0.999) {
      if (uMode < 0.5) {
        col = lit(uv);
        if (split > 0.0) {
          col.r = lit(uv + vec2(split, 0.0)).r;
          col.b = lit(uv - vec2(split, 0.0)).b;
        }
      } else {
        col = cells(uv, uCell, uMode < 1.5 ? 0.0 : 1.0);
      }
    }
    // ...e sopra, quando in scena c'e' una frase, l'ASCII delle lettere.
    if (uText > 0.001) col = mix(col, letters(uv, uTextCell), uText);

    // Curva che conserva la tinta: si comprime il canale piu' forte e gli altri lo seguono,
    // cosi' il rosso resta rosso anche dove mille punti si sommano. Solo i nuclei davvero
    // sovraesposti virano al bianco, come un LED guardato da vicino.
    float peak = max(col.r, max(col.g, col.b));
    if (peak > 0.0) {
      col *= (1.0 - exp(-peak * 1.5)) / peak;
      col = mix(col, vec3(1.0), smoothstep(3.0, 30.0, peak) * 0.55);
    }

    vec2 vc = vUv - 0.5;
    col *= 1.0 - dot(vc, vc) * 0.55;
    col += (hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.012;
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
