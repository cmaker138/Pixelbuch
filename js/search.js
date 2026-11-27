// Emoji-Suche mit deutschen Namen und Stichwörtern (Daten: emojibase-data, MIT-Lizenz).
// Datensatz: [emoji, name, stichwörter, gruppe]

export const GROUPS = [
  { id: 3, label: 'Tiere & Natur', icon: '🐶' },
  { id: 4, label: 'Essen', icon: '🍓' },
  { id: 0, label: 'Gesichter', icon: '😊' },
  { id: 5, label: 'Fahrzeuge & Orte', icon: '🚗' },
  { id: 6, label: 'Spiel & Feste', icon: '⚽' },
  { id: 7, label: 'Dinge', icon: '🎸' },
  { id: 1, label: 'Menschen', icon: '🧚' },
  { id: 8, label: 'Zeichen', icon: '❤️' },
  { id: 9, label: 'Flaggen', icon: '🏳️' },
];

export const FAVORITES = ['🐱', '🐶', '🦄', '🐼', '🦊', '🐸', '🐙', '🦋', '🐢', '🐳', '🌈', '🌸', '🌻', '🍓', '🍉', '🍦', '🧁', '🍕', '🚗', '🚀', '⚽', '🎈', '❤️', '⭐', '🌞', '🍄', '🎃', '🎄', '👻', '🐝'];

// Typische Kinder-Suchwörter: diese Bilder kommen zuerst
const BOOST = {
  eis: ['🍦', '🍨'], katze: ['🐱', '🐈'], hund: ['🐶', '🐕'], herz: ['❤️', '💖', '💜'], pferd: ['🐴', '🐎'],
  blume: ['🌸', '🌷', '🌻', '🌼'], auto: ['🚗', '🚙', '🏎️'], stern: ['⭐', '🌟'], sonne: ['🌞', '☀️'],
  baum: ['🌳', '🌲', '🎄'], haus: ['🏠', '🏡'], meerjungfrau: ['🧜‍♀️'], prinzessin: ['👸'], fee: ['🧚', '🧚‍♀️'],
  regenbogen: ['🌈'], fisch: ['🐟', '🐠'], vogel: ['🐦', '🐤'], hase: ['🐰', '🐇'], maus: ['🐭', '🐁'],
  baer: ['🐻', '🧸'], teddy: ['🧸'], kuchen: ['🍰', '🎂', '🧁'], pizza: ['🍕'], ball: ['⚽', '🏀'],
  drache: ['🐉', '🐲'], dino: ['🦖', '🦕'], dinosaurier: ['🦖', '🦕'], mond: ['🌙'], geist: ['👻'],
  schmetterling: ['🦋'], marienkaefer: ['🐞'], schildkroete: ['🐢'], wal: ['🐳', '🐋'], panda: ['🐼'],
  krone: ['👑'], rakete: ['🚀'], erdbeere: ['🍓'], apfel: ['🍎', '🍏'], kuh: ['🐮', '🐄'], schwein: ['🐷', '🐖'],
};

let DATA = null;

export async function loadEmoji() {
  if (!DATA) {
    let lastErr = null;
    for (let attempt = 0; attempt < 3 && !DATA; attempt++) {
      try {
        const res = await fetch('data/emoji-de.json', attempt ? { cache: 'reload' } : {});
        if (!res.ok) throw new Error('HTTP ' + res.status);
        DATA = await res.json();
      } catch (e) {
        lastErr = e;
        await new Promise(r => setTimeout(r, 1200 * (attempt + 1)));
      }
    }
    if (!DATA) throw lastErr || new Error('Bilderliste nicht geladen');
    DATA.forEach(r => { r.push(norm(r[1] + ' ' + r[2])); r.push(norm(r[1])); });
  }
  return DATA;
}

function norm(s) {
  return s.toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
}

export function byGroup(group) {
  return DATA ? DATA.filter(r => r[3] === group).map(toItem) : [];
}

export function favorites() {
  if (!DATA) return [];
  const m = new Map(DATA.map(r => [r[0], r]));
  return FAVORITES.map(e => m.get(e)).filter(Boolean).map(toItem);
}

export function search(q) {
  if (!DATA) return [];
  const words = norm(q.trim()).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const boost = BOOST[words.join('')] || [];
  const hits = [];
  for (const r of DATA) {
    const hay = r[4], name = r[5];
    const b = boost.indexOf(r[0]);
    if (b >= 0) { hits.push([1000 - b, r]); continue; }
    if (!words.every(w => hay.includes(w))) continue;
    let score = 0;
    for (const w of words) {
      if (name === w) score += 100;
      else if (name.split(' ').includes(w)) score += 50;
      else if (name.startsWith(w)) score += 30;
      else if (name.includes(w)) score += 15;
      else if (hay.split(' ').includes(w)) score += 10;
      else score += 2;
    }
    score -= name.length * 0.2;           // kurze, einfache Namen zuerst
    if (r[3] === 9) score -= 20;          // Flaggen nach hinten
    hits.push([score, r]);
  }
  hits.sort((a, b) => b[0] - a[0]);
  return hits.slice(0, 120).map(h => toItem(h[1]));
}

function toItem(r) {
  return { emoji: r[0], name: r[1][0].toUpperCase() + r[1].slice(1) };
}
