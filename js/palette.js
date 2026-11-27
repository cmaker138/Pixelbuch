// Stiftpalette: Standardfarben eines Buntstift-/Filzstift-Sets.
// "Weiß" ist besonders: weiße Kästchen bleiben auf dem Papier einfach frei.

export const WHITE_ID = 'weiss';

export const DEFAULT_PENS = [
  { id: WHITE_ID, name: 'Weiß (frei)', hex: '#FFFFFF', on: true },
  { id: 'hellgelb', name: 'Hellgelb', hex: '#FFF27A', on: true },
  { id: 'gelb', name: 'Gelb', hex: '#FFD400', on: true },
  { id: 'ocker', name: 'Ocker', hex: '#D4A017', on: true },
  { id: 'orange', name: 'Orange', hex: '#FF8C1A', on: true },
  { id: 'rot', name: 'Rot', hex: '#E52521', on: true },
  { id: 'dunkelrot', name: 'Dunkelrot', hex: '#A3161A', on: true },
  { id: 'rosa', name: 'Rosa', hex: '#FF9EC7', on: true },
  { id: 'pink', name: 'Pink', hex: '#E6378D', on: true },
  { id: 'flieder', name: 'Flieder', hex: '#C39BD3', on: true },
  { id: 'lila', name: 'Lila', hex: '#8E44AD', on: true },
  { id: 'hellblau', name: 'Hellblau', hex: '#7EC8F2', on: true },
  { id: 'blau', name: 'Blau', hex: '#1F6FD1', on: true },
  { id: 'dunkelblau', name: 'Dunkelblau', hex: '#1B2F80', on: true },
  { id: 'tuerkis', name: 'Türkis', hex: '#19B5B0', on: true },
  { id: 'hellgruen', name: 'Hellgrün', hex: '#8BD448', on: true },
  { id: 'gruen', name: 'Grün', hex: '#2E9E3E', on: true },
  { id: 'dunkelgruen', name: 'Dunkelgrün', hex: '#1E5E2B', on: true },
  { id: 'haut', name: 'Hautfarbe', hex: '#F6C8A0', on: true },
  { id: 'hellbraun', name: 'Hellbraun', hex: '#C88A4E', on: true },
  { id: 'braun', name: 'Braun', hex: '#7A4A24', on: true },
  { id: 'grau', name: 'Grau', hex: '#9AA0A6', on: true },
  { id: 'dunkelgrau', name: 'Dunkelgrau', hex: '#4F5459', on: true },
  { id: 'schwarz', name: 'Schwarz', hex: '#1A1A1A', on: true },
];

const KEY = 'pixelbuch.pens';

export function loadPens() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const pens = JSON.parse(raw);
      if (Array.isArray(pens) && pens.some(p => p.id === WHITE_ID)) return pens;
    }
  } catch (e) { /* privater Modus o. Ä. → Standard */ }
  return DEFAULT_PENS.map(p => ({ ...p }));
}

export function savePens(pens) {
  try { localStorage.setItem(KEY, JSON.stringify(pens)); } catch (e) { /* ignorieren */ }
}

export function resetPens() {
  try { localStorage.removeItem(KEY); } catch (e) { /* ignorieren */ }
  return DEFAULT_PENS.map(p => ({ ...p }));
}

// ---- Farbmathematik (sRGB → CIE Lab), damit "nächste Farbe" so wirkt, wie das Auge es sieht

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lin(c) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function rgbToLab(r, g, b) {
  const R = lin(r), G = lin(g), B = lin(b);
  let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  let y = (R * 0.2126 + G * 0.7152 + B * 0.0722);
  let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  x = f(x); y = f(y); z = f(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function labDist(a, b) {
  const dl = a[0] - b[0], da = a[1] - b[1], db = a[2] - b[2];
  return dl * dl + da * da + db * db;
}

// Helligkeit für lesbare Zahlen (schwarz auf hell, weiß auf dunkel)
export function isDark(hex) {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 140;
}
