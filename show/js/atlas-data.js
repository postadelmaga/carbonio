// Loader dei dati dell'Atlante del clima (Copernicus Marine e C3S) per lo show.
// Decodifica i PNG a 16 bit (R = byte alto, G = byte basso) in griglie Float32 sulla CPU:
// il globo e' fatto di punti luce, e ogni punto legge il suo valore dalla griglia.
// Carica da ../ocean-earth/data/ e ripiega su Cloudflare Pages se il locale non risponde.

// Griglie: riga 0 = nord, colonna 0 = 180° ovest.
// Scalari: valore = offset + (codice − 1) · 0,01; codice 0 = dato assente.
const STEP = 0.01;
const OFFSET_SST = -5.0;   // temperatura del mare in °C (assoluta: l'anomalia si fa con clim/)
const OFFSET_T2M = -50.0;  // anomalia della temperatura dell'aria in °C

// Un fotogramma per anno, sempre agosto: la sequenza racconta 1993 → 2025 senza la stagione.
const T2M_YEARS = Array.from({ length: 33 }, (_, i) => 1993 + i);
const SST_YEARS = [1993, 1998, 2003, 2008, 2012, 2016, 2019, 2021, 2023, 2024, 2025];
const MONTH = '08';

async function fetchWithFallback(relPath, primaryBase, fallbackBase) {
  const urls = [primaryBase + relPath];
  if (fallbackBase && fallbackBase !== primaryBase) urls.push(fallbackBase + relPath);
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
    } catch {
      // prova il ripiego
    }
  }
  return null;
}

async function loadImagePixels(relPath, primaryBase, fallbackBase, maxWidth = 720) {
  const res = await fetchWithFallback(relPath, primaryBase, fallbackBase);
  if (!res) return null;
  const blob = await res.blob();
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const scale = bmp.width > maxWidth ? maxWidth / bmp.width : 1;
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  // Senza interpolazione: mescolare i pixel mescolerebbe byte alto e byte basso del codice.
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return { w, h, data: ctx.getImageData(0, 0, w, h).data };
}

// Griglia Float32 dei valori; NaN dove il dato manca. Con `clim` restituisce l'anomalia.
function decodeScalar(img, offset, clim = null) {
  const { w, h, data } = img;
  const out = new Float32Array(w * h);
  const c = clim && clim.w === w && clim.h === h ? clim.data : null;
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const code = (data[p] << 8) | data[p + 1];
    if (code === 0) { out[i] = NaN; continue; }
    let val = offset + (code - 1) * STEP;
    if (c) {
      const cCode = (c[p] << 8) | c[p + 1];
      if (cCode === 0) { out[i] = NaN; continue; }
      val -= OFFSET_SST + (cCode - 1) * STEP;
    }
    out[i] = val;
  }
  return { w, h, v: out };
}

// Correnti (u, v a 12 bit impacchettati in RGB) in m/s.
function decodeCurrents(img, step = 0.002, zero = 2048) {
  const { w, h, data } = img;
  const uv = new Float32Array(w * h * 2);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const cu = (data[p] << 4) | (data[p + 2] >> 4);
    const cv = (data[p + 1] << 4) | (data[p + 2] & 15);
    if (cu === 0 && cv === 0) continue;
    uv[i * 2] = (cu - zero) * step;
    uv[i * 2 + 1] = (cv - zero) * step;
  }
  return { w, h, uv };
}

export function gridIndex(grid, lonDeg, latDeg) {
  const u = ((((lonDeg + 180) % 360) + 360) % 360) / 360;
  const v = Math.max(0, Math.min(0.9999, (90 - latDeg) / 180));
  return Math.floor(v * grid.h) * grid.w + (Math.floor(u * grid.w) % grid.w);
}

export class AtlasData {
  constructor() {
    const meta = (name, def) => document.querySelector(`meta[name="${name}"]`)?.content || def;
    const slash = (s) => (s && !s.endsWith('/') ? `${s}/` : s);
    this.primaryBase = slash(meta('atlas-base', '../ocean-earth/data/'));
    this.fallbackBase = slash(meta('atlas-fallback', 'https://co2-info-atlas.pages.dev/'));

    this.ready = false;
    this.land = null;       // { w, h, v: Uint8Array } 0..255
    this.t2m = [];          // [{ year, w, h, v }] anomalia aria °C
    this.sst = [];          // [{ year, w, h, v }] anomalia mare °C (NaN sulla terra)
    this.currents = null;   // { w, h, uv }
  }

  async load(onProgress = () => {}) {
    const total = 3 + T2M_YEARS.length + SST_YEARS.length;
    let done = 0;
    const tick = (label) => { done++; onProgress(Math.min(1, done / total), label); };
    const img = (path, width) => loadImagePixels(path, this.primaryBase, this.fallbackBase, width);

    const landImg = await img('static/land.png', 720);
    if (landImg) {
      const v = new Uint8Array(landImg.w * landImg.h);
      for (let i = 0; i < v.length; i++) v[i] = landImg.data[i * 4];
      this.land = { w: landImg.w, h: landImg.h, v };
    }
    tick('terre emerse');

    const clim = await img(`clim/sst-${MONTH}.png`, 720);
    tick('climatologia 1993–2020');

    const cur = (await img(`m/cur/2025-${MONTH}.png`, 360)) || (await img(`m/cur/2024-${MONTH}.png`, 360));
    if (cur) this.currents = decodeCurrents(cur);
    tick('correnti');

    const t2m = await Promise.all(T2M_YEARS.map(async (year) => {
      const im = await img(`m/t2m/${year}-${MONTH}.png`, 360);
      tick(`aria ${year}`);
      return im ? { year, ...decodeScalar(im, OFFSET_T2M) } : null;
    }));
    this.t2m = t2m.filter(Boolean);

    // Senza climatologia l'anomalia del mare non si puo' calcolare: meglio nessuna mappa
    // che la temperatura assoluta spacciata per anomalia.
    if (clim) {
      const sst = await Promise.all(SST_YEARS.map(async (year) => {
        const im = await img(`m/sst/${year}-${MONTH}.png`, 720);
        tick(`mare ${year}`);
        return im ? { year, ...decodeScalar(im, OFFSET_SST, clim) } : null;
      }));
      this.sst = sst.filter(Boolean);
    }

    this.ready = true;
    onProgress(1, 'pronto');
    return this;
  }

  // Corrente (u, v in m/s) al punto dato; [0, 0] sulla terra o senza dati.
  sampleCurrent(lonDeg, latDeg, out) {
    if (!this.currents) { out[0] = 0; out[1] = 0; return out; }
    const idx = gridIndex(this.currents, lonDeg, latDeg) * 2;
    out[0] = this.currents.uv[idx];
    out[1] = this.currents.uv[idx + 1];
    return out;
  }
}
