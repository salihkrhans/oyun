// High-DPI HTML5 Canvas Görsel Motoru
// Kareli defter kağıdı dokusu (önbellekli), organik el çizimi kalın siyah bölge sınırları,
// minimalist el çizimi kedi & X sembolleri, yumuşak kırmızı ihlal ve ipucu vurguları.

import { CELL_EMPTY, CELL_MARK, CELL_CAT, CELL_AUTO_MARK, CELL_WRONG, getRegionColor } from '../config.js';
import { createPRNG } from '../engine/prng.js';

export class BoardRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.n = 8;
    this.margin = 26;
    this.cellSize = 56;
    this.boardPx = 0;
    this.canvasWidth = 0;
    this.canvasHeight = 0;

    this.paperCache = null;
    this.paperCacheKey = '';
    this.borderSeed = 1;
    this.wobbleCache = null;
  }

  /**
   * Tahta boyutunu kapsayıcı ve ekran genişliğine göre High-DPI olarak hesaplar.
   */
  resize(n, containerWidth) {
    this.n = n;
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);

    const vw = typeof window !== 'undefined' ? window.innerWidth : containerWidth;
    const isMobile = vw <= 640;
    const targetMax = isMobile
      ? Math.min(containerWidth, Math.floor(vw * 0.94), 440)
      : Math.min(containerWidth - 8, 540);
    const margin = isMobile ? 20 : 26;
    const padRight = isMobile ? 6 : 10;
    const rawCell = Math.floor((targetMax - margin - padRight) / n);
    const cellSize = Math.max(26, Math.min(rawCell, isMobile ? 50 : 62));

    this.margin = margin;
    this.cellSize = cellSize;
    this.boardPx = cellSize * n;
    this.canvasWidth = this.margin + this.boardPx + padRight;
    this.canvasHeight = this.margin + this.boardPx + padRight;

    this.canvas.style.width = `${this.canvasWidth}px`;
    this.canvas.style.height = `${this.canvasHeight}px`;
    this.canvas.width = Math.round(this.canvasWidth * this.dpr);
    this.canvas.height = Math.round(this.canvasHeight * this.dpr);

    this.buildPaperCache();
    this.buildWobbleCache(this.borderSeed);
  }

  setBorderSeed(seed) {
    this.borderSeed = seed >>> 0;
    this.buildWobbleCache(this.borderSeed);
  }

  /**
   * Kareli defter kağıdı dokusunu offscreen canvas'ta tek seferde önbellekler.
   */
  buildPaperCache() {
    const key = `${this.canvasWidth}x${this.canvasHeight}@${this.dpr}`;
    if (this.paperCacheKey === key && this.paperCache) return;

    const off = document.createElement('canvas');
    off.width = Math.round(this.canvasWidth * this.dpr);
    off.height = Math.round(this.canvasHeight * this.dpr);
    const ctx = off.getContext('2d');
    ctx.scale(this.dpr, this.dpr);

    // Sıcak krem defter kağıdı zemini
    ctx.fillStyle = '#FFFDF7';
    ctx.fillRect(0, 0, this.canvasWidth, this.canvasHeight);

    // İnce defter kağıdı kare ızgarası
    const step = Math.max(14, Math.round(this.cellSize / 2));
    ctx.strokeStyle = 'rgba(120, 152, 184, 0.17)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = this.margin; x <= this.canvasWidth; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, this.canvasHeight);
    }
    for (let x = this.margin - step; x >= 0; x -= step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, this.canvasHeight);
    }
    for (let y = this.margin; y <= this.canvasHeight; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(this.canvasWidth, y + 0.5);
    }
    for (let y = this.margin - step; y >= 0; y -= step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(this.canvasWidth, y + 0.5);
    }
    ctx.stroke();

    // Hafif organik kağıt gren dokusu
    const rng = createPRNG(20261201);
    ctx.fillStyle = 'rgba(130, 114, 92, 0.045)';
    const dotCount = Math.floor((this.canvasWidth * this.canvasHeight) / 260);
    for (let i = 0; i < dotCount; i++) {
      const px = rng.next() * this.canvasWidth;
      const py = rng.next() * this.canvasHeight;
      ctx.fillRect(px, py, 1.3, 1.3);
    }

    this.paperCache = off;
    this.paperCacheKey = key;
  }

  /**
   * El çizimi sınır dalgalanmalarını deterministik olarak önceden hesaplar.
   */
  buildWobbleCache(seed) {
    const rng = createPRNG((seed ^ 0x51a7c3) >>> 0);
    const totalEdges = (this.n + 1) * this.n * 2 + 16;
    const arr = new Float32Array(totalEdges * 2);
    for (let i = 0; i < arr.length; i++) {
      arr[i] = (rng.next() - 0.5) * 1.5;
    }
    this.wobbleCache = arr;
  }

  /**
   * Canvas CSS koordinatını (r, c) hücresine dönüştürür.
   */
  hitTest(localX, localY) {
    const bx = localX - this.margin;
    const by = localY - this.margin;
    if (bx < 0 || by < 0 || bx >= this.boardPx || by >= this.boardPx) {
      return null;
    }
    const c = Math.floor(bx / this.cellSize);
    const r = Math.floor(by / this.cellSize);
    if (r < 0 || r >= this.n || c < 0 || c >= this.n) return null;
    return { r, c, idx: r * this.n + c };
  }

  /**
   * Tüm tahtayı çizer.
   */
  render(state) {
    const {
      n,
      regions,
      board,
      validation,
      hint,
      hoverCell,
      pulsePhase = 0,
      cellEffects = [],
      nowMs = performance.now(),
    } = state;

    if (!regions || !board) return;

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Önbellekli kareli defter kağıdı zemini
    if (this.paperCache) {
      ctx.drawImage(this.paperCache, 0, 0, this.canvasWidth, this.canvasHeight);
    }

    const ox = this.margin;
    const oy = this.margin;
    const cs = this.cellSize;

    // 2. Satır ve sütun koordinat etiketleri (1..N) — tamamlanan, çakışan, kilitli ve hover vurgulu
    const labelFont = `700 ${n >= 14 ? 10 : 11}px 'Cascadia Code', Consolas, monospace`;
    const badgeR = n >= 14 ? 8.5 : 10;
    ctx.font = labelFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const drawAxisBadge = (cx, cy, label, status, isHovered) => {
      if (status === 'conflict') {
        ctx.fillStyle = 'rgba(220, 62, 68, 0.22)';
        ctx.strokeStyle = 'rgba(200, 40, 48, 0.65)';
      } else if (status === 'deadlock') {
        ctx.fillStyle = 'rgba(234, 138, 34, 0.26)';
        ctx.strokeStyle = 'rgba(180, 83, 9, 0.7)';
      } else if (status === 'completed') {
        ctx.fillStyle = 'rgba(35, 122, 75, 0.18)';
        ctx.strokeStyle = 'rgba(35, 122, 75, 0.62)';
      } else if (isHovered) {
        ctx.fillStyle = 'rgba(34, 32, 29, 0.1)';
        ctx.strokeStyle = 'rgba(34, 32, 29, 0.28)';
      }

      if (status !== 'normal' || isHovered) {
        ctx.beginPath();
        ctx.arc(cx, cy, badgeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      ctx.fillStyle =
        status === 'conflict'
          ? '#b91c1c'
          : status === 'deadlock'
            ? '#9a4d04'
            : status === 'completed'
              ? '#165936'
              : isHovered
                ? '#1f1d1b'
                : '#6d655c';
      ctx.fillText(label, cx, cy + 0.5);
    };

    for (let i = 0; i < n; i++) {
      const colStatus = validation?.conflictCols.has(i)
        ? 'conflict'
        : validation?.deadlockCols.has(i)
          ? 'deadlock'
          : validation?.completedCols.has(i)
            ? 'completed'
            : 'normal';
      const rowStatus = validation?.conflictRows.has(i)
        ? 'conflict'
        : validation?.deadlockRows.has(i)
          ? 'deadlock'
          : validation?.completedRows.has(i)
            ? 'completed'
            : 'normal';

      drawAxisBadge(
        ox + i * cs + cs / 2,
        oy / 2,
        String(i + 1),
        colStatus,
        Boolean(hoverCell && hoverCell.c === i)
      );
      drawAxisBadge(
        ox / 2,
        oy + i * cs + cs / 2,
        String(i + 1),
        rowStatus,
        Boolean(hoverCell && hoverCell.r === i)
      );
    }

    // 3. Pastel bölge dolguları (defter çizgileri hafifçe alttan görünür)
    ctx.save();
    ctx.globalAlpha = 0.84;
    for (let r = 0; r < n; r++) {
      const rowOff = r * n;
      const y = oy + r * cs;
      for (let c = 0; c < n; c++) {
        const g = regions[rowOff + c];
        ctx.fillStyle = getRegionColor(g);
        ctx.fillRect(ox + c * cs, y, cs, cs);
      }
    }
    ctx.restore();

    // 4. Bölge içi ince defter/kurşun kalem ızgara çizgileri
    ctx.strokeStyle = 'rgba(34, 32, 29, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < n; i++) {
      const x = ox + i * cs + 0.5;
      const y = oy + i * cs + 0.5;
      ctx.moveTo(x, oy);
      ctx.lineTo(x, oy + this.boardPx);
      ctx.moveTo(ox, y);
      ctx.lineTo(ox + this.boardPx, y);
    }
    ctx.stroke();

    // 5. Kural ihlali yumuşak kırmızı satır/sütun/bölge vurguları
    if (validation && !validation.isValid) {
      ctx.fillStyle = 'rgba(220, 62, 68, 0.21)';
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const idx = r * n + c;
          const inConflictUnit =
            validation.conflictRows.has(r) ||
            validation.conflictCols.has(c) ||
            validation.conflictRegions.has(regions[idx]);
          if (inConflictUnit) {
            ctx.fillRect(ox + c * cs, oy + r * cs, cs, cs);
          }
        }
      }

      // Komşu temas eden kediler arasında yumuşak kırmızı kesikli uyarı çizgisi
      if (validation.adjacentPairs.length > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(217, 56, 62, 0.72)';
        ctx.lineWidth = 2.4;
        ctx.setLineDash([4, 3]);
        for (const [a, b] of validation.adjacentPairs) {
          const rA = (a / n) | 0;
          const cA = a - rA * n;
          const rB = (b / n) | 0;
          const cB = b - rB * n;
          ctx.beginPath();
          ctx.moveTo(ox + (cA + 0.5) * cs, oy + (rA + 0.5) * cs);
          ctx.lineTo(ox + (cB + 0.5) * cs, oy + (rB + 0.5) * cs);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 5b. Kilitlenmiş (Çıkmaz) satır/sütun/bölge uyarı vurgusu
    if (validation && validation.hasDeadlock) {
      ctx.save();
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const idx = r * n + c;
          const inDeadlock =
            validation.deadlockRows.has(r) ||
            validation.deadlockCols.has(c) ||
            validation.deadlockRegions.has(regions[idx]);
          if (!inDeadlock) continue;

          const x = ox + c * cs;
          const y = oy + r * cs;
          ctx.fillStyle = 'rgba(234, 138, 34, 0.26)';
          ctx.fillRect(x, y, cs, cs);

          // İnce diyagonal uyarı taraması
          ctx.save();
          ctx.beginPath();
          ctx.rect(x, y, cs, cs);
          ctx.clip();
          ctx.strokeStyle = 'rgba(186, 82, 10, 0.25)';
          ctx.lineWidth = 1.4;
          const step = 9;
          ctx.beginPath();
          for (let d = -cs; d < cs * 2; d += step) {
            ctx.moveTo(x + d, y);
            ctx.lineTo(x + d - cs, y + cs);
          }
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();
    }

    const effectByIdx = new Map();
    for (const ef of cellEffects) {
      const progress = (nowMs - ef.startMs) / ef.durationMs;
      if (progress >= 0 && progress <= 1) {
        effectByIdx.set(ef.idx, { type: ef.type, progress });
      }
    }

    // 5c. Kırmızı yanlış tıklama (CELL_WRONG) zemin dolgusu — siyah bölge sınırlarından ÖNCE çizilir
    for (let r = 0; r < n; r++) {
      const rowOff = r * n;
      for (let c = 0; c < n; c++) {
        const idx = rowOff + c;
        if (board[idx] !== CELL_WRONG) continue;
        const ef = effectByIdx.get(idx);
        const flashAlpha = ef && ef.type === 'wrong' ? (1 - ef.progress) * 0.25 : 0;
        ctx.fillStyle = `rgba(220, 56, 62, ${0.15 + flashAlpha})`;
        ctx.fillRect(ox + c * cs, oy + r * cs, cs, cs);
      }
    }

    // 6. Akıllı İpucu vurguları (ilgili birimler + odak kareleri + hedef vurguları)
    const hintTargetSet = new Set(hint && hint.action !== 'complete' ? hint.targets || [] : []);
    const pulse = 0.55 + 0.45 * Math.sin(pulsePhase * 4.5);

    if (hint && hint.action !== 'complete') {
      const hu = hint.highlightUnits || { rows: [], cols: [], regions: [], focusCells: [] };
      const hRows = new Set(hu.rows || []);
      const hCols = new Set(hu.cols || []);
      const hRegs = new Set(hu.regions || []);
      const focusSet = new Set(hu.focusCells || []);

      // Destekleyici birim vurgusu
      ctx.fillStyle =
        hint.action === 'fix' || hint.action === 'clear-mark'
          ? 'rgba(217, 72, 72, 0.14)'
          : 'rgba(42, 140, 130, 0.17)';
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const idx = r * n + c;
          if (hRows.has(r) || hCols.has(c) || hRegs.has(regions[idx])) {
            ctx.fillRect(ox + c * cs, oy + r * cs, cs, cs);
          }
        }
      }

      // Odak aday kareleri (kesikli çerçeve)
      if (focusSet.size > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(42, 140, 130, 0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        for (const idx of focusSet) {
          if (hintTargetSet.has(idx)) continue;
          const r = (idx / n) | 0;
          const c = idx - r * n;
          ctx.strokeRect(ox + c * cs + 3, oy + r * cs + 3, cs - 6, cs - 6);
        }
        ctx.restore();
      }

      // Hedef kare(ler) — nabız atan belirgin vurgu
      for (const idx of hintTargetSet) {
        const r = (idx / n) | 0;
        const c = idx - r * n;
        const x = ox + c * cs;
        const y = oy + r * cs;

        ctx.save();
        if (hint.action === 'cat') {
          ctx.fillStyle = `rgba(232, 155, 60, ${0.22 + 0.16 * pulse})`;
          ctx.strokeStyle = '#c46c0c';
        } else if (hint.action === 'fix' || hint.action === 'clear-mark') {
          ctx.fillStyle = `rgba(217, 72, 72, ${0.22 + 0.16 * pulse})`;
          ctx.strokeStyle = '#c22b2b';
          if (hint.action === 'clear-mark') ctx.setLineDash([5, 3]);
        } else {
          ctx.fillStyle = `rgba(42, 140, 130, ${0.2 + 0.16 * pulse})`;
          ctx.strokeStyle = '#1b6d65';
        }
        ctx.fillRect(x + 2, y + 2, cs - 4, cs - 4);
        ctx.lineWidth = 2.6;
        ctx.strokeRect(x + 3, y + 3, cs - 6, cs - 6);
        ctx.restore();
      }
    }

    // 7. Fare üzerindeyken hafif kurşun kalem çerçevesi
    if (hoverCell) {
      ctx.save();
      ctx.fillStyle = 'rgba(34, 32, 29, 0.065)';
      ctx.fillRect(ox + hoverCell.c * cs, oy + hoverCell.r * cs, cs, cs);
      ctx.restore();
    }

    // 8. El çizimi kalın siyah bölge sınırları ve dış çerçeve
    this.drawHandDrawnRegionBorders(ctx, n, regions, ox, oy, cs);

    // 9. Manuel X, Otomatik X, Hatalı Kırmızı X ve minimalist el çizimi kediler
    for (let r = 0; r < n; r++) {
      const rowOff = r * n;
      for (let c = 0; c < n; c++) {
        const idx = rowOff + c;
        const val = board[idx];
        const cx = ox + c * cs;
        const cy = oy + r * cs;
        const ef = effectByIdx.get(idx);

        if (val === CELL_MARK) {
          this.drawHandDrawnX(ctx, cx, cy, cs, idx, false);
        } else if (val === CELL_AUTO_MARK) {
          this.drawHandDrawnX(ctx, cx, cy, cs, idx, true);
        } else if (val === CELL_WRONG) {
          const shakeX = ef && ef.type === 'wrong'
            ? Math.sin(ef.progress * Math.PI * 5) * (1 - ef.progress) * 4.5
            : 0;
          this.drawHandDrawnX(ctx, cx + shakeX, cy, cs, idx, false, '#c92a2a');
        } else if (val === CELL_CAT) {
          const isConflicting = validation ? validation.conflictCells.has(idx) : false;

          if (ef && ef.type === 'found') {
            const p = ef.progress;
            // Yumuşak yeşil onay halkası + hafif yaylanmalı büyüme efekti
            ctx.save();
            ctx.strokeStyle = `rgba(35, 122, 75, ${(1 - p) * 0.78})`;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(cx + cs * 0.5, cy + cs * 0.5, cs * (0.24 + p * 0.28), 0, Math.PI * 2);
            ctx.stroke();

            const scale = 0.78 + 0.22 * (1 + Math.sin(p * Math.PI) * 0.35);
            ctx.translate(cx + cs * 0.5, cy + cs * 0.5);
            ctx.scale(scale, scale);
            ctx.translate(-(cx + cs * 0.5), -(cy + cs * 0.5));
            this.drawMinimalCat(ctx, cx, cy, cs, isConflicting);
            ctx.restore();
          } else {
            this.drawMinimalCat(ctx, cx, cy, cs, isConflicting);
          }
        }
      }
    }

    // 10. Akıllı İpucu Hayalet Önizleme (yarı saydam Kedi veya X silueti)
    if (hint && hint.action !== 'complete' && hintTargetSet.size > 0) {
      if (hint.action === 'cat') {
        for (const idx of hintTargetSet) {
          if (board[idx] === CELL_CAT) continue;
          const r = (idx / n) | 0;
          const c = idx - r * n;
          ctx.save();
          ctx.globalAlpha = 0.44 + 0.16 * pulse;
          this.drawMinimalCat(ctx, ox + c * cs, oy + r * cs, cs, false);
          ctx.restore();
        }
      } else if (hint.action === 'mark') {
        for (const idx of hintTargetSet) {
          if (board[idx] !== CELL_EMPTY) continue;
          const r = (idx / n) | 0;
          const c = idx - r * n;
          ctx.save();
          ctx.globalAlpha = 0.55 + 0.18 * pulse;
          this.drawHandDrawnX(ctx, ox + c * cs, oy + r * cs, cs, idx, false, '#1b6d65');
          ctx.restore();
        }
      }
    }

    ctx.restore();
  }

  /**
   * Farklı renkli bölgeler arasındaki kenarlara el çizimi kalın siyah mürekkep sınırlar çizer.
   */
  drawHandDrawnRegionBorders(ctx, n, regions, ox, oy, cs) {
    ctx.save();
    ctx.strokeStyle = '#1f1d1b';
    ctx.lineWidth = n >= 14 ? 2.7 : 3.3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const w = this.wobbleCache;
    let wi = 0;

    const strokeWobblySegment = (x1, y1, x2, y2) => {
      const mx = (x1 + x2) * 0.5 + (w ? w[wi % w.length] : 0);
      const my = (y1 + y2) * 0.5 + (w ? w[(wi + 1) % w.length] : 0);
      wi += 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(mx, my, x2, y2);
      ctx.stroke();
    };

    // İç bölge sınırları (dikey ve yatay)
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const g = regions[r * n + c];
        const x = ox + c * cs;
        const y = oy + r * cs;

        if (c + 1 < n && regions[r * n + c + 1] !== g) {
          strokeWobblySegment(x + cs, y, x + cs, y + cs);
        }
        if (r + 1 < n && regions[(r + 1) * n + c] !== g) {
          strokeWobblySegment(x, y + cs, x + cs, y + cs);
        }
      }
    }

    // Dış çerçeve (hafif el çizimi kalın çerçeve)
    ctx.lineWidth = n >= 14 ? 3.2 : 3.8;
    for (let i = 0; i < n; i++) {
      strokeWobblySegment(ox + i * cs, oy, ox + (i + 1) * cs, oy);
      strokeWobblySegment(ox + i * cs, oy + this.boardPx, ox + (i + 1) * cs, oy + this.boardPx);
      strokeWobblySegment(ox, oy + i * cs, ox, oy + (i + 1) * cs);
      strokeWobblySegment(ox + this.boardPx, oy + i * cs, ox + this.boardPx, oy + (i + 1) * cs);
    }

    ctx.restore();
  }

  /**
   * Minimalist el çizimi X (kedi olamaz) işareti.
   * isAuto = true olduğunda otomatik bloke işaretleri daha ince ve hafif tonda çizilir.
   */
  drawHandDrawnX(ctx, x, y, cs, seedIdx, isAuto = false, customColor = null) {
    const pad = cs * (isAuto ? 0.35 : 0.30);
    const jitter = ((seedIdx * 37) % 5 - 2) * (isAuto ? 0.25 : 0.45);
    const x1 = x + pad;
    const y1 = y + pad;
    const x2 = x + cs - pad;
    const y2 = y + cs - pad;

    ctx.save();
    ctx.strokeStyle = customColor || (isAuto ? 'rgba(34, 32, 29, 0.27)' : 'rgba(34, 32, 29, 0.62)');
    ctx.lineWidth = isAuto ? Math.max(1.3, cs * 0.036) : Math.max(1.8, cs * 0.055);
    ctx.lineCap = 'round';

    ctx.beginPath();
    ctx.moveTo(x1, y1 + jitter * 0.4);
    ctx.quadraticCurveTo(x + cs * 0.5 + jitter * 0.5, y + cs * 0.5, x2, y2 - jitter * 0.4);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y1 - jitter * 0.4);
    ctx.quadraticCurveTo(x + cs * 0.5 - jitter * 0.5, y + cs * 0.5, x1, y2 + jitter * 0.4);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Minimalist el çizimi kedi ikonu (6×6'dan 14×14'e kadar net okunur).
   */
  drawMinimalCat(ctx, x, y, cs, isConflicting) {
    const cx = x + cs * 0.5;
    const cy = y + cs * 0.54;
    const r = cs * 0.27;
    const ink = isConflicting ? '#b91c1c' : '#1f1d1b';

    ctx.save();

    // Çakışma varsa yumuşak kırmızı halka vurgusu
    if (isConflicting) {
      ctx.fillStyle = 'rgba(220, 56, 62, 0.22)';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.48, 0, Math.PI * 2);
      ctx.fill();
    }

    // Kuyruk kıvrımı (sağ alt)
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1.6, cs * 0.05);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + r * 0.65, cy + r * 0.62);
    ctx.quadraticCurveTo(cx + r * 1.35, cy + r * 0.58, cx + r * 1.18, cy + r * 0.05);
    ctx.stroke();

    // Kedi başı + sivri kulaklar (tek organik mürekkep konturu)
    ctx.fillStyle = isConflicting ? '#fff1f1' : '#fffdf8';
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1.8, cs * 0.055);
    ctx.lineJoin = 'round';

    ctx.beginPath();
    // Sol kulak tabanı → ucu → alın → sağ kulak ucu → sağ yanak → çene → sol yanak
    ctx.moveTo(cx - r * 0.88, cy - r * 0.2);
    ctx.lineTo(cx - r * 0.82, cy - r * 1.12);
    ctx.lineTo(cx - r * 0.22, cy - r * 0.72);
    ctx.quadraticCurveTo(cx, cy - r * 0.82, cx + r * 0.22, cy - r * 0.72);
    ctx.lineTo(cx + r * 0.82, cy - r * 1.12);
    ctx.lineTo(cx + r * 0.88, cy - r * 0.2);
    ctx.quadraticCurveTo(cx + r * 1.04, cy + r * 0.72, cx, cy + r * 0.84);
    ctx.quadraticCurveTo(cx - r * 1.04, cy + r * 0.72, cx - r * 0.88, cy - r * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // İç kulak detayları (yeterince büyük karelerde)
    if (cs >= 34) {
      ctx.fillStyle = isConflicting ? '#f7b2b2' : '#f4c7c3';
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.68, cy - r * 0.44);
      ctx.lineTo(cx - r * 0.66, cy - r * 0.84);
      ctx.lineTo(cx - r * 0.36, cy - r * 0.62);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx + r * 0.68, cy - r * 0.44);
      ctx.lineTo(cx + r * 0.66, cy - r * 0.84);
      ctx.lineTo(cx + r * 0.36, cy - r * 0.62);
      ctx.closePath();
      ctx.fill();
    }

    // Gözler
    const eyeR = Math.max(1.3, r * 0.14);
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(cx - r * 0.34, cy - r * 0.06, eyeR, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.34, cy - r * 0.06, eyeR, 0, Math.PI * 2);
    ctx.fill();

    // Minik burun ve ağız
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1.2, cs * 0.036);
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.12, cy + r * 0.16);
    ctx.lineTo(cx, cy + r * 0.28);
    ctx.lineTo(cx + r * 0.12, cy + r * 0.16);
    ctx.stroke();

    // Bıyıklar (yeterince büyük hücrelerde)
    if (cs >= 32) {
      ctx.lineWidth = Math.max(1.05, cs * 0.028);
      ctx.beginPath();
      // Sol bıyıklar
      ctx.moveTo(cx - r * 0.62, cy + r * 0.12);
      ctx.lineTo(cx - r * 1.18, cy + r * 0.04);
      ctx.moveTo(cx - r * 0.62, cy + r * 0.28);
      ctx.lineTo(cx - r * 1.15, cy + r * 0.34);
      // Sağ bıyıklar
      ctx.moveTo(cx + r * 0.62, cy + r * 0.12);
      ctx.lineTo(cx + r * 1.18, cy + r * 0.04);
      ctx.moveTo(cx + r * 0.62, cy + r * 0.28);
      ctx.lineTo(cx + r * 1.15, cy + r * 0.34);
      ctx.stroke();
    }

    ctx.restore();
  }
}
