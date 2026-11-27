// Pixelbuch – Steuerung der Oberfläche.
import { loadPens, savePens, resetPens, WHITE_ID, isDark } from './palette.js';
import { sampleGrid, buildPattern, renderPattern, cropSquare, emojiToCanvas, loadImageFile } from './pixelate.js';
import { GridView } from './grid-view.js';
import * as lib from './library.js';
import * as S from './search.js';

export const VERSION = '1.0.1';
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);

let pens = loadPens();
let current = 'v-suchen';
let settingsReturn = 'v-suchen';

// ======================================================================
// Navigation
// ======================================================================
const TAB_OF = { 'v-suchen': 'v-suchen', 'v-foto': 'v-foto', 'v-buch': 'v-buch', 'v-seite': 'v-buch', 'v-raster': 'v-buch' };

function show(id) {
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== id; });
  current = id;
  const fullscreen = id === 'v-raster';
  $('tabbar').hidden = fullscreen;
  $('top').hidden = fullscreen;
  const tab = TAB_OF[id] || (id === 'v-erstellen' && creation ? creation.from : null);
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('on', b.dataset.go === tab));
  const v = $(id);
  if (v && !fullscreen) v.scrollTop = 0;
}

async function go(id) {
  if (id === 'v-buch') await openBook();
  else show(id);
}

document.addEventListener('click', e => {
  const goBtn = e.target.closest('[data-go]');
  if (goBtn) { go(goBtn.dataset.go); return; }
  const back = e.target.closest('[data-back]');
  if (back) {
    if (current === 'v-erstellen') show(creation ? creation.from : 'v-suchen');
    else if (current === 'v-einstellungen') go(settingsReturn);
  }
});

$('btn-settings').addEventListener('click', () => {
  if (current !== 'v-einstellungen') settingsReturn = current === 'v-erstellen' ? 'v-suchen' : current;
  renderSettings();
  show('v-einstellungen');
});

let toastTimer = 0;
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ======================================================================
// Suchen
// ======================================================================
let activeGroup = 'fav';

function renderGroups() {
  const items = [{ id: 'fav', label: 'Beliebt', icon: '⭐' }, ...S.GROUPS];
  $('groups').innerHTML = items.map(g =>
    `<button class="chip${g.id === activeGroup ? ' on' : ''}" data-group="${g.id}">${g.icon} ${esc(g.label)}</button>`).join('');
}

function renderResults(items, title) {
  $('results-title').textContent = title;
  if (!items.length) {
    $('results').innerHTML = `<p class="muted" style="grid-column:1/-1">Dazu habe ich leider nichts gefunden. Versuch ein anderes Wort, zum Beispiel „Hund“, „Blume“ oder „Auto“.</p>`;
    return;
  }
  $('results').innerHTML = items.map(it =>
    `<button class="emoji-tile" data-emoji="${esc(it.emoji)}" data-name="${esc(it.name)}"><span class="e">${it.emoji}</span><span class="n">${esc(it.name)}</span></button>`).join('');
}

function showGroup(id) {
  activeGroup = id;
  renderGroups();
  if (id === 'fav') renderResults(S.favorites(), 'Beliebt');
  else {
    const g = S.GROUPS.find(x => String(x.id) === String(id));
    renderResults(S.byGroup(g.id), g.label);
  }
}

$('groups').addEventListener('click', e => {
  const b = e.target.closest('[data-group]');
  if (!b) return;
  $('q').value = '';
  showGroup(b.dataset.group === 'fav' ? 'fav' : Number(b.dataset.group));
});

let searchTimer = 0;
$('q').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    const q = $('q').value.trim();
    if (!q) { showGroup(activeGroup); return; }
    activeGroup = null; renderGroups();
    renderResults(S.search(q), `Treffer für „${q}“`);
  }, 180);
});
$('q').addEventListener('keydown', e => { if (e.key === 'Enter') $('q').blur(); });

$('results').addEventListener('click', e => {
  const t = e.target.closest('[data-emoji]');
  if (!t) return;
  startCreate({ kind: 'emoji', emoji: t.dataset.emoji, title: t.dataset.name, source: emojiToCanvas(t.dataset.emoji), from: 'v-suchen' });
});

// ======================================================================
// Foto
// ======================================================================
async function onPhotoPicked(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  try {
    const canvas = await loadImageFile(file, 1200);
    startCreate({ kind: 'foto', title: 'Mein Foto', source: canvas, from: 'v-foto' });
  } catch (err) {
    toast('Das Bild konnte ich leider nicht öffnen.');
  }
}
$('in-camera').addEventListener('change', e => onPhotoPicked(e.target));
$('in-gallery').addEventListener('change', e => onPhotoPicked(e.target));

// ======================================================================
// Erstellen (Größe, Farben einstellen)
// ======================================================================
let creation = null;
const PAPER = { cols: 34, rows: 48 }; // A4-Heft, 5-mm-Karos, mit Rand

function startCreate(o) {
  const isPhoto = o.kind === 'foto';
  creation = { ...o, cols: isPhoto ? 32 : 16, colors: isPhoto ? 8 : 6, crop: 'full', removeBg: false, square: null, pattern: null };
  $('c-title').value = o.title;
  $('c-size').value = creation.cols;
  $('c-colors').value = creation.colors;
  $('c-photo-opts').hidden = !isPhoto;
  $('c-removebg').checked = false;
  document.querySelectorAll('#c-crop button').forEach(b => b.classList.toggle('on', b.dataset.crop === 'full'));
  show('v-erstellen');
  updatePreview();
}

function makePattern(cr) {
  let src = cr.source;
  if (cr.kind === 'foto' && cr.crop === 'square') src = cr.square || (cr.square = cropSquare(cr.source));
  const grid = sampleGrid(src, cr.cols);
  return buildPattern(grid, pens, { maxColors: cr.colors, removeBg: cr.removeBg, saturation: cr.kind === 'foto' ? 1.3 : 1 });
}

let previewRaf = 0;
function updatePreview() {
  if (previewRaf) return;
  previewRaf = requestAnimationFrame(() => {
    previewRaf = 0;
    const cr = creation;
    const p = cr.pattern = makePattern(cr);
    const cellPx = Math.max(4, Math.floor(560 / Math.max(p.cols, p.rows)));
    const img = renderPattern(p, cellPx, { grid: true });
    const cv = $('c-preview');
    cv.width = img.width; cv.height = img.height;
    cv.getContext('2d').drawImage(img, 0, 0);

    $('c-size-label').textContent = `${p.cols} × ${p.rows} Kästchen`;
    $('c-colors-label').textContent = `${p.legend.length} Farben`;
    const filled = p.cells.filter(v => v > 0).length;
    const fit = $('c-fit');
    if (p.cols <= PAPER.cols && p.rows <= PAPER.rows) {
      fit.className = 'fit'; fit.textContent = `✓ Passt auf eine Heftseite (5-mm-Karos). Du malst ${filled} Kästchen aus.`;
    } else if (p.cols <= PAPER.rows && p.rows <= PAPER.cols) {
      fit.className = 'fit'; fit.textContent = `✓ Passt auf eine quer gelegte Heftseite. Du malst ${filled} Kästchen aus.`;
    } else {
      fit.className = 'fit warn'; fit.textContent = `Größer als eine Heftseite – nimm ein großes Karo-Blatt oder mach das Bild kleiner. (${filled} Kästchen)`;
    }
    $('c-legend').innerHTML = p.legend.map((l, i) => legendChip(i + 1, l)).join('');
  });
}

function legendChip(n, l, extra = '') {
  const txt = isDark(l.hex) ? '#fff' : '#1E2A36';
  return `<span class="lchip"${extra}><span class="sw" style="background:${l.hex};color:${txt}">${n}</span>${esc(l.name)}</span>`;
}

$('c-size').addEventListener('input', e => { creation.cols = Number(e.target.value); updatePreview(); });
$('c-colors').addEventListener('input', e => { creation.colors = Number(e.target.value); updatePreview(); });
$('c-removebg').addEventListener('change', e => { creation.removeBg = e.target.checked; updatePreview(); });
$('c-crop').addEventListener('click', e => {
  const b = e.target.closest('[data-crop]');
  if (!b) return;
  creation.crop = b.dataset.crop;
  document.querySelectorAll('#c-crop button').forEach(x => x.classList.toggle('on', x === b));
  updatePreview();
});

function thumbOf(pattern, paint) {
  const cell = Math.max(2, Math.floor(240 / Math.max(pattern.cols, pattern.rows)));
  return renderPattern(pattern, cell, paint ? { paint } : {}).toDataURL('image/png');
}

$('c-save').addEventListener('click', async () => {
  const cr = creation;
  if (!cr || !cr.pattern) return;
  if (!cr.pattern.legend.length) { toast('Das Bild ist leer – probier weniger „Hintergrund weglassen“.'); return; }
  const page = {
    id: lib.newId(),
    title: $('c-title').value.trim() || cr.title,
    created: Date.now(),
    source: cr.kind,
    emoji: cr.emoji || null,
    pattern: cr.pattern,
    paint: null,
    done: [],
    thumb: thumbOf(cr.pattern),
    photo: null,
  };
  try {
    await lib.savePage(page);
    lib.askPersistent();
    toast('Im Buch gespeichert 📖');
    openRaster(page, 'abmal');
  } catch (err) {
    toast('Speichern hat nicht geklappt: ' + err.message, 4000);
  }
});

// ======================================================================
// Raster (Abmalen / Ausmalen)
// ======================================================================
let rPage = null;
let saveTimer = 0;
let celebrated = false;

const gv = new GridView($('r-canvas'), {
  onChange: () => scheduleSave(),
  onStatus: st => renderStatus(st),
});

function scheduleSave() {
  if (!rPage) return;
  rPage.paint = gv.paint.slice();
  rPage.done = [...gv.done];
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => lib.savePage(rPage).catch(() => toast('Speichern hat nicht geklappt.')), 500);
}

async function flushSave() {
  if (!rPage) return;
  clearTimeout(saveTimer);
  rPage.paint = gv.paint.slice();
  rPage.done = [...gv.done];
  await lib.savePage(rPage);
}

function openRaster(page, mode) {
  rPage = page;
  celebrated = false;
  show('v-raster');
  gv.load(page.pattern, page.paint, page.done);
  setMode(mode);
}

function setMode(mode) {
  gv.setMode(mode);
  document.querySelectorAll('#r-mode button').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
  document.querySelector('.tools-abmal').hidden = mode !== 'abmal';
  document.querySelector('.tools-malen').hidden = mode !== 'malen';
  renderLegend();
}

function renderLegend() {
  const p = gv.pattern;
  if (!p) return;
  const counts = new Array(p.legend.length + 1).fill(0);
  p.cells.forEach(v => counts[v]++);
  let html = '';
  if (gv.mode === 'malen') {
    html += `<button class="lchip eraser${gv.color === 0 ? ' on' : ''}" data-n="0"><span class="sw">🧽</span>Radierer</button>`;
  }
  html += p.legend.map((l, i) => {
    const n = i + 1;
    const on = gv.mode === 'abmal' ? gv.filter === n : gv.color === n;
    const txt = isDark(l.hex) ? '#fff' : '#1E2A36';
    return `<button class="lchip${on ? ' on' : ''}" data-n="${n}"><span class="sw" style="background:${l.hex};color:${txt}">${n}</span>${esc(l.name)} <span class="cnt">${counts[n]}×</span></button>`;
  }).join('');
  $('r-legend').innerHTML = html;
}

$('r-legend').addEventListener('click', e => {
  const b = e.target.closest('[data-n]');
  if (!b) return;
  const n = Number(b.dataset.n);
  if (gv.mode === 'abmal') {
    gv.setFilter(n);
    if (gv.filter) toast(`Nur Farbe ${n} wird gezeigt – nochmal tippen zeigt alle.`, 2000);
  } else gv.setColor(n);
  renderLegend();
});

function renderStatus(st) {
  const el = $('r-status');
  if (st.kind === 'hint') {
    el.innerHTML = `<span>👆 Tippe auf eine Zeile – dann siehst du, welche Kästchen du der Reihe nach malst.</span>` +
      (st.doneCount ? ` <span class="run">✓ ${st.doneCount} Zeilen fertig</span>` : '');
    return;
  }
  if (st.kind === 'progress') {
    el.innerHTML = `<span class="lbl">🎨 ${st.right} von ${st.total} Kästchen richtig</span><span class="muted">Mit zwei Fingern zoomen und schieben.</span>`;
    if (st.total > 0 && st.right === st.total && !celebrated) {
      celebrated = true;
      toast('🎉 Fertig ausgemalt – super gemacht!', 3500);
    }
    return;
  }
  // Zeile ausgewählt
  const p = gv.pattern;
  let html = `<span class="lbl">Zeile ${st.row}${st.done ? ' ✓' : ''}${st.cell ? ` · Spalte ${st.cell.col}` : ''}:</span>`;
  if (!st.runs.length) html += '<span class="muted">bleibt ganz frei</span>';
  html += st.runs.map(r => {
    if (r.v === 0) return `<span class="run free">${r.n} frei</span>`;
    const txt = isDark(r.hex) ? '#fff' : '#1E2A36';
    return `<span class="run"><span class="dot" style="background:${r.hex};color:${txt}">${r.v}</span>${r.n}× ${esc(r.name)}</span>`;
  }).join('');
  el.innerHTML = html;
  // alle Zeilen fertig?
  if (st.done && p) {
    let all = true;
    for (let r = 0; r < p.rows; r++) if (!gv.done.has(r) && !gv._rowEmpty(r)) { all = false; break; }
    if (all && !celebrated) { celebrated = true; toast('🎉 Alles abgemalt! Mach ein Foto von deinem Blatt fürs Buch.', 4000); }
  }
}

$('r-mode').addEventListener('click', e => {
  const b = e.target.closest('[data-mode]');
  if (b) setMode(b.dataset.mode);
});
$('r-done').addEventListener('click', () => {
  if (gv.selRow < 0) { toast('Tippe zuerst auf eine Zeile.'); return; }
  gv.toggleRowDone();
});
$('r-colors').addEventListener('click', () => $('r-colors').classList.toggle('on', !gv.toggleColors()));
$('r-solution').addEventListener('click', () => $('r-solution').classList.toggle('on', gv.toggleSolution()));
$('r-undo').addEventListener('click', () => gv.undoStep());
$('r-zoomin').addEventListener('click', () => gv.zoom(1.25));
$('r-zoomout').addEventListener('click', () => gv.zoom(0.8));
$('r-fit').addEventListener('click', () => gv.fit());
$('r-back').addEventListener('click', async () => {
  try { await flushSave(); } catch (e) { /* weiter */ }
  const id = rPage && rPage.id;
  await loadPages();
  const idx = pages.findIndex(p => p.id === id);
  if (idx >= 0) openPage(idx); else openBook();
});

// ======================================================================
// Mein Buch
// ======================================================================
let pages = [];
let pageIdx = 0;
let photoUrl = null;

async function loadPages() {
  try { pages = await lib.allPages(); } catch (e) { pages = []; toast('Das Buch konnte nicht geladen werden.'); }
}

function hasPaint(p) { return Array.isArray(p.paint) && p.paint.some(v => v > 0); }

async function openBook() {
  await loadPages();
  $('b-count').textContent = pages.length === 1 ? '1 Bild' : `${pages.length} Bilder`;
  $('b-empty').hidden = pages.length > 0;
  $('b-shelf').innerHTML = pages.map((p, i) => ({ p, i })).reverse().map(({ p, i }) => `
    <button class="book-card" data-idx="${i}">
      <img src="${p.thumb}" alt="">
      <span class="badges">${p.photo ? '📷' : ''}${hasPaint(p) ? '🎨' : ''}</span>
      <span class="t">${esc(p.title)}</span>
      <span class="muted small">Seite ${i + 1} · ${new Date(p.created).toLocaleDateString('de-DE')}</span>
    </button>`).join('');
  show('v-buch');
}

$('b-shelf').addEventListener('click', e => {
  const c = e.target.closest('[data-idx]');
  if (c) openPage(Number(c.dataset.idx));
});

function openPage(idx) {
  if (!pages.length) { openBook(); return; }
  pageIdx = Math.max(0, Math.min(pages.length - 1, idx));
  const p = pages[pageIdx];
  const pat = p.pattern;
  $('s-no').textContent = `Seite ${pageIdx + 1} von ${pages.length}`;
  $('s-prev').disabled = pageIdx === 0;
  $('s-next').disabled = pageIdx === pages.length - 1;
  $('s-title').value = p.title;
  $('s-meta').textContent = `${new Date(p.created).toLocaleDateString('de-DE')} · ${pat.cols} × ${pat.rows} Kästchen · ${pat.legend.length} Farben`;
  const cell = Math.max(3, Math.floor(360 / Math.max(pat.cols, pat.rows)));
  $('s-img-pattern').src = renderPattern(pat, cell, { grid: true }).toDataURL('image/png');
  $('s-img-paint').src = renderPattern(pat, cell, { grid: true, paint: p.paint || new Array(pat.cells.length).fill(0) }).toDataURL('image/png');
  if (photoUrl) { URL.revokeObjectURL(photoUrl); photoUrl = null; }
  const img = $('s-img-photo');
  if (p.photo instanceof Blob) {
    photoUrl = URL.createObjectURL(p.photo);
    img.src = photoUrl; img.classList.add('photo'); img.hidden = false;
    $('s-photo-empty').hidden = true;
  } else {
    img.hidden = true; img.removeAttribute('src');
    $('s-photo-empty').hidden = false;
  }
  show('v-seite');
}

$('s-prev').addEventListener('click', () => openPage(pageIdx - 1));
$('s-next').addEventListener('click', () => openPage(pageIdx + 1));
$('s-abmal').addEventListener('click', () => openRaster(pages[pageIdx], 'abmal'));
$('s-malen').addEventListener('click', () => openRaster(pages[pageIdx], 'malen'));
$('s-title').addEventListener('change', async () => {
  const p = pages[pageIdx];
  p.title = $('s-title').value.trim() || p.title;
  $('s-title').value = p.title;
  await lib.savePage(p);
});
$('s-photo-in').addEventListener('change', async e => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const canvas = await loadImageFile(file, 1600);
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.85));
    const p = pages[pageIdx];
    p.photo = blob;
    await lib.savePage(p);
    openPage(pageIdx);
    toast('Foto ins Buch geklebt 📷');
  } catch (err) {
    toast('Das Foto konnte nicht gespeichert werden.');
  }
});
$('s-delete').addEventListener('click', async () => {
  const p = pages[pageIdx];
  if (!confirm(`„${p.title}“ wirklich aus dem Buch entfernen?`)) return;
  await lib.deletePage(p.id);
  toast('Seite entfernt');
  openBook();
});

// ======================================================================
// Einstellungen
// ======================================================================
function renderSettings() {
  $('pens').innerHTML = pens.map((p, i) => `
    <div class="pen${p.on ? '' : ' off'}" data-i="${i}">
      <input type="checkbox" ${p.on ? 'checked' : ''} ${p.id === WHITE_ID ? 'disabled' : ''} aria-label="${esc(p.name)} verwenden">
      <input type="color" value="${p.hex}" ${p.id === WHITE_ID ? 'disabled' : ''} aria-label="Farbe">
      <input type="text" value="${esc(p.name)}" maxlength="24" aria-label="Name">
    </div>`).join('');
  $('app-version').textContent = VERSION;
  storageInfo();
}

$('pens').addEventListener('change', e => {
  const row = e.target.closest('[data-i]');
  if (!row) return;
  const p = pens[Number(row.dataset.i)];
  if (e.target.type === 'checkbox') { p.on = e.target.checked; row.classList.toggle('off', !p.on); }
  if (e.target.type === 'color') p.hex = e.target.value.toUpperCase();
  if (e.target.type === 'text') p.name = e.target.value.trim() || p.name;
  if (pens.filter(x => x.on && x.id !== WHITE_ID).length < 2) {
    p.on = true; e.target.checked = true; row.classList.remove('off');
    toast('Mindestens zwei Farben müssen an sein.');
  }
  savePens(pens);
});
$('pens-reset').addEventListener('click', () => { pens = resetPens(); renderSettings(); toast('Standardfarben wiederhergestellt'); });

async function storageInfo() {
  let txt = '';
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      txt = `Belegt: ${(est.usage / 1048576).toFixed(1)} MB`;
    }
    if (navigator.storage && navigator.storage.persisted) {
      txt += (await navigator.storage.persisted()) ? ' · dauerhaft gespeichert ✓' : ' · Tipp: App zum Home-Bildschirm hinzufügen, dann bleiben die Bilder sicherer erhalten.';
    }
  } catch (e) { /* egal */ }
  $('storage-info').textContent = txt;
}

$('backup-out').addEventListener('click', async () => {
  try {
    const blob = await lib.exportBook();
    const name = `pixelbuch-sicherung-${new Date().toISOString().slice(0, 10)}.json`;
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Pixelbuch-Sicherung' }); return; }
      catch (err) { if (err.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (err) {
    toast('Sichern hat nicht geklappt: ' + err.message, 4000);
  }
});

$('backup-in').addEventListener('change', async e => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const n = await lib.importBook(file);
    toast(`${n} Seiten ins Buch geladen 📖`);
  } catch (err) {
    toast(err.message, 4000);
  }
});

// ======================================================================
// Start
// ======================================================================
async function init() {
  renderGroups();
  try {
    await S.loadEmoji();
    showGroup('fav');
  } catch (e) {
    $('results').innerHTML = `<p class="muted" style="grid-column:1/-1">Die Bilderliste konnte gerade nicht geladen werden. Bitte Internet prüfen und die App neu öffnen. (Foto und Mein Buch funktionieren trotzdem.)</p>`;
  }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !params.has('test') && !params.has('shot')) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline-Modus nicht verfügbar */ });
  }
  if (params.has('test')) (await import('./selftest.js')).run({ S, lib, makePattern, emojiToCanvas, pens, gv, openRaster, show });
  if (params.has('shot')) (await import('./selftest.js')).shot(params.get('shot'), { S, lib, startCreate, openRaster, openBook, openPage, loadPages, emojiToCanvas, makePattern, thumbOf, gv, setMode, show, renderSettings, getPages: () => pages });
}
init();
