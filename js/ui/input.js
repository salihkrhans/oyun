// Birleşik Tek Dokunuş (X) & Çift Dokunuş (Gizli Kedi) Etkileşim Yöneticisi
// - 1 Dokunuş / Tek Tık: Boş <-> Güvenli X (hata saymaz)
// - 2 Dokunuş / Çift Tık (~320 ms içinde aynı kare): Geçici X geri alınıp gizli kedi yoklaması yapılır
// - Sağ Tık: Güvenli X aç/kapat (hata saymaz)
// - Basılı Tutup Sürükleme: Hata yemeden seri şekilde güvenli X çizer veya siler (tek Batch Undo)

import { CELL_EMPTY, CELL_MARK, CELL_CAT, CELL_AUTO_MARK, CELL_WRONG } from '../config.js';

const DOUBLE_TAP_MS = 350;
const TOUCH_DRAG_MIN_PX = 10;
const TOUCH_TAP_TOLERANCE_PX = 12;

export class BoardInput {
  constructor(canvas, renderer, callbacks) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.cb = callbacks;

    this.activePointerId = null;
    this.activePointerType = 'mouse';
    this.activeButton = 0;
    this.startCell = null;
    this.startX = 0;
    this.startY = 0;
    this.startValue = CELL_EMPTY;
    this.isDragging = false;
    this.dragTargetVal = CELL_MARK;
    this.dragChanges = new Map();
    this.lastHoverIdx = -1;

    // Çift dokunuş / çift tıklama takibi (350 ms penceresi)
    this.lastTap = null; // { idx, time, didSingleTapToggle }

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

  resetTapState() {
    this.lastTap = null;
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
    this.activePointerType = event.pointerType || 'mouse';
    this.activeButton = event.button;
    this.startCell = cell;
    this.startX = event.clientX;
    this.startY = event.clientY;
    this.startValue = this.cb.getCellValue(cell.idx);
    this.isDragging = false;
    this.dragTargetVal = this.startValue === CELL_MARK ? CELL_EMPTY : CELL_MARK;
    this.dragChanges.clear();

    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      // Sentetik event'ler için sessizce geç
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

    // Farklı kareye geçildiğinde (dokunmatikte ufak parmak kaymasını tolere ederek) seri X çizme/silme moduna gir
    if (!this.isDragging && cell.idx !== this.startCell.idx) {
      const moved = Math.hypot(event.clientX - this.startX, event.clientY - this.startY);
      const minMove = this.activePointerType === 'touch' ? TOUCH_DRAG_MIN_PX : 4;
      if (moved >= minMove) {
        this.isDragging = true;
        this.lastTap = null;
        this.applyDragSafeMark(this.startCell.idx);
      }
    }

    if (this.isDragging) {
      this.applyDragSafeMark(cell.idx);
    }
  }

  applyDragSafeMark(idx) {
    if (this.dragChanges.has(idx)) return;
    const current = this.cb.getCellValue(idx);
    // Bulunan kedi, otomatik X veya kırmızı hatalı X karelerine sürükleme dokunmaz
    if (current === CELL_CAT || current === CELL_AUTO_MARK || current === CELL_WRONG) return;

    if (this.dragTargetVal === CELL_MARK && current === CELL_EMPTY) {
      this.dragChanges.set(idx, { prev: CELL_EMPTY, next: CELL_MARK });
      this.cb.onLiveSafeMark(idx, CELL_MARK);
    } else if (this.dragTargetVal === CELL_EMPTY && current === CELL_MARK) {
      this.dragChanges.set(idx, { prev: CELL_MARK, next: CELL_EMPTY });
      this.cb.onLiveSafeMark(idx, CELL_EMPTY);
    }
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
      this.lastTap = null;
      if (changes.length > 0) {
        this.cb.onSafeMarkBatchCommit(changes);
      }
      return;
    }

    // Fare tahta dışına çekilip bırakıldıysa iptal et; dokunmatikte ufak parmak kaymasını tolere et
    const releaseCell = this.getCellFromEvent(event);
    const drift = Math.hypot(event.clientX - this.startX, event.clientY - this.startY);
    const sameCell = releaseCell && releaseCell.idx === startCell.idx;
    const withinTouchTolerance =
      this.activePointerType === 'touch' && releaseCell !== null && drift <= TOUCH_TAP_TOLERANCE_PX;

    if (!sameCell && !withinTouchTolerance) {
      this.lastTap = null;
      return;
    }

    const idx = startCell.idx;
    const current = this.cb.getCellValue(idx);

    // Zaten açılmış kedi veya kırmızı hatalı X kareleri sabittir
    if (current === CELL_CAT || current === CELL_WRONG) {
      this.lastTap = null;
      return;
    }

    // Sağ tık: her zaman yalnızca güvenli X aç/kapat (çift tık tetiklemez)
    if (button === 2) {
      this.lastTap = null;
      if (current === CELL_AUTO_MARK) return;
      const next = current === CELL_MARK ? CELL_EMPTY : CELL_MARK;
      this.cb.onLiveSafeMark(idx, next);
      this.cb.onSafeMarkBatchCommit([{ idx, prev: current, next }]);
      return;
    }

    // Sol tık / Dokunuş: 320 ms içinde aynı kareye 2. dokunuş mu kontrol et
    const now = performance.now();
    const isDoubleTap =
      this.lastTap !== null &&
      this.lastTap.idx === idx &&
      now - this.lastTap.time <= DOUBLE_TAP_MS;

    if (isDoubleTap) {
      const revertLastTap = this.lastTap.didSingleTapToggle;
      this.lastTap = null;
      this.cb.onDoubleTapProbeCat(idx, revertLastTap);
      return;
    }

    // Otomatik bloke edilmiş kareye tek tıkta değişiklik yapma ama çift tık uyarısı için kaydet
    if (current === CELL_AUTO_MARK) {
      this.lastTap = { idx, time: now, didSingleTapToggle: false };
      return;
    }

    // 1. Dokunuş / Tek Tık: Anında güvenli X aç/kapat (hata saymaz)
    const next = current === CELL_EMPTY ? CELL_MARK : CELL_EMPTY;
    this.lastTap = { idx, time: now, didSingleTapToggle: true };
    this.cb.onLiveSafeMark(idx, next);
    this.cb.onSafeMarkBatchCommit([{ idx, prev: current, next }]);
  }

  handlePointerLeave() {
    if (this.lastHoverIdx !== -1) {
      this.lastHoverIdx = -1;
      this.cb.onHoverChange(null);
    }
  }
}
