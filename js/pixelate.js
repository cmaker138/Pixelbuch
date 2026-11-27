// Bild → Pixelmuster.
// 1. Bild in ein Raster aus cols × rows Kästchen mitteln
// 2. Jedes Kästchen der nächstgelegenen Stiftfarbe zuordnen (Lab-Farbraum)
// 3. Selten genutzte Farben zusammenlegen, bis höchstens maxColors übrig sind
// 4. Ergebnis: { cols, rows, cells:[0 = frei, 1..n = Legendennummer], legend:[{name,hex}] }

import { WHITE_ID, hexToRgb, rgbToLab, labDist } from './palette.js';

const SUB = 6; // Unterabtastung pro Kästchen

/** Mittelt eine Bildquelle (Canvas/Image) in ein Raster. Liefert Farben + Deckkraft je Kästchen. */
export function sampleGrid(source, cols) {
  const sw = source.width, sh = source.height;
  const rows = Math.max(1, Math.round(cols * sh / sw));
  const w = cols * SUB, h = rows * SUB;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const cells = new Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      let R = 0, G = 0, B = 0, A = 0;
      for (let y = 0; y < SUB; y++) {
        let i = ((r * SUB + y) * w + col * SUB) * 4;
        for (let x = 0; x < SUB; x++, i += 4) {
          const a = px[i + 3];
          R += px[i] * a; G += px[i + 1] * a; B += px[i + 2] * a; A += a;
        }
      }
      const alpha = A / (SUB * SUB * 255);
      cells[r * cols + col] = A > 0
        ? { r: R / A, g: G / A, b: B / A, a: alpha }
        : { r: 255, g: 255, b: 255, a: 0 };
    }
  }
  return { cols, rows, cells };
}

function saturate(cell, f) {
  const avg = (cell.r + cell.g + cell.b) / 3;
  const cl = v => Math.max(0, Math.min(255, avg + (v - avg) * f));
  return { r: cl(cell.r), g: cl(cell.g), b: cl(cell.b), a: cell.a };
}

/**
 * Baut das fertige Muster.
 * opts: { maxColors, removeBg (Rand-Hintergrund entfernen), saturation (z. B. 1.25 für Fotos) }
 */
export function buildPattern(grid, pens, opts = {}) {
  const { cols, rows } = grid;
  const maxColors = opts.maxColors || 8;
  const active = pens.filter(p => p.on);
  if (!active.some(p => p.id === WHITE_ID)) active.unshift(pens.find(p => p.id === WHITE_ID));
  const palLab = active.map(p => rgbToLab(...hexToRgb(p.hex)));
  const whiteIdx = active.findIndex(p => p.id === WHITE_ID);

  const n = cols * rows;
  const labs = new Array(n);
  const idx = new Int16Array(n).fill(-1);

  // Schritt 2: nächste Stiftfarbe
  for (let i = 0; i < n; i++) {
    let cell = grid.cells[i];
    if (cell.a < 0.5) continue;
    if (opts.saturation && opts.saturation !== 1) cell = saturate(cell, opts.saturation);
    const lab = rgbToLab(cell.r, cell.g, cell.b);
    labs[i] = lab;
    let best = 0, bd = Infinity;
    for (let k = 0; k < palLab.length; k++) {
      const d = labDist(lab, palLab[k]);
      if (d < bd) { bd = d; best = k; }
    }
    idx[i] = best;
  }

  // Hintergrund vom Rand her entfernen (Flood-Fill der häufigsten Randfarbe)
  if (opts.removeBg) {
    const counts = new Map();
    const border = [];
    for (let c = 0; c < cols; c++) { border.push(c, (rows - 1) * cols + c); }
    for (let r = 1; r < rows - 1; r++) { border.push(r * cols, r * cols + cols - 1); }
    for (const i of border) if (idx[i] >= 0) counts.set(idx[i], (counts.get(idx[i]) || 0) + 1);
    let bg = -1, bc = 0;
    for (const [k, v] of counts) if (v > bc) { bc = v; bg = k; }
    if (bg >= 0) {
      const stack = border.filter(i => idx[i] === bg);
      while (stack.length) {
        const i = stack.pop();
        if (idx[i] !== bg) continue;
        idx[i] = -1;
        const r = (i / cols) | 0, c = i % cols;
        if (c > 0) stack.push(i - 1);
        if (c < cols - 1) stack.push(i + 1);
        if (r > 0) stack.push(i - cols);
        if (r < rows - 1) stack.push(i + cols);
      }
    }
  }

  // Weiß = frei lassen
  for (let i = 0; i < n; i++) if (idx[i] === whiteIdx) idx[i] = -1;

  // Schritt 3: auf maxColors reduzieren (seltenste Farbe zur nächstähnlichen verschieben)
  const usage = () => {
    const m = new Map();
    for (let i = 0; i < n; i++) if (idx[i] >= 0) m.set(idx[i], (m.get(idx[i]) || 0) + 1);
    return m;
  };
  let used = usage();
  while (used.size > maxColors) {
    let rare = -1, rc = Infinity;
    for (const [k, v] of used) if (v < rc) { rc = v; rare = k; }
    used.delete(rare);
    const keep = [...used.keys()];
    for (let i = 0; i < n; i++) {
      if (idx[i] !== rare) continue;
      let best = keep[0], bd = Infinity;
      for (const k of keep) {
        const d = labDist(labs[i], palLab[k]);
        if (d < bd) { bd = d; best = k; }
      }
      idx[i] = best;
    }
    used = usage();
  }

  // Schritt 4: Legende nach Häufigkeit sortiert, Nummern 1..n
  const order = [...used.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
  const num = new Map(order.map((k, j) => [k, j + 1]));
  const cells = new Array(n);
  for (let i = 0; i < n; i++) cells[i] = idx[i] >= 0 ? num.get(idx[i]) : 0;
  const legend = order.map(k => ({ name: active[k].name, hex: active[k].hex }));
  return { cols, rows, cells, legend };
}

/** Zeichnet ein Muster (oder eine Ausmal-Fassung) als kleines Bild, z. B. für Vorschau und Buch. */
export function renderPattern(pattern, cellPx, opts = {}) {
  const { cols, rows, cells, legend } = pattern;
  const c = document.createElement('canvas');
  c.width = cols * cellPx; c.height = rows * cellPx;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, c.width, c.height);
  const src = opts.paint || cells;
  for (let i = 0; i < cells.length; i++) {
    const v = src[i];
    if (v > 0 && legend[v - 1]) {
      ctx.fillStyle = legend[v - 1].hex;
      ctx.fillRect((i % cols) * cellPx, ((i / cols) | 0) * cellPx, cellPx, cellPx);
    }
  }
  if (opts.grid && cellPx >= 4) {
    ctx.strokeStyle = 'rgba(80,110,140,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= cols; x++) { ctx.moveTo(x * cellPx + 0.5, 0); ctx.lineTo(x * cellPx + 0.5, c.height); }
    for (let y = 0; y <= rows; y++) { ctx.moveTo(0, y * cellPx + 0.5); ctx.lineTo(c.width, y * cellPx + 0.5); }
    ctx.stroke();
  }
  return c;
}

/** Bildquelle zentriert quadratisch zuschneiden. */
export function cropSquare(source) {
  const s = Math.min(source.width, source.height);
  const c = document.createElement('canvas');
  c.width = s; c.height = s;
  c.getContext('2d').drawImage(source, (source.width - s) / 2, (source.height - s) / 2, s, s, 0, 0, s, s);
  return c;
}

/** Emoji groß auf ein transparentes Canvas zeichnen und auf den sichtbaren Teil zuschneiden. */
export function emojiToCanvas(emoji) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '200px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  ctx.fillText(emoji, size / 2, size / 2 + 10);
  const d = ctx.getImageData(0, 0, size, size).data;
  let x0 = size, y0 = size, x1 = -1, y1 = -1;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (d[(y * size + x) * 4 + 3] > 40) {
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return c;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  out.getContext('2d').drawImage(c, x0, y0, w, h, 0, 0, w, h);
  return out;
}

/** Foto-Datei laden und auf max. maxPx verkleinern (Ausrichtung übernimmt der Browser). */
export function loadImageFile(file, maxPx = 1200) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const f = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * f);
      c.height = Math.round(img.naturalHeight * f);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Bild konnte nicht geladen werden')); };
    img.src = url;
  });
}
