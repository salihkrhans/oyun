// Kedi Mantık Bulmacası — Ana Uygulama Denetleyicisi
// Web Worker destekli bulmaca üretimi (hata durumunda ana iş parçacığı fallback),
// durum yönetimi, geri alma (batch undo), süre/hamle sayacı ve akıllı ipucu entegrasyonu.

import {
  CELL_EMPTY,
  CELL_MARK,
  CELL_CAT,
  DIFFICULTIES,
  DEFAULT_DIFFICULTY,
} from './config.js';
import { generatePuzzle } from './engine/generator.js';
import { validateBoard } from './engine/validator.js';
import { computeSmartHint } from './engine/hintEngine.js';
import { BoardRenderer } from './ui/renderer.js';
import { BoardInput } from './ui/input.js';
import { TelemetryPanel } from './ui/telemetry.js';

class CatLogicGame {
  constructor() {
    this.difficultyKey = DEFAULT_DIFFICULTY;
    this.puzzle = null;
    this.board = null;
    this.validation = null;
    this.undoStack = [];
    this.moveCount = 0;
    this.activeHint = null;
    this.hoverCell = null;
    this.isGenerating = false;
    this.isSolved = false;

    this.timerStartMs = 0;
    this.elapsedSeconds = 0;
    this.timerInterval = null;

    this.requestSeq = 0;
    this.worker = null;
    this.workerAvailable = false;
    this.pendingWorkerReject = null;

    this.pulseRaf = null;
    this.pulseStart = performance.now();

    // DOM Referansları
    this.canvas = document.getElementById('game-canvas');
    this.stage = document.getElementById('canvas-stage');
    this.loadingOverlay = document.getElementById('loading-overlay');
    this.loadingText = document.getElementById('loading-text');
    this.victoryBanner = document.getElementById('victory-banner');
    this.victoryText = document.getElementById('victory-text');

    this.hudCats = document.getElementById('hud-cats');
    this.hudMoves = document.getElementById('hud-moves');
    this.hudTimer = document.getElementById('hud-timer');
    this.hudStatus = document.getElementById('hud-status');

    this.btnUndo = document.getElementById('btn-undo');
    this.btnReset = document.getElementById('btn-reset');
    this.btnHint = document.getElementById('btn-hint');
    this.btnNew = document.getElementById('btn-new');
    this.btnVictoryNext = document.getElementById('btn-victory-next');

    this.hintEmpty = document.getElementById('hint-empty');
    this.hintContent = document.getElementById('hint-content');
    this.hintLevelPill = document.getElementById('hint-level-pill');
    this.hintTime = document.getElementById('hint-time');
    this.hintText = document.getElementById('hint-text');
    this.btnApplyHint = document.getElementById('btn-apply-hint');
    this.btnDismissHint = document.getElementById('btn-dismiss-hint');

    this.diffButtons = Array.from(document.querySelectorAll('#difficulty-bar .diff-btn'));

    // Alt Sistemler
    this.renderer = new BoardRenderer(this.canvas);
    this.telemetry = new TelemetryPanel();
    this.input = new BoardInput(this.canvas, this.renderer, {
      isLocked: () => this.isGenerating || this.isSolved || !this.puzzle,
      getCellValue: (idx) => (this.board ? this.board[idx] : CELL_EMPTY),
      onHoverChange: (cell) => {
        this.hoverCell = cell;
        this.renderBoard();
      },
      onLiveCellChange: (idx, nextVal) => {
        if (!this.board) return;
        this.board[idx] = nextVal;
        this.clearHint();
        this.recomputeValidation();
        this.renderBoard();
      },
      onBatchCommit: (changes) => {
        this.undoStack.push(changes);
        this.moveCount++;
        this.recomputeValidation();
        this.updateHud();
        this.renderBoard();
      },
    });

    this.initWorker();
    this.bindEvents();
    this.startNewPuzzle(this.difficultyKey);
  }

  initWorker() {
    if (typeof Worker === 'undefined') {
      this.workerAvailable = false;
      return;
    }
    try {
      this.worker = new Worker(new URL('./engine/puzzleWorker.js', import.meta.url), {
        type: 'module',
      });
      this.worker.onerror = () => {
        // Worker yüklenemezse veya hata verirse sessizce ana iş parçacığına düş
        this.workerAvailable = false;
        if (this.pendingWorkerReject) {
          const reject = this.pendingWorkerReject;
          this.pendingWorkerReject = null;
          reject(new Error('Worker fallback'));
        }
      };
      this.workerAvailable = true;
    } catch {
      this.workerAvailable = false;
      this.worker = null;
    }
  }

  bindEvents() {
    for (const btn of this.diffButtons) {
      btn.addEventListener('click', () => {
        const key = btn.dataset.difficulty;
        if (!key || !DIFFICULTIES[key]) return;
        this.setActiveDifficultyButton(key);
        this.startNewPuzzle(key);
      });
    }

    this.btnUndo.addEventListener('click', () => this.undo());
    this.btnReset.addEventListener('click', () => this.resetBoard());
    this.btnHint.addEventListener('click', () => this.requestHint());
    this.btnNew.addEventListener('click', () => this.startNewPuzzle(this.difficultyKey));
    this.btnVictoryNext.addEventListener('click', () => this.startNewPuzzle(this.difficultyKey));
    this.btnApplyHint.addEventListener('click', () => this.applyActiveHint());
    this.btnDismissHint.addEventListener('click', () => this.clearHint());

    window.addEventListener('resize', () => {
      if (!this.puzzle) return;
      this.renderer.resize(this.puzzle.size, this.stage.clientWidth);
      this.renderBoard();
    });

    window.addEventListener('keydown', (e) => {
      if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.undo();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'h') this.requestHint();
        else if (k === 'n') this.startNewPuzzle(this.difficultyKey);
        else if (k === 'r') this.resetBoard();
      }
    });
  }

  setActiveDifficultyButton(key) {
    this.difficultyKey = key;
    for (const btn of this.diffButtons) {
      btn.classList.toggle('active', btn.dataset.difficulty === key);
    }
  }

  /**
   * Worker üzerinden bulmaca üretmeyi dener; başarısız olursa ana iş parçacığına (fallback) düşer.
   */
  async generatePuzzleAsync(size) {
    const requestId = ++this.requestSeq;

    if (this.workerAvailable && this.worker) {
      try {
        const puzzle = await new Promise((resolve, reject) => {
          this.pendingWorkerReject = reject;
          const onMessage = (event) => {
            const data = event.data;
            if (!data || data.requestId !== requestId) return;
            this.worker.removeEventListener('message', onMessage);
            this.pendingWorkerReject = null;
            if (data.ok) {
              resolve({
                size: data.puzzle.size,
                seed: data.puzzle.seed,
                regions: new Uint8Array(data.puzzle.regions),
                solution: new Int8Array(data.puzzle.solution),
                telemetry: data.puzzle.telemetry,
              });
            } else {
              reject(new Error(data.error || 'Worker üretim hatası'));
            }
          };
          this.worker.addEventListener('message', onMessage);
          this.worker.postMessage({ requestId, size, seed: null });
        });
        return { requestId, puzzle, runtime: 'Web Worker' };
      } catch {
        // Ana iş parçacığına güvenli düşüş (fallback)
        this.workerAvailable = false;
      }
    }

    // Bir kare nefes al ki yükleme katmanı boyanabilsin
    await new Promise((r) => setTimeout(r, 16));
    const puzzle = generatePuzzle(size, null);
    return { requestId, puzzle, runtime: 'Ana İş Parçacığı' };
  }

  async startNewPuzzle(diffKey) {
    const diffConfig = DIFFICULTIES[diffKey] || DIFFICULTIES[DEFAULT_DIFFICULTY];
    this.difficultyKey = diffConfig.id;
    this.isGenerating = true;
    this.isSolved = false;
    this.clearHint();
    this.stopTimer();

    this.victoryBanner.classList.add('hidden');
    this.loadingText.textContent = `${diffConfig.badge} (${diffConfig.label}) benzersiz harita üretiliyor...`;
    this.loadingOverlay.classList.remove('hidden');
    this.telemetry.setLoading(diffConfig);
    this.setControlsDisabled(true);

    try {
      const { requestId, puzzle, runtime } = await this.generatePuzzleAsync(diffConfig.size);
      // Daha yeni bir istek geldiyse eski sonucu yoksay
      if (requestId !== this.requestSeq) return;

      this.puzzle = puzzle;
      this.board = new Uint8Array(puzzle.size * puzzle.size);
      this.undoStack = [];
      this.moveCount = 0;
      this.isSolved = false;
      this.hoverCell = null;

      this.renderer.setBorderSeed(puzzle.seed);
      this.renderer.resize(puzzle.size, this.stage.clientWidth);
      this.recomputeValidation();
      this.telemetry.update(diffConfig, puzzle, runtime);
      this.startTimer();
      this.updateHud();
      this.renderBoard();
    } catch (err) {
      this.loadingText.textContent = `Üretim hatası: ${err.message}`;
      return;
    } finally {
      this.isGenerating = false;
      this.loadingOverlay.classList.add('hidden');
      this.setControlsDisabled(false);
      this.updateHud();
    }
  }

  setControlsDisabled(disabled) {
    this.btnReset.disabled = disabled;
    this.btnHint.disabled = disabled;
    this.btnNew.disabled = disabled;
    this.btnUndo.disabled = disabled || this.undoStack.length === 0;
  }

  recomputeValidation() {
    if (!this.puzzle || !this.board) return;
    this.validation = validateBoard(this.puzzle.size, this.puzzle.regions, this.board);
    if (this.validation.isSolved && !this.isSolved) {
      this.isSolved = true;
      this.stopTimer();
      this.clearHint();
      this.victoryText.innerHTML = `<strong>Tebrikler!</strong> ${this.puzzle.size}×${this.puzzle.size} bulmacayı <strong>${this.formatTime(this.elapsedSeconds)}</strong> sürede ve <strong>${this.moveCount}</strong> hamlede çözdün.`;
      this.victoryBanner.classList.remove('hidden');
    }
  }

  undo() {
    if (this.isGenerating || this.undoStack.length === 0 || !this.board) return;
    const batch = this.undoStack.pop();
    for (let i = batch.length - 1; i >= 0; i--) {
      this.board[batch[i].idx] = batch[i].prev;
    }
    this.isSolved = false;
    this.victoryBanner.classList.add('hidden');
    this.clearHint();
    this.recomputeValidation();
    this.updateHud();
    this.renderBoard();
  }

  resetBoard() {
    if (this.isGenerating || !this.board || !this.puzzle) return;
    const changes = [];
    for (let i = 0; i < this.board.length; i++) {
      if (this.board[i] !== CELL_EMPTY) {
        changes.push({ idx: i, prev: this.board[i], next: CELL_EMPTY });
        this.board[i] = CELL_EMPTY;
      }
    }
    if (changes.length === 0) return;

    this.undoStack.push(changes);
    this.moveCount++;
    this.isSolved = false;
    this.victoryBanner.classList.add('hidden');
    this.clearHint();
    this.recomputeValidation();
    this.updateHud();
    this.renderBoard();
  }

  requestHint() {
    if (this.isGenerating || !this.puzzle || !this.board) return;
    const hint = computeSmartHint(this.puzzle.size, this.puzzle.regions, this.board);
    this.activeHint = hint;

    this.hintEmpty.classList.add('hidden');
    this.hintContent.classList.remove('hidden');

    const levelPrefix = hint.level === 0 ? 'Kontrol' : `Seviye ${hint.level}`;
    this.hintLevelPill.textContent = `${levelPrefix} • ${hint.ruleName}`;
    this.hintLevelPill.classList.toggle('is-fix', hint.action === 'fix');

    const msStr = hint.computeMs < 1 ? `${hint.computeMs.toFixed(2)} ms` : `${hint.computeMs.toFixed(1)} ms`;
    this.hintTime.textContent = msStr;
    this.hintText.textContent = hint.explanation;

    const canApply = (hint.action === 'cat' || hint.action === 'mark') && hint.targets.length > 0;
    this.btnApplyHint.classList.toggle('hidden', !canApply);
    if (canApply) {
      this.btnApplyHint.textContent =
        hint.action === 'cat' ? 'Kediyi Yerleştir' : `İşaretli ${hint.targets.length} Kareyi X Yap`;
    }

    this.startHintPulse();
    this.renderBoard();
  }

  applyActiveHint() {
    if (!this.activeHint || !this.board || this.isSolved) return;
    const { action, targets } = this.activeHint;
    if ((action !== 'cat' && action !== 'mark') || targets.length === 0) return;

    const targetVal = action === 'cat' ? CELL_CAT : CELL_MARK;
    const changes = [];
    for (const idx of targets) {
      const prev = this.board[idx];
      if (prev !== targetVal) {
        this.board[idx] = targetVal;
        changes.push({ idx, prev, next: targetVal });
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

  clearHint() {
    this.activeHint = null;
    this.stopHintPulse();
    this.hintContent.classList.add('hidden');
    this.hintEmpty.classList.remove('hidden');
  }

  startHintPulse() {
    this.stopHintPulse();
    this.pulseStart = performance.now();
    const tick = (now) => {
      if (!this.activeHint) return;
      const phase = (now - this.pulseStart) / 1000;
      this.renderBoard(phase);
      this.pulseRaf = requestAnimationFrame(tick);
    };
    this.pulseRaf = requestAnimationFrame(tick);
  }

  stopHintPulse() {
    if (this.pulseRaf !== null) {
      cancelAnimationFrame(this.pulseRaf);
      this.pulseRaf = null;
    }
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
    this.hudCats.textContent = `${this.validation.catCount} / ${this.puzzle.size}`;
    this.hudMoves.textContent = String(this.moveCount);
    this.btnUndo.disabled = this.isGenerating || this.undoStack.length === 0;

    this.hudStatus.classList.remove('has-conflict', 'is-solved');
    if (this.validation.isSolved) {
      this.hudStatus.textContent = 'Çözüldü!';
      this.hudStatus.classList.add('is-solved');
    } else if (!this.validation.isValid) {
      this.hudStatus.textContent = 'Kural İhlali Var';
      this.hudStatus.classList.add('has-conflict');
    } else {
      this.hudStatus.textContent = 'Kural İhlali Yok';
    }
  }

  renderBoard(pulsePhase = 0) {
    if (!this.puzzle || !this.board) return;
    this.renderer.render({
      n: this.puzzle.size,
      regions: this.puzzle.regions,
      board: this.board,
      validation: this.validation,
      hint: this.activeHint,
      hoverCell: this.hoverCell,
      pulsePhase,
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new CatLogicGame();
});
