// Kedi Mantık Bulmacası (8×8) — Ana Uygulama Denetleyicisi
// - Yalnızca 8×8 tekil çözümlü (1/1) gizli kedi haritası (doğrudan ana iş parçacığında)
// - Birleşik kontrol: 1 dokunuş/tık veya sürükleme = Güvenli X, 2 dokunuş/çift tık = Gizli Kedi Aç
// - Dokununca kapanan yüzer (floating) Akıllı İpucu penceresi

import {
  CELL_EMPTY,
  CELL_MARK,
  CELL_CAT,
  CELL_AUTO_MARK,
  CELL_WRONG,
  BOARD_SIZE,
  MAX_MISTAKES,
} from './config.js';
import { generatePuzzle } from './engine/generator.js';
import { validateBoard, computeCatBlockedMask } from './engine/validator.js';
import { computeSmartHint } from './engine/hintEngine.js';
import { BoardRenderer } from './ui/renderer.js';
import { BoardInput } from './ui/input.js';

class CatLogicGame {
  constructor() {
    this.puzzle = null;
    this.board = null;
    this.validation = null;
    this.undoStack = [];
    this.moveCount = 0;
    this.mistakes = 0;
    this.activeHint = null;
    this.hoverCell = null;
    this.isSolved = false;
    this.isGameOver = false;
    this.autoMarkEnabled = true;
    this.statusFlashMsg = '';
    this.statusFlashUntil = 0;
    this.cellEffects = [];

    this.timerStartMs = 0;
    this.elapsedSeconds = 0;
    this.timerInterval = null;

    this.animRaf = null;
    this.pulseStart = performance.now();

    // DOM Referansları
    this.canvas = document.getElementById('game-canvas');
    this.stage = document.getElementById('canvas-stage');
    this.victoryBanner = document.getElementById('victory-banner');
    this.victoryText = document.getElementById('victory-text');
    this.gameoverBanner = document.getElementById('gameover-banner');
    this.gameoverText = document.getElementById('gameover-text');

    this.hudCats = document.getElementById('hud-cats');
    this.hudMistakes = document.getElementById('hud-mistakes');
    this.hudMistakesPill = document.getElementById('hud-mistakes-pill');
    this.hudTimer = document.getElementById('hud-timer');
    this.hudStatus = document.getElementById('hud-status');

    this.btnAutoX = document.getElementById('btn-auto-x');
    this.btnUndo = document.getElementById('btn-undo');
    this.btnReset = document.getElementById('btn-reset');
    this.btnHint = document.getElementById('btn-hint');
    this.btnNew = document.getElementById('btn-new');
    this.btnVictoryNext = document.getElementById('btn-victory-next');
    this.btnRetrySame = document.getElementById('btn-retry-same');
    this.btnGameoverNew = document.getElementById('btn-gameover-new');

    this.hintPopover = document.getElementById('hint-popover');
    this.hintLevelPill = document.getElementById('hint-level-pill');
    this.hintTime = document.getElementById('hint-time');
    this.hintText = document.getElementById('hint-text');
    this.btnApplyHint = document.getElementById('btn-apply-hint');
    this.btnDismissHint = document.getElementById('btn-dismiss-hint');

    // Alt Sistemler
    this.renderer = new BoardRenderer(this.canvas);
    this.input = new BoardInput(this.canvas, this.renderer, {
      isLocked: () => this.isSolved || this.isGameOver || !this.puzzle,
      getCellValue: (idx) => (this.board ? this.board[idx] : CELL_EMPTY),
      onHoverChange: (cell) => {
        this.hoverCell = cell;
        this.renderBoard();
      },
      onLiveSafeMark: (idx, nextVal) => {
        if (!this.board) return;
        this.board[idx] = nextVal;
        this.clearHint();
        this.recomputeValidation();
        this.renderBoard();
      },
      onSafeMarkBatchCommit: (changes) => {
        this.undoStack.push(changes);
        this.moveCount++;
        this.recomputeValidation();
        this.updateHud();
        this.renderBoard();
      },
      onDoubleTapProbeCat: (idx, revertLastSingleTap) => {
        this.handleDoubleTapProbeCat(idx, revertLastSingleTap);
      },
    });

    this.bindEvents();
    this.updateAutoMarkButton();
    this.startNewPuzzle();
  }

  bindEvents() {
    this.btnAutoX.addEventListener('click', () => this.toggleAutoMark());
    this.btnUndo.addEventListener('click', () => this.undo());
    this.btnReset.addEventListener('click', () => this.confirmAndReset());
    this.btnHint.addEventListener('click', () => this.requestHint());
    this.btnNew.addEventListener('click', () => this.startNewPuzzle());
    this.btnVictoryNext.addEventListener('click', () => this.startNewPuzzle());
    this.btnRetrySame.addEventListener('click', () => this.retrySamePuzzle());
    this.btnGameoverNew.addEventListener('click', () => this.startNewPuzzle());
    this.btnApplyHint.addEventListener('click', () => this.applyActiveHint());
    this.btnDismissHint.addEventListener('click', () => this.clearHint());

    // Yüzer ipucu penceresi açıkken pencere dışına (tahta dahil) herhangi bir yere dokununca kapat
    document.addEventListener('pointerdown', (e) => {
      if (!this.activeHint) return;
      const target = e.target;
      if (target && target.closest && (target.closest('#hint-popover') || target.closest('#btn-hint'))) {
        return;
      }
      this.clearHint();
    });

    window.addEventListener('resize', () => {
      if (!this.puzzle) return;
      this.renderer.resize(BOARD_SIZE, this.stage.clientWidth);
      this.renderBoard();
    });

    window.addEventListener('keydown', (e) => {
      const targetTag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(targetTag)) return;

      if (e.key === 'Escape' && this.activeHint) {
        e.preventDefault();
        this.clearHint();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.undo();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'h') {
          this.requestHint();
        } else if (k === 'n') {
          this.startNewPuzzle();
        } else if (k === 'r') {
          this.confirmAndReset();
        }
      }
    });
  }

  /**
   * Yeni tekil çözümlü 8×8 bulmaca üretir (doğrudan ana iş parçacığında).
   */
  startNewPuzzle() {
    this.puzzle = generatePuzzle(BOARD_SIZE, null);
    this.renderer.setBorderSeed(this.puzzle.seed);
    this.initBoardState();
  }

  /**
   * Tahtada ilerleme varsa onay alarak aynı 8×8 haritayı sıfırlar.
   */
  confirmAndReset() {
    if (!this.puzzle) return;
    const hasProgress =
      this.moveCount > 0 ||
      this.mistakes > 0 ||
      (this.validation && this.validation.catCount > 0);
    if (hasProgress && !window.confirm('Mevcut 8×8 tahtadaki tüm ilerleme sıfırlanacak. Devam etmek istiyor musun?')) {
      return;
    }
    this.retrySamePuzzle();
  }

  /**
   * Aynı 8×8 haritayı 0 hata ve 0 bulunan kedi ile baştan başlatır.
   */
  retrySamePuzzle() {
    if (!this.puzzle) return;
    this.initBoardState();
  }

  initBoardState() {
    this.board = new Uint8Array(BOARD_SIZE * BOARD_SIZE);
    this.undoStack = [];
    this.moveCount = 0;
    this.mistakes = 0;
    this.isSolved = false;
    this.isGameOver = false;
    this.hoverCell = null;
    this.cellEffects = [];
    this.statusFlashMsg = '';
    this.statusFlashUntil = 0;
    this.input.resetTapState();

    this.clearHint();
    this.victoryBanner.classList.add('hidden');
    this.gameoverBanner.classList.add('hidden');

    this.renderer.resize(BOARD_SIZE, this.stage.clientWidth);
    this.recomputeValidation();
    this.startTimer();
    this.updateHud();
    this.renderBoard();
  }

  /**
   * Açılan (CELL_CAT veya CELL_WRONG) bir kareye ait eski güvenli X kayıtlarını
   * undoStack'ten temizler; böylece hayalet (boşa çalışan) Geri Al adımı oluşmaz.
   */
  pruneUndoForCell(idx) {
    if (this.undoStack.length === 0) return;
    const nextStack = [];
    for (const batch of this.undoStack) {
      const filtered = batch.filter((item) => item.idx !== idx);
      if (filtered.length > 0) {
        nextStack.push(filtered);
      }
    }
    this.undoStack = nextStack;
  }

  /**
   * Çift dokunuş / çift tık geldiğinde ilk dokunuşun koyduğu geçici X işaretini ve
   * hamle kaydını geri alıp ilgili karede gizli kedi yoklaması yapar.
   */
  handleDoubleTapProbeCat(idx, revertLastSingleTap) {
    if (!this.puzzle || !this.board || this.isSolved || this.isGameOver) return;

    if (revertLastSingleTap && this.undoStack.length > 0) {
      const lastBatch = this.undoStack[this.undoStack.length - 1];
      if (lastBatch.length === 1 && lastBatch[0].idx === idx) {
        this.undoStack.pop();
        this.moveCount = Math.max(0, this.moveCount - 1);
        this.board[idx] = CELL_EMPTY;
        this.recomputeValidation();
      }
    }

    this.probeCatAt(idx);
  }

  /**
   * Gizli kedi kontrolü: Çift dokunuş yapılan karede gerçekten gizli kedi var mı kontrol eder.
   */
  probeCatAt(idx) {
    if (!this.puzzle || !this.board || this.isSolved || this.isGameOver) return;
    if (this.board[idx] === CELL_CAT || this.board[idx] === CELL_WRONG) return;

    // Açık bir kediyle çakışan karelerde (Otomatik X açık ya da kapalı olsun) ceza yazmadan uyar
    if (this.board[idx] === CELL_AUTO_MARK || (this.validation && this.validation.blockedByCat[idx])) {
      this.statusFlashMsg = 'Bu kare açık bir kedi tarafından bloke ediliyor!';
      this.statusFlashUntil = performance.now() + 2200;
      this.updateHud();
      this.ensureAnimLoop();
      this.renderBoard();
      return;
    }

    if (this.board[idx] !== CELL_EMPTY) return;

    const r = (idx / BOARD_SIZE) | 0;
    const c = idx - r * BOARD_SIZE;
    const hasHiddenCat = this.puzzle.solution[r] === c;

    this.clearHint();
    this.moveCount++;

    if (hasHiddenCat) {
      this.board[idx] = CELL_CAT;
      this.pruneUndoForCell(idx);
      this.pushCellEffect(idx, 'found', 460);
      this.statusFlashMsg = `Harika! (${r + 1},${c + 1}) karesindeki gizli kediyi buldun.`;
      this.statusFlashUntil = performance.now() + 1800;
      this.syncAutoMarks();
      this.recomputeValidation();
    } else {
      // Kedi yok: kırmızı X işaretle, hata sayacını 1 artır
      this.board[idx] = CELL_WRONG;
      this.pruneUndoForCell(idx);
      this.mistakes++;
      this.pushCellEffect(idx, 'wrong', 420);
      this.statusFlashMsg = `Bu karede kedi yok! (Hata: ${this.mistakes} / ${MAX_MISTAKES})`;
      this.statusFlashUntil = performance.now() + 2400;
      this.recomputeValidation();

      if (this.mistakes >= MAX_MISTAKES) {
        this.isGameOver = true;
        this.stopTimer();
        this.gameoverText.innerHTML = `<strong>Tur Kaybedildi!</strong> ${MAX_MISTAKES} hata hakkın doldu (${this.validation.catCount} / ${BOARD_SIZE} kedi bulundu).`;
        this.gameoverBanner.classList.remove('hidden');
      }
    }

    this.updateHud();
    this.ensureAnimLoop();
    this.renderBoard();
  }

  pushCellEffect(idx, type, durationMs) {
    this.cellEffects.push({
      idx,
      type,
      startMs: performance.now(),
      durationMs,
    });
  }

  toggleAutoMark() {
    this.autoMarkEnabled = !this.autoMarkEnabled;
    this.updateAutoMarkButton();
    this.syncAutoMarks();
    this.recomputeValidation();
    this.updateHud();
    this.renderBoard();
  }

  updateAutoMarkButton() {
    if (!this.btnAutoX) return;
    this.btnAutoX.classList.toggle('active', this.autoMarkEnabled);
    this.btnAutoX.setAttribute('aria-pressed', String(this.autoMarkEnabled));
    this.btnAutoX.textContent = this.autoMarkEnabled ? 'Otomatik X: Açık' : 'Otomatik X: Kapalı';
  }

  /**
   * Otomatik X açıksa bulunan kedilerin bloke ettiği boş kareleri ince X ile işaretler,
   * manuel X'lere ve kırmızı hatalı X'lere dokunmaz.
   */
  syncAutoMarks() {
    if (!this.board || !this.puzzle) return;
    if (!this.autoMarkEnabled) {
      for (let i = 0; i < this.board.length; i++) {
        if (this.board[i] === CELL_AUTO_MARK) {
          this.board[i] = CELL_EMPTY;
        }
      }
      return;
    }

    const blocked = computeCatBlockedMask(BOARD_SIZE, this.puzzle.regions, this.board);
    for (let i = 0; i < this.board.length; i++) {
      if (this.board[i] === CELL_EMPTY && blocked[i]) {
        this.board[i] = CELL_AUTO_MARK;
      } else if (this.board[i] === CELL_AUTO_MARK && !blocked[i]) {
        this.board[i] = CELL_EMPTY;
      }
    }
  }

  recomputeValidation() {
    if (!this.puzzle || !this.board) return;
    this.validation = validateBoard(BOARD_SIZE, this.puzzle.regions, this.board);
    if (this.validation.isSolved && !this.isSolved) {
      this.isSolved = true;
      this.stopTimer();
      this.clearHint();
      this.victoryText.innerHTML = `<strong>Tebrikler!</strong> 8 gizli kediyi <strong>${this.formatTime(this.elapsedSeconds)}</strong> sürede, <strong>${this.mistakes}</strong> hata ile buldun.`;
      this.victoryBanner.classList.remove('hidden');
    }
  }

  /**
   * Güvenli X işaretlemelerini geri alır (bulunan kediler ve kırmızı hatalar sabit kalır).
   */
  undo() {
    if (this.isSolved || this.isGameOver || this.undoStack.length === 0 || !this.board) return;
    this.input.resetTapState();
    const batch = this.undoStack.pop();
    let changed = false;
    for (let i = batch.length - 1; i >= 0; i--) {
      const idx = batch[i].idx;
      if (this.board[idx] === CELL_CAT || this.board[idx] === CELL_WRONG) continue;
      if (this.board[idx] !== batch[i].prev) {
        this.board[idx] = batch[i].prev;
        changed = true;
      }
    }
    if (changed) {
      this.moveCount = Math.max(0, this.moveCount - 1);
    }
    this.clearHint();
    this.syncAutoMarks();
    this.recomputeValidation();
    this.updateHud();
    this.renderBoard();
  }

  requestHint() {
    if (!this.puzzle || !this.board || this.isSolved || this.isGameOver) return;
    const hint = computeSmartHint(
      BOARD_SIZE,
      this.puzzle.regions,
      this.board,
      this.puzzle.solution
    );
    this.activeHint = hint;

    const levelPrefix = hint.level === 0 ? 'Kontrol' : `Seviye ${hint.level}`;
    this.hintLevelPill.textContent = `${levelPrefix} • ${hint.ruleName}`;
    this.hintLevelPill.classList.toggle(
      'is-fix',
      hint.action === 'fix' || hint.action === 'clear-mark'
    );

    const msStr = hint.computeMs < 1 ? `${hint.computeMs.toFixed(2)} ms` : `${hint.computeMs.toFixed(1)} ms`;
    this.hintTime.textContent = msStr;
    this.hintText.textContent = hint.explanation;

    const canApply =
      (hint.action === 'cat' || hint.action === 'mark' || hint.action === 'clear-mark') &&
      hint.targets.length > 0;
    this.btnApplyHint.classList.toggle('hidden', !canApply);
    if (canApply) {
      if (hint.action === 'cat') {
        this.btnApplyHint.textContent = 'Gizli Kediyi Aç';
      } else if (hint.action === 'clear-mark') {
        this.btnApplyHint.textContent = 'Hatalı X İşaretini Kaldır';
      } else {
        this.btnApplyHint.textContent = `İşaretli ${hint.targets.length} Kareyi X Yap`;
      }
    }

    this.hintPopover.classList.remove('hidden');
    this.pulseStart = performance.now();
    this.ensureAnimLoop();
    this.renderBoard();
  }

  applyActiveHint() {
    if (!this.activeHint || !this.board || this.isSolved || this.isGameOver) return;
    const { action, targets } = this.activeHint;
    if (targets.length === 0) return;

    this.input.resetTapState();

    if (action === 'cat') {
      const idx = targets[0];
      if (this.board[idx] === CELL_MARK) {
        this.board[idx] = CELL_EMPTY;
      }
      this.probeCatAt(idx);
      return;
    }

    if (action === 'clear-mark') {
      const changes = [];
      for (const idx of targets) {
        if (this.board[idx] === CELL_MARK) {
          this.board[idx] = CELL_EMPTY;
          changes.push({ idx, prev: CELL_MARK, next: CELL_EMPTY });
        }
      }
      this.clearHint();
      if (changes.length > 0) {
        this.undoStack.push(changes);
        this.moveCount++;
        this.syncAutoMarks();
        this.recomputeValidation();
        this.updateHud();
        this.renderBoard();
      }
      return;
    }

    if (action === 'mark') {
      const changes = [];
      for (const idx of targets) {
        if (this.board[idx] === CELL_EMPTY) {
          this.board[idx] = CELL_MARK;
          changes.push({ idx, prev: CELL_EMPTY, next: CELL_MARK });
        }
      }
      this.clearHint();
      if (changes.length > 0) {
        this.undoStack.push(changes);
        this.moveCount++;
        this.recomputeValidation();
        this.updateHud();
        this.renderBoard();
      }
    }
  }

  clearHint() {
    this.activeHint = null;
    if (this.hintPopover) {
      this.hintPopover.classList.add('hidden');
    }
    if (this.puzzle && this.board) {
      this.renderBoard();
    }
  }

  ensureAnimLoop() {
    if (this.animRaf !== null) return;
    const tick = (now) => {
      this.cellEffects = this.cellEffects.filter((ef) => now - ef.startMs < ef.durationMs);
      const hasFlashActive = this.statusFlashMsg && now < this.statusFlashUntil;
      if (this.statusFlashMsg && !hasFlashActive) {
        this.statusFlashMsg = '';
        this.updateHud();
      }

      const needsLoop = this.activeHint !== null || this.cellEffects.length > 0 || hasFlashActive;
      const phase = (now - this.pulseStart) / 1000;
      this.renderBoard(phase, now);

      if (needsLoop) {
        this.animRaf = requestAnimationFrame(tick);
      } else {
        this.animRaf = null;
      }
    };
    this.animRaf = requestAnimationFrame(tick);
  }

  startTimer() {
    this.stopTimer();
    this.elapsedSeconds = 0;
    this.timerStartMs = Date.now();
    this.hudTimer.textContent = '00:00';
    this.timerInterval = setInterval(() => {
      this.elapsedSeconds = Math.floor((Date.now() - this.timerStartMs) / 1000);
      this.hudTimer.textContent = this.formatTime(this.elapsedSeconds);
    }, 500);
  }

  stopTimer() {
    if (this.timerInterval !== null) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  formatTime(totalSec) {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  updateHud() {
    if (!this.puzzle || !this.validation) return;

    this.hudCats.textContent = `${this.validation.catCount} / ${BOARD_SIZE}`;
    this.hudMistakes.textContent = `${this.mistakes} / ${MAX_MISTAKES}`;
    this.hudMistakesPill.classList.toggle('mistakes-warn', this.mistakes === 1 || this.mistakes === 2);
    this.hudMistakesPill.classList.toggle('mistakes-danger', this.mistakes >= MAX_MISTAKES);

    this.btnUndo.disabled = this.isSolved || this.isGameOver || this.undoStack.length === 0;
    this.btnHint.disabled = this.isSolved || this.isGameOver;

    this.hudStatus.classList.remove('has-conflict', 'has-deadlock', 'is-solved');

    if (this.isSolved) {
      this.hudStatus.textContent = 'Tüm Kediler Bulundu!';
      this.hudStatus.classList.add('is-solved');
    } else if (this.isGameOver) {
      this.hudStatus.textContent = 'Tur Kaybedildi (3/3 Hata)';
      this.hudStatus.classList.add('has-conflict');
    } else if (this.statusFlashMsg && performance.now() < this.statusFlashUntil) {
      this.hudStatus.textContent = this.statusFlashMsg;
      if (this.statusFlashMsg.includes('kedi yok')) {
        this.hudStatus.classList.add('has-conflict');
      } else if (this.statusFlashMsg.includes('bloke ediliyor')) {
        this.hudStatus.classList.add('has-deadlock');
      }
    } else if (this.validation.hasDeadlock) {
      const locked = this.validation.deadlockUnits[0];
      this.hudStatus.textContent = `Çıkmaz: ${locked.label} için kedi yeri kalmadı`;
      this.hudStatus.classList.add('has-deadlock');
    } else {
      const rem = BOARD_SIZE - this.validation.catCount;
      this.hudStatus.textContent = `${rem} gizli kedi kaldı`;
    }
  }

  renderBoard(pulsePhase = 0, nowMs = performance.now()) {
    if (!this.puzzle || !this.board) return;
    this.renderer.render({
      n: BOARD_SIZE,
      regions: this.puzzle.regions,
      board: this.board,
      validation: this.validation,
      hint: this.activeHint,
      hoverCell: this.hoverCell,
      pulsePhase,
      cellEffects: this.cellEffects,
      nowMs,
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new CatLogicGame();
});
