// Fare ve dokunmatik etkileşim yöneticisi
// - Tek tık: Boş -> X -> Kedi -> Boş
// - Basılı tutup sürükleme: Boş karelere seri şekilde X çizme (tek Batch Undo hamlesi)

import { CELL_EMPTY, CELL_MARK, CELL_CAT } from '../config.js';

export class BoardInput {
  constructor(canvas, renderer, callbacks) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.cb = callbacks;

    this.activePointerId = null;
    this.activeButton = 0;
    this.startCell = null;
    this.startValue = CELL_EMPTY;
    this.isDragging = false;
    this.dragChanges = new Map();
    this.lastHoverIdx = -1;

    this.handlePointerDown = this.handlePointerDown.bind(this);
    this.handlePointerMove = this.handlePointerMove.bind(this);
    this.handlePointerUp = this.handlePointerUp.bind(this);
    this.handlePointerLeave = this.handlePointerLeave.bind(this);
    this.handleContextMenu = (e) => e.preventDefault();

    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('pointercancel', this.handlePointerUp);
    canvas.addEventListener('pointerleave', this.handlePointerLeave);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
  }

  getCellFromEvent(event) {
    const rect = this.canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    return this.renderer.hitTest(x, y);
  }

  handlePointerDown(event) {
    if (this.cb.isLocked()) return;
    if (event.button !== 0 && event.button !== 2) return;

    const cell = this.getCellFromEvent(event);
    if (!cell) return;

    event.preventDefault();
    this.activePointerId = event.pointerId;
    this.activeButton = event.button;
    this.startCell = cell;
    this.startValue = this.cb.getCellValue(cell.idx);
    this.isDragging = false;
    this.dragChanges.clear();

    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      // Bazı tarayıcılarda sentetik event'ler için sessizce geç
    }
  }

  handlePointerMove(event) {
    const cell = this.getCellFromEvent(event);
    const hoverIdx = cell ? cell.idx : -1;
    if (hoverIdx !== this.lastHoverIdx) {
      this.lastHoverIdx = hoverIdx;
      this.cb.onHoverChange(cell);
    }

    if (this.activePointerId !== event.pointerId || !this.startCell) return;
    if (this.cb.isLocked() || !cell) return;

    // Farklı bir hücreye geçildiyse sürükleyerek seri X çizme moduna gir
    if (!this.isDragging && cell.idx !== this.startCell.idx) {
      this.isDragging = true;
      if (this.startValue === CELL_EMPTY) {
        this.applyDragMark(this.startCell.idx);
      }
    }

    if (this.isDragging) {
      this.applyDragMark(cell.idx);
    }
  }

  applyDragMark(idx) {
    if (this.dragChanges.has(idx)) return;
    const current = this.cb.getCellValue(idx);
    if (current !== CELL_EMPTY) return;

    this.dragChanges.set(idx, { prev: CELL_EMPTY, next: CELL_MARK });
    this.cb.onLiveCellChange(idx, CELL_MARK);
  }

  handlePointerUp(event) {
    if (this.activePointerId !== event.pointerId) return;

    const startCell = this.startCell;
    const isDragging = this.isDragging;
    const button = this.activeButton;
    const changes = Array.from(this.dragChanges.entries()).map(([idx, pair]) => ({
      idx,
      prev: pair.prev,
      next: pair.next,
    }));

    this.activePointerId = null;
    this.startCell = null;
    this.isDragging = false;
    this.dragChanges.clear();

    try {
      if (this.canvas.hasPointerCapture(event.pointerId)) {
        this.canvas.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Yoksay
    }

    if (!startCell || this.cb.isLocked()) return;

    if (isDragging) {
      if (changes.length > 0) {
        this.cb.onBatchCommit(changes);
      }
      return;
    }

    // Tek tıklama döngüsü: Boş -> X -> Kedi -> Boş (sağ tık: hızlı X aç/kapat)
    const prev = this.cb.getCellValue(startCell.idx);
    let next;
    if (button === 2) {
      next = prev === CELL_MARK ? CELL_EMPTY : CELL_MARK;
    } else {
      next = prev === CELL_EMPTY ? CELL_MARK : prev === CELL_MARK ? CELL_CAT : CELL_EMPTY;
    }
    this.cb.onLiveCellChange(startCell.idx, next);
    this.cb.onBatchCommit([{ idx: startCell.idx, prev, next }]);
  }

  handlePointerLeave() {
    if (this.lastHoverIdx !== -1) {
      this.lastHoverIdx = -1;
      this.cb.onHoverChange(null);
    }
  }
}
