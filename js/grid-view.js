// Raster-Ansicht mit zwei Modi:
//  'abmal'  – Vorlage zum Übertragen aufs Karopapier (Nummern, Zeile antippen, Zeile abhaken)
//  'malen'  – digital ausmalen (Kästchen antippen/überwischen)
// Bedienung: 1 Finger = verschieben (abmal) bzw. malen (malen); 2 Finger = zoomen + verschieben.

import { isDark } from './palette.js';

const HEAD = 30;          // Breite der Nummernleisten (CSS-Pixel)
const MIN_S = 6, MAX_S = 90;

export class GridView {
  constructor(canvas, callbacks = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.cb = callbacks;     // onChange(), onStatus(text), onRowSelect(row)
    this.pattern = null;
    this.mode = 'abmal';
    this.showColors = true;
    this.showSolution = false;
    this.filter = 0;
    this.color = 1;          // Malfarbe (Legendennummer, 0 = Radierer)
    this.selRow = -1; this.selCol = -1;
    this.done = new Set();
    this.paint = null;
    this.undo = [];
    this.s = 20; this.ox = HEAD; this.oy = HEAD;
    this.pointers = new Map();
    this.W = 0; this.H = 0;
    this._raf = 0;
    this._bind();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
  }

  // ---------- Öffentliche Schnittstelle ----------
  load(pattern, paint, doneRows) {
    this.pattern = pattern;
    this.paint = paint && paint.length === pattern.cells.length ? paint.slice() : new Array(pattern.cells.length).fill(0);
    this.done = new Set(doneRows || []);
    this.undo = [];
    this.selRow = -1; this.selCol = -1; this.filter = 0;
    this.color = 1;
    this.userMoved = false;
    this.resize();
    this.fit();
  }
  setMode(m) { this.mode = m; this.filter = 0; this.draw(); this._status(); }
  setFilter(n) { this.filter = this.filter === n ? 0 : n; this.draw(); }
  setColor(n) { this.color = n; this._status(); }
  toggleColors() { this.showColors = !this.showColors; this.draw(); return this.showColors; }
  toggleSolution() { this.showSolution = !this.showSolution; this.draw(); return this.showSolution; }
  zoom(f) { this._zoomAt(f, this.W / 2, this.H / 2); }

  toggleRowDone(r = this.selRow) {
    if (r < 0) return;
    if (this.done.has(r)) this.done.delete(r); else this.done.add(r);
    // nach dem Abhaken automatisch zur nächsten offenen Zeile springen
    if (this.done.has(r)) {
      let next = r + 1;
      while (next < this.pattern.rows && (this.done.has(next) || this._rowEmpty(next))) next++;
      if (next < this.pattern.rows) this._selectRow(next, -1);
    }
    this.draw(); this._status();
    this.cb.onChange && this.cb.onChange();
  }

  undoStep() {
    const prev = this.undo.pop();
    if (prev) { this.paint = prev; this.draw(); this._status(); this.cb.onChange && this.cb.onChange(); }
  }

  progress() {
    const { cells } = this.pattern;
    let total = 0, right = 0, painted = 0;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] > 0) { total++; if (this.paint[i] === cells[i]) right++; }
      if (this.paint[i] > 0) painted++;
    }
    return { total, right, painted };
  }

  fit() {
    if (!this.pattern) return;
    const { cols, rows } = this.pattern;
    const availW = this.W - HEAD - 12, availH = this.H - HEAD - 12;
    this.s = Math.max(MIN_S, Math.min(MAX_S, Math.floor(Math.min(availW / cols, availH / rows))));
    this.ox = HEAD + Math.max(6, (this.W - HEAD - cols * this.s) / 2);
    this.oy = HEAD + Math.max(6, (this.H - HEAD - rows * this.s) / 2);
    this.draw();
  }

  resize() {
    const box = this.cv.parentElement.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const dpr = window.devicePixelRatio || 1;
    this.W = box.width; this.H = box.height;
    this.cv.width = Math.round(box.width * dpr);
    this.cv.height = Math.round(box.height * dpr);
    this.cv.style.width = box.width + 'px';
    this.cv.style.height = box.height + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Solange sie nicht selbst gezoomt/verschoben hat: bei Größenänderung (Drehen, Statuszeile) neu einpassen
    if (!this.userMoved && this.pattern) this.fit(); else { if (this.pattern) this._clamp(); this.draw(); }
  }

  // ---------- Zeichnen ----------
  draw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this._draw(); });
  }

  _draw() {
    const p = this.pattern, ctx = this.ctx;
    if (!p || !this.W) return;
    const { cols, rows, cells, legend } = p;
    const s = this.s, ox = this.ox, oy = this.oy, W = this.W, H = this.H;
    ctx.fillStyle = '#EEF2F6';
    ctx.fillRect(0, 0, W, H);

    const c0 = Math.max(0, Math.floor((HEAD - ox) / s)), c1 = Math.min(cols - 1, Math.floor((W - ox) / s));
    const r0 = Math.max(0, Math.floor((HEAD - oy) / s)), r1 = Math.min(rows - 1, Math.floor((H - oy) / s));

    // Papier
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(ox, oy, cols * s, rows * s);

    const numbers = s >= 13;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.floor(s * 0.52)}px -apple-system, system-ui, sans-serif`;

    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * cols + c, v = cells[i];
        const x = ox + c * s, y = oy + r * s;
        let fill = null, text = null, textColor = '#30475E';
        if (this.mode === 'abmal') {
          if (v > 0) {
            const hex = legend[v - 1].hex;
            const faded = this.filter && v !== this.filter;
            if (faded) { fill = '#F3F5F7'; textColor = '#C3CBD3'; }
            else if (this.showColors) { fill = hex; textColor = isDark(hex) ? '#FFFFFF' : '#1E2A36'; }
            text = numbers ? String(v) : null;
          }
        } else {
          const pv = this.paint[i];
          if (pv > 0) {
            fill = legend[pv - 1].hex;
          } else if (v > 0) {
            if (this.showSolution) fill = legend[v - 1].hex + '55';
            text = numbers ? String(v) : null; textColor = '#9AA8B6';
          }
        }
        if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, s, s); }
        if (text) { ctx.fillStyle = textColor; ctx.fillText(text, x + s / 2, y + s / 2 + 1); }
      }
    }

    // erledigte Zeilen leicht abdecken
    if (this.mode === 'abmal') {
      for (const r of this.done) {
        if (r < r0 || r > r1) continue;
        ctx.fillStyle = 'rgba(255,255,255,0.62)';
        ctx.fillRect(ox, oy + r * s, cols * s, s);
      }
    }

    // Gitterlinien: dünn je Kästchen, kräftig alle 5
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#C5D0DB';
    ctx.beginPath();
    for (let c = c0; c <= c1 + 1; c++) { if (c % 5) { const x = Math.round(ox + c * s) + 0.5; ctx.moveTo(x, oy); ctx.lineTo(x, oy + rows * s); } }
    for (let r = r0; r <= r1 + 1; r++) { if (r % 5) { const y = Math.round(oy + r * s) + 0.5; ctx.moveTo(ox, y); ctx.lineTo(ox + cols * s, y); } }
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#5B6F84';
    ctx.beginPath();
    for (let c = 0; c <= cols; c += 5) { const x = Math.round(ox + c * s); ctx.moveTo(x, oy); ctx.lineTo(x, oy + rows * s); }
    for (let r = 0; r <= rows; r += 5) { const y = Math.round(oy + r * s); ctx.moveTo(ox, y); ctx.lineTo(ox + cols * s, y); }
    ctx.moveTo(ox + cols * s, oy); ctx.lineTo(ox + cols * s, oy + rows * s);
    ctx.moveTo(ox, oy + rows * s); ctx.lineTo(ox + cols * s, oy + rows * s);
    ctx.stroke();

    // ausgewählte Zeile / Spalte
    if (this.selRow >= 0) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#7C5CFF';
      ctx.strokeRect(ox - 1.5, oy + this.selRow * s - 1.5, cols * s + 3, s + 3);
      if (this.selCol >= 0) {
        ctx.strokeStyle = '#FFB703';
        ctx.strokeRect(ox + this.selCol * s - 1.5, oy + this.selRow * s - 1.5, s + 3, s + 3);
      }
    }

    // Nummernleisten (bleiben beim Verschieben stehen)
    ctx.fillStyle = '#FFF8EC';
    ctx.fillRect(0, 0, W, HEAD);
    ctx.fillRect(0, 0, HEAD, H);
    const every = s >= 20 ? 1 : s >= 11 ? 5 : 10;
    ctx.save();
    ctx.beginPath(); ctx.rect(HEAD, 0, W - HEAD, HEAD); ctx.clip();
    for (let c = c0; c <= c1; c++) {
      const n = c + 1;
      if (n % every && n !== 1) continue;
      const big = n % 5 === 0;
      ctx.font = `${big ? 700 : 500} ${Math.min(13, Math.max(10, s * 0.5))}px -apple-system, system-ui, sans-serif`;
      ctx.fillStyle = c === this.selCol ? '#C77700' : big ? '#2B3A4A' : '#7A8796';
      ctx.fillText(String(n), ox + c * s + s / 2, HEAD / 2 + 1);
    }
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.rect(0, HEAD, HEAD, H - HEAD); ctx.clip();
    for (let r = r0; r <= r1; r++) {
      const n = r + 1, y = oy + r * s;
      if (this.done.has(r) && this.mode === 'abmal') {
        ctx.fillStyle = '#3CC48A';
        ctx.fillRect(2, y + 1, HEAD - 4, s - 2);
      } else if (r === this.selRow) {
        ctx.fillStyle = '#7C5CFF';
        ctx.fillRect(2, y + 1, HEAD - 4, s - 2);
      }
      if (n % every && n !== 1 && r !== this.selRow && !this.done.has(r)) continue;
      const big = n % 5 === 0;
      ctx.font = `${big ? 700 : 500} ${Math.min(13, Math.max(9, s * 0.5))}px -apple-system, system-ui, sans-serif`;
      const highlighted = r === this.selRow || (this.done.has(r) && this.mode === 'abmal');
      ctx.fillStyle = highlighted ? '#FFFFFF' : big ? '#2B3A4A' : '#7A8796';
      const label = this.done.has(r) && this.mode === 'abmal' && s >= 16 ? '✓' : String(n);
      if (s >= 9 || big) ctx.fillText(label, HEAD / 2, y + s / 2 + 1);
    }
    ctx.restore();
    ctx.fillStyle = '#FFE7B8';
    ctx.fillRect(0, 0, HEAD, HEAD);
  }

  // ---------- Bedienung ----------
  _bind() {
    const cv = this.cv;
    cv.style.touchAction = 'none';
    cv.addEventListener('pointerdown', e => this._down(e));
    cv.addEventListener('pointermove', e => this._move(e));
    cv.addEventListener('pointerup', e => this._up(e));
    cv.addEventListener('pointercancel', e => this._up(e, true));
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      const pt = this._pt(e);
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0 && !e.shiftKey) this._zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, pt.x, pt.y);
    }, { passive: false });
  }

  _pt(e) {
    const b = this.cv.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  }

  _cellAt(x, y) {
    const p = this.pattern;
    const c = Math.floor((x - this.ox) / this.s), r = Math.floor((y - this.oy) / this.s);
    if (c < 0 || r < 0 || c >= p.cols || r >= p.rows) return null;
    return { c, r, i: r * p.cols + c };
  }

  _down(e) {
    if (!this.pattern) return;
    this.cv.setPointerCapture(e.pointerId);
    const pt = this._pt(e);
    this.pointers.set(e.pointerId, pt);
    if (this.pointers.size === 1) {
      this.g = { start: pt, last: pt, moved: false, t: performance.now(), stroke: null };
      if (this.mode === 'malen' && pt.x > HEAD && pt.y > HEAD) {
        this.g.stroke = { snapshot: this.paint.slice(), count: 0 };
        this._paintAt(pt);
      }
    } else if (this.pointers.size === 2) {
      // Zweiter Finger: gerade begonnenen Malstrich zurücknehmen → nur zoomen/verschieben
      if (this.g && this.g.stroke) {
        if (performance.now() - this.g.t < 300 && this.g.stroke.count <= 3) this.paint = this.g.stroke.snapshot;
        else this._commitStroke();
        this.g.stroke = null;
        this.draw();
      }
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, s: this.s, ox: this.ox, oy: this.oy };
      if (this.g) this.g.moved = true;
    }
  }

  _move(e) {
    if (!this.pointers.has(e.pointerId)) return;
    const pt = this._pt(e);
    this.pointers.set(e.pointerId, pt);
    if (this.pointers.size >= 2 && this.pinch) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const P = this.pinch;
      const s = Math.max(MIN_S, Math.min(MAX_S, P.s * d / P.d));
      const gx = (P.mx - P.ox) / P.s, gy = (P.my - P.oy) / P.s;
      this.s = s; this.ox = mx - gx * s; this.oy = my - gy * s;
      this._clamp(); this.draw();
      return;
    }
    const g = this.g;
    if (!g) return;
    if (Math.hypot(pt.x - g.start.x, pt.y - g.start.y) > 8) g.moved = true;
    if (g.stroke) {
      this._paintAt(pt);
    } else if (g.moved) {
      this.ox += pt.x - g.last.x; this.oy += pt.y - g.last.y;
      this._clamp(); this.draw();
    }
    g.last = pt;
  }

  _up(e, cancelled) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    const g = this.g;
    if (this.pointers.size === 0 && g) {
      if (g.stroke) this._commitStroke();
      else if (!g.moved && !cancelled) this._tap(g.start);
      this.g = null;
    } else if (this.pointers.size === 1 && g) {
      // vom Zoomen auf einen Finger zurück: als Verschieben weitermachen, ohne Malen
      g.stroke = null; g.moved = true; g.last = [...this.pointers.values()][0];
    }
  }

  _tap(pt) {
    const p = this.pattern;
    if (pt.x < HEAD && pt.y > HEAD) {
      // Tipp auf Zeilennummer: Zeile auswählen bzw. (wenn schon ausgewählt) abhaken
      const r = Math.floor((pt.y - this.oy) / this.s);
      if (r >= 0 && r < p.rows) {
        if (r === this.selRow && this.mode === 'abmal') this.toggleRowDone(r);
        else this._selectRow(r, -1);
      }
      return;
    }
    const cell = this._cellAt(pt.x, pt.y);
    if (!cell) return;
    if (this.mode === 'abmal') this._selectRow(cell.r, cell.c);
  }

  _selectRow(r, c) {
    this.selRow = r; this.selCol = c;
    // Zeile sichtbar halten
    const y = this.oy + r * this.s;
    if (y < HEAD + 4) this.oy += HEAD + 4 - y;
    if (y + this.s > this.H - 4) this.oy -= y + this.s - this.H + 4;
    this.draw(); this._status();
    this.cb.onRowSelect && this.cb.onRowSelect(r);
  }

  _paintAt(pt) {
    const cell = this._cellAt(pt.x, pt.y);
    if (!cell) return;
    if (this.paint[cell.i] === this.color) return;
    this.paint[cell.i] = this.color;
    this.g.stroke.count++;
    this.draw();
  }

  _commitStroke() {
    const st = this.g && this.g.stroke;
    if (!st || st.count === 0) return;
    this.undo.push(st.snapshot);
    if (this.undo.length > 60) this.undo.shift();
    this._status();
    this.cb.onChange && this.cb.onChange();
  }

  _zoomAt(f, x, y) {
    const s = Math.max(MIN_S, Math.min(MAX_S, this.s * f));
    const gx = (x - this.ox) / this.s, gy = (y - this.oy) / this.s;
    this.s = s; this.ox = x - gx * s; this.oy = y - gy * s;
    this._clamp(); this.draw();
  }

  _clamp() {
    const p = this.pattern;
    this.userMoved = true;
    // Raster bleibt im Bild: großes Raster kann bis zu seinen Rändern verschoben werden,
    // kleines Raster bleibt innerhalb der Fläche.
    const gw = p.cols * this.s, gh = p.rows * this.s;
    const a = HEAD + 6, bx = this.W - gw - 6, by = this.H - gh - 6;
    this.ox = Math.min(Math.max(this.ox, Math.min(a, bx)), Math.max(a, bx));
    this.oy = Math.min(Math.max(this.oy, Math.min(a, by)), Math.max(a, by));
  }

  _rowEmpty(r) {
    const { cols, cells } = this.pattern;
    for (let c = 0; c < cols; c++) if (cells[r * cols + c] > 0) return false;
    return true;
  }

  /** Zeile als Abfolge beschreiben, z. B. "3 frei · 2× ①Rot · 4× ⑤Blau" – hilft beim Abzählen. */
  rowRuns(r) {
    const { cols, cells, legend } = this.pattern;
    const runs = [];
    let cur = cells[r * cols], n = 0;
    for (let c = 0; c <= cols; c++) {
      const v = c < cols ? cells[r * cols + c] : -1;
      if (v === cur) { n++; continue; }
      runs.push({ v: cur, n, name: cur > 0 ? legend[cur - 1].name : 'frei', hex: cur > 0 ? legend[cur - 1].hex : null });
      cur = v; n = 1;
    }
    // frei am Zeilenende muss man nicht malen
    while (runs.length && runs[runs.length - 1].v === 0) runs.pop();
    return runs;
  }

  _status() {
    if (!this.cb.onStatus || !this.pattern) return;
    if (this.mode === 'malen') {
      const pr = this.progress();
      this.cb.onStatus({ kind: 'progress', ...pr });
      return;
    }
    if (this.selRow < 0) {
      const doneCount = [...this.done].length;
      this.cb.onStatus({ kind: 'hint', doneCount, rows: this.pattern.rows });
      return;
    }
    const cellInfo = this.selCol >= 0 ? (() => {
      const v = this.pattern.cells[this.selRow * this.pattern.cols + this.selCol];
      return { col: this.selCol + 1, v, name: v > 0 ? this.pattern.legend[v - 1].name : 'frei' };
    })() : null;
    this.cb.onStatus({ kind: 'row', row: this.selRow + 1, done: this.done.has(this.selRow), runs: this.rowRuns(this.selRow), cell: cellInfo });
  }
}
