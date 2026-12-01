// High-DPI HTML5 Canvas Görsel Motoru (Modern, Ferah ve Kawaii Stil)
// - Sade beyaz tahta çerçevesi, yumuşak köşeli karolar (roundRect, 7px), ince ferah boşluklar
// - Pürüzsüz yuvarlak köşeli bölge sınırları (lineJoin/lineCap = 'round')
// - Tombul yanaklı, parlak gözlü, pastel pembe kulaklı kawaii kedi + yaylanmalı pop-in animasyonu

import { CELL_EMPTY, CELL_MARK, CELL_CAT, CELL_WRONG, getRegionColor } from '../config.js';

function drawRoundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rad);
  } else {
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export class BoardRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);

    this.n = 8;
    this.margin = 26;
    this.padRight = 14;
    this.cellSize = 56;
    this.boardPx = 0;
    this.canvasWidth = 0;
    this.canvasHeight = 0;
  }

  /**
   * Mevcut çağrılarla uyumluluk için tutulur (modern düz sınırlar tohum gerektirmez).
   */
  setBorderSeed() {}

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
    const margin = isMobile ? 22 : 28;
    const padRight = isMobile ? 10 : 14;
    const rawCell = Math.floor((targetMax - margin - padRight) / n);
    const cellSize = Math.max(28, Math.min(rawCell, isMobile ? 50 : 62));

    this.margin = margin;
    this.padRight = padRight;
    this.cellSize = cellSize;
    this.boardPx = cellSize * n;
    this.canvasWidth = this.margin + this.boardPx + this.padRight;
    this.canvasHeight = this.margin + this.boardPx + this.padRight;

    this.canvas.style.width = `${this.canvasWidth}px`;
    this.canvas.style.height = `${this.canvasHeight}px`;
    this.canvas.width = Math.round(this.canvasWidth * this.dpr);
    this.canvas.height = Math.round(this.canvasHeight * this.dpr);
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
   * Tüm tahtayı yumuşak karolar, pürüzsüz bölge sınırları ve kawaii kedilerle çizer.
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

    // 1. Ferah tek tonlu beyaz tahta zemini
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, this.canvasWidth, this.canvasHeight);

    const ox = this.margin;
    const oy = this.margin;
    const cs = this.cellSize;
    const tileGap = cs >= 44 ? 2.8 : 2.2;
    const tileInset = tileGap * 0.5;
    const tileSize = cs - tileGap;
    const tileRadius = Math.min(7, cs * 0.16);

    // 2. Satır ve sütun koordinat etiketleri (1..8)
    const labelFont = `700 ${cs <= 40 ? 10 : 11}px 'Cascadia Code', Consolas, monospace`;
    const badgeR = cs <= 40 ? 8.5 : 10;
    ctx.font = labelFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const drawAxisBadge = (cx, cy, label, status, isHovered) => {
      if (status === 'conflict') {
        ctx.fillStyle = '#FEF3F2';
        ctx.strokeStyle = '#F97066';
      } else if (status === 'deadlock') {
        ctx.fillStyle = '#FFFAEB';
        ctx.strokeStyle = '#F79009';
      } else if (status === 'completed') {
        ctx.fillStyle = '#ECFDF3';
        ctx.strokeStyle = '#32D583';
      } else if (isHovered) {
        ctx.fillStyle = '#EEF2F7';
        ctx.strokeStyle = '#CBD5E1';
      }

      if (status !== 'normal' || isHovered) {
        ctx.beginPath();
        ctx.arc(cx, cy, badgeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      ctx.fillStyle =
        status === 'conflict'
          ? '#D92D20'
          : status === 'deadlock'
            ? '#B54708'
            : status === 'completed'
              ? '#18794E'
              : isHovered
                ? '#1E242B'
                : '#8A94A6';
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
        oy / 2 + 1,
        String(i + 1),
        colStatus,
        Boolean(hoverCell && hoverCell.c === i)
      );
      drawAxisBadge(
        ox / 2 + 1,
        oy + i * cs + cs / 2,
        String(i + 1),
        rowStatus,
        Boolean(hoverCell && hoverCell.r === i)
      );
    }

    // 3. Karoların altındaki yumuşak açık gri tepsi (ince ferah boşluklar için)
    ctx.fillStyle = '#EEF1F6';
    drawRoundRectPath(ctx, ox - 3, oy - 3, this.boardPx + 6, this.boardPx + 6, 13);
    ctx.fill();

    // Aktif hücre efektlerini haritala
    const effectByIdx = new Map();
    for (const ef of cellEffects) {
      const progress = (nowMs - ef.startMs) / ef.durationMs;
      if (progress >= 0 && progress <= 1) {
        effectByIdx.set(ef.idx, { type: ef.type, progress });
      }
    }

    // 4. Yumuşak köşeli canlı bölge karoları (roundRect, radius: 7px)
    for (let r = 0; r < n; r++) {
      const rowOff = r * n;
      for (let c = 0; c < n; c++) {
        const idx = rowOff + c;
        const g = regions[idx];
        const tx = ox + c * cs + tileInset;
        const ty = oy + r * cs + tileInset;

        ctx.fillStyle = getRegionColor(g);
        drawRoundRectPath(ctx, tx, ty, tileSize, tileSize, tileRadius);
        ctx.fill();

        // Karonun üst kenarında çok hafif parlaklık (modern yumuşak derinlik)
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Kilitlenmiş (Çıkmaz) birim uyarı taraması
        if (validation && validation.hasDeadlock) {
          const inDeadlock =
            validation.deadlockRows.has(r) ||
            validation.deadlockCols.has(c) ||
            validation.deadlockRegions.has(g);
          if (inDeadlock) {
            ctx.save();
            drawRoundRectPath(ctx, tx, ty, tileSize, tileSize, tileRadius);
            ctx.clip();
            ctx.fillStyle = 'rgba(247, 144, 9, 0.22)';
            ctx.fillRect(tx, ty, tileSize, tileSize);
            ctx.strokeStyle = 'rgba(181, 71, 8, 0.24)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            for (let d = -tileSize; d < tileSize * 2; d += 9) {
              ctx.moveTo(tx + d, ty);
              ctx.lineTo(tx + d - tileSize, ty + tileSize);
            }
            ctx.stroke();
            ctx.restore();
          }
        }

        // Yanlış tıklama (CELL_WRONG) kırmızı zemin vurgusu (sınırların altında kalır)
        if (board[idx] === CELL_WRONG) {
          const ef = effectByIdx.get(idx);
          const flash = ef && ef.type === 'wrong' ? (1 - ef.progress) * 0.28 : 0;
          ctx.save();
          drawRoundRectPath(ctx, tx, ty, tileSize, tileSize, tileRadius);
          ctx.fillStyle = `rgba(255, 240, 240, ${0.52 + flash * 0.4})`;
          ctx.fill();
          ctx.fillStyle = `rgba(217, 45, 32, ${0.16 + flash})`;
          ctx.fill();
          ctx.strokeStyle = 'rgba(217, 45, 32, 0.65)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 5. Akıllı İpucu vurguları (yumuşak köşeli karo dolguları + nabız atan çerçeve)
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
          ? 'rgba(217, 45, 32, 0.16)'
          : 'rgba(255, 255, 255, 0.28)';
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          const idx = r * n + c;
          if (hRows.has(r) || hCols.has(c) || hRegs.has(regions[idx])) {
            drawRoundRectPath(ctx, ox + c * cs + tileInset, oy + r * cs + tileInset, tileSize, tileSize, tileRadius);
            ctx.fill();
          }
        }
      }

      // Odak aday kareleri (kesikli yuvarlak çerçeve)
      if (focusSet.size > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.62)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        for (const idx of focusSet) {
          if (hintTargetSet.has(idx)) continue;
          const r = (idx / n) | 0;
          const c = idx - r * n;
          drawRoundRectPath(
            ctx,
            ox + c * cs + tileInset + 2,
            oy + r * cs + tileInset + 2,
            tileSize - 4,
            tileSize - 4,
            Math.max(4, tileRadius - 1)
          );
          ctx.stroke();
        }
        ctx.restore();
      }

      // Hedef kare(ler) — nabız atan yumuşak vurgu
      for (const idx of hintTargetSet) {
        const r = (idx / n) | 0;
        const c = idx - r * n;
        const tx = ox + c * cs + tileInset;
        const ty = oy + r * cs + tileInset;

        ctx.save();
        drawRoundRectPath(ctx, tx + 1, ty + 1, tileSize - 2, tileSize - 2, tileRadius);
        if (hint.action === 'cat') {
          ctx.fillStyle = `rgba(255, 255, 255, ${0.32 + 0.18 * pulse})`;
          ctx.strokeStyle = '#D97706';
        } else if (hint.action === 'fix' || hint.action === 'clear-mark') {
          ctx.fillStyle = `rgba(254, 242, 242, ${0.42 + 0.18 * pulse})`;
          ctx.strokeStyle = '#D92D20';
          if (hint.action === 'clear-mark') ctx.setLineDash([5, 3]);
        } else {
          ctx.fillStyle = `rgba(255, 255, 255, ${0.28 + 0.16 * pulse})`;
          ctx.strokeStyle = '#0F766E';
        }
        ctx.fill();
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 6. Fare üzerindeyken hafif aydınlatma
    if (hoverCell) {
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      drawRoundRectPath(
        ctx,
        ox + hoverCell.c * cs + tileInset,
        oy + hoverCell.r * cs + tileInset,
        tileSize,
        tileSize,
        tileRadius
      );
      ctx.fill();
      ctx.restore();
    }

    // 7. Pürüzsüz yuvarlak köşeli bölge sınırları ve yumuşak dış çerçeve
    this.drawSmoothRegionBorders(ctx, n, regions, ox, oy, cs);

    // 8. Temiz yuvarlak uçlu X işaretleri, kırmızı hatalı X ve kawaii kediler
    for (let r = 0; r < n; r++) {
      const rowOff = r * n;
      for (let c = 0; c < n; c++) {
        const idx = rowOff + c;
        const val = board[idx];
        const cx = ox + c * cs;
        const cy = oy + r * cs;
        const ef = effectByIdx.get(idx);

        if (val === CELL_MARK) {
          this.drawCleanX(ctx, cx, cy, cs, false);
        } else if (val === CELL_WRONG) {
          const shakeX = ef && ef.type === 'wrong'
            ? Math.sin(ef.progress * Math.PI * 5) * (1 - ef.progress) * 4.5
            : 0;
          this.drawCleanX(ctx, cx + shakeX, cy, cs, true);
        } else if (val === CELL_CAT) {
          if (ef && ef.type === 'found') {
            const p = ef.progress;
            const springScale = 0.35 + 0.65 * easeOutBack(p);
            const midX = cx + cs * 0.5;
            const midY = cy + cs * 0.5;

            // Yumuşak parlak onay halkası
            ctx.save();
            ctx.strokeStyle = `rgba(255, 255, 255, ${(1 - p) * 0.9})`;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(midX, midY, cs * (0.2 + p * 0.3), 0, Math.PI * 2);
            ctx.stroke();

            ctx.translate(midX, midY);
            ctx.scale(springScale, springScale);
            ctx.translate(-midX, -midY);
            this.drawCuteCat(ctx, cx, cy, cs);
            ctx.restore();
          } else {
            this.drawCuteCat(ctx, cx, cy, cs);
          }
        }
      }
    }

    // 9. Akıllı İpucu Hayalet Önizleme (yarı saydam Kawaii Kedi veya X)
    if (hint && hint.action !== 'complete' && hintTargetSet.size > 0) {
      if (hint.action === 'cat') {
        for (const idx of hintTargetSet) {
          if (board[idx] === CELL_CAT) continue;
          const r = (idx / n) | 0;
          const c = idx - r * n;
          ctx.save();
          ctx.globalAlpha = 0.52 + 0.16 * pulse;
          this.drawCuteCat(ctx, ox + c * cs, oy + r * cs, cs);
          ctx.restore();
        }
      } else if (hint.action === 'mark') {
        for (const idx of hintTargetSet) {
          if (board[idx] !== CELL_EMPTY) continue;
          const r = (idx / n) | 0;
          const c = idx - r * n;
          ctx.save();
          ctx.globalAlpha = 0.62 + 0.18 * pulse;
          this.drawCleanX(ctx, ox + c * cs, oy + r * cs, cs, false, '#0F766E');
          ctx.restore();
        }
      }
    }

    ctx.restore();
  }

  /**
   * Farklı renk bölgelerini pürüzsüz, yuvarlak uçlu ve yumuşak köşeli koyu hatlarla ayırır.
   */
  drawSmoothRegionBorders(ctx, n, regions, ox, oy, cs) {
    ctx.save();
    ctx.strokeStyle = '#1E242B';
    ctx.lineWidth = cs <= 42 ? 2.6 : 3.1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // İç bölge sınırları
    ctx.beginPath();
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const g = regions[r * n + c];
        const x = ox + c * cs;
        const y = oy + r * cs;

        if (c + 1 < n && regions[r * n + c + 1] !== g) {
          ctx.moveTo(x + cs, y);
          ctx.lineTo(x + cs, y + cs);
        }
        if (r + 1 < n && regions[(r + 1) * n + c] !== g) {
          ctx.moveTo(x, y + cs);
          ctx.lineTo(x + cs, y + cs);
        }
      }
    }
    ctx.stroke();

    // Yumuşak köşeli dış tahta çerçevesi
    ctx.lineWidth = cs <= 42 ? 2.8 : 3.3;
    drawRoundRectPath(ctx, ox, oy, this.boardPx, this.boardPx, 10);
    ctx.stroke();

    ctx.restore();
  }

  /**
   * Yuvarlak uçlu (lineCap = 'round') temiz X işareti.
   * isWrong = true ise her canlı renkte net seçilmesi için beyaz hale + kalın kırmızı X çizer.
   */
  drawCleanX(ctx, x, y, cs, isWrong = false, customColor = null) {
    const pad = cs * (isWrong ? 0.26 : 0.32);
    const x1 = x + pad;
    const y1 = y + pad;
    const x2 = x + cs - pad;
    const y2 = y + cs - pad;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (isWrong) {
      // Mercan / Pembe gibi sıcak renklerde bile yüksek kontrast için ince beyaz dış kontur
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = Math.max(5.2, cs * 0.13);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.moveTo(x2, y1);
      ctx.lineTo(x1, y2);
      ctx.stroke();

      ctx.strokeStyle = '#D92D20';
      ctx.lineWidth = Math.max(3.0, cs * 0.082);
    } else {
      ctx.strokeStyle = customColor || 'rgba(24, 30, 38, 0.74)';
      ctx.lineWidth = Math.max(2.2, cs * 0.062);
    }

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.moveTo(x2, y1);
    ctx.lineTo(x1, y2);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Sevimli, ifadeli kawaii/modern kedi illüstrasyonu:
   * - Alt gölge, tombul yanaklı yumuşak baş silüeti, yuvarlatılmış kulaklar & pastel pembe iç üçgenler
   * - Beyaz ışıltılı büyük koyu gözler, pembe yanak allığı, minik kalp burun, 'w' gülümseme, ince bıyıklar
   */
  drawCuteCat(ctx, x, y, cs) {
    const cx = x + cs * 0.5;
    const cy = y + cs * 0.54;
    const r = cs * 0.30;
    const ink = '#252A32';

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1. Alt hafif gölge
    ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 0.92, r * 0.82, r * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Tombul yanaklı kedi başı + yuvarlatılmış kulaklar
    ctx.fillStyle = '#FFFDF9';
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1.75, cs * 0.048);

    ctx.beginPath();
    // Sol yanak üstü -> sol yuvarlak kulak -> alın -> sağ yuvarlak kulak -> sağ tombul yanak -> çene -> sol tombul yanak
    ctx.moveTo(cx - r * 0.92, cy - r * 0.12);
    ctx.quadraticCurveTo(cx - r * 1.04, cy - r * 0.92, cx - r * 0.72, cy - r * 1.05);
    ctx.quadraticCurveTo(cx - r * 0.44, cy - r * 1.12, cx - r * 0.24, cy - r * 0.72);
    ctx.quadraticCurveTo(cx, cy - r * 0.80, cx + r * 0.24, cy - r * 0.72);
    ctx.quadraticCurveTo(cx + r * 0.44, cy - r * 1.12, cx + r * 0.72, cy - r * 1.05);
    ctx.quadraticCurveTo(cx + r * 1.04, cy - r * 0.92, cx + r * 0.92, cy - r * 0.12);
    // Tombul sağ yanak ve yumuşak alt çene
    ctx.bezierCurveTo(
      cx + r * 1.18, cy + r * 0.46,
      cx + r * 0.74, cy + r * 0.90,
      cx, cy + r * 0.88
    );
    // Tombul sol yanak
    ctx.bezierCurveTo(
      cx - r * 0.74, cy + r * 0.90,
      cx - r * 1.18, cy + r * 0.46,
      cx - r * 0.92, cy - r * 0.12
    );
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 3. Kulak içlerinde tatlı pastel pembe üçgenler
    ctx.fillStyle = '#FFB3C7';
    // Sol iç kulak
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.74, cy - r * 0.34);
    ctx.quadraticCurveTo(cx - r * 0.78, cy - r * 0.82, cx - r * 0.62, cy - r * 0.86);
    ctx.quadraticCurveTo(cx - r * 0.48, cy - r * 0.86, cx - r * 0.38, cy - r * 0.56);
    ctx.closePath();
    ctx.fill();

    // Sağ iç kulak
    ctx.beginPath();
    ctx.moveTo(cx + r * 0.74, cy - r * 0.34);
    ctx.quadraticCurveTo(cx + r * 0.78, cy - r * 0.82, cx + r * 0.62, cy - r * 0.86);
    ctx.quadraticCurveTo(cx + r * 0.48, cy - r * 0.86, cx + r * 0.38, cy - r * 0.56);
    ctx.closePath();
    ctx.fill();

    // 4. Tatlı pembe yanak allıkları
    ctx.fillStyle = 'rgba(255, 134, 168, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.62, cy + r * 0.30, r * 0.20, r * 0.12, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + r * 0.62, cy + r * 0.30, r * 0.20, r * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();

    // 5. Büyük, sevimli koyu gözler ve içinde beyaz parlama noktaları
    const eyeX = r * 0.39;
    const eyeY = cy - r * 0.02;
    const eyeR = Math.max(2.0, r * 0.20);

    ctx.fillStyle = '#1F242D';
    ctx.beginPath();
    ctx.arc(cx - eyeX, eyeY, eyeR, 0, Math.PI * 2);
    ctx.arc(cx + eyeX, eyeY, eyeR, 0, Math.PI * 2);
    ctx.fill();

    // Ana beyaz ışıltı noktası (sol üst)
    const shineR = Math.max(0.85, eyeR * 0.38);
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cx - eyeX - eyeR * 0.28, eyeY - eyeR * 0.28, shineR, 0, Math.PI * 2);
    ctx.arc(cx + eyeX - eyeR * 0.28, eyeY - eyeR * 0.28, shineR, 0, Math.PI * 2);
    ctx.fill();

    // Minik ikinci parlama (yeterince büyük karelerde)
    if (cs >= 42) {
      const miniR = Math.max(0.55, eyeR * 0.18);
      ctx.beginPath();
      ctx.arc(cx - eyeX + eyeR * 0.28, eyeY + eyeR * 0.26, miniR, 0, Math.PI * 2);
      ctx.arc(cx + eyeX + eyeR * 0.28, eyeY + eyeR * 0.26, miniR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Minik pembe kalp / yumuşak üçgen burun
    const noseY = cy + r * 0.20;
    ctx.fillStyle = '#FF7DA2';
    ctx.beginPath();
    ctx.moveTo(cx, noseY + r * 0.13);
    ctx.bezierCurveTo(cx - r * 0.18, noseY + r * 0.02, cx - r * 0.14, noseY - r * 0.12, cx, noseY - r * 0.03);
    ctx.bezierCurveTo(cx + r * 0.14, noseY - r * 0.12, cx + r * 0.18, noseY + r * 0.02, cx, noseY + r * 0.13);
    ctx.closePath();
    ctx.fill();

    // 7. Yumuşak 'w' şeklinde gülümseyen ağız
    ctx.strokeStyle = ink;
    ctx.lineWidth = Math.max(1.25, cs * 0.034);
    const mouthY = noseY + r * 0.14;
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.25, mouthY + r * 0.06);
    ctx.quadraticCurveTo(cx - r * 0.12, mouthY + r * 0.24, cx, mouthY + r * 0.04);
    ctx.quadraticCurveTo(cx + r * 0.12, mouthY + r * 0.24, cx + r * 0.25, mouthY + r * 0.06);
    ctx.stroke();

    // 8. Yanaklarda ince, zarif bıyıklar
    ctx.strokeStyle = 'rgba(58, 66, 78, 0.72)';
    ctx.lineWidth = Math.max(1.0, cs * 0.025);
    ctx.beginPath();
    // Sol bıyıklar
    ctx.moveTo(cx - r * 0.76, cy + r * 0.14);
    ctx.quadraticCurveTo(cx - r * 1.02, cy + r * 0.10, cx - r * 1.22, cy + r * 0.05);
    ctx.moveTo(cx - r * 0.76, cy + r * 0.30);
    ctx.quadraticCurveTo(cx - r * 1.00, cy + r * 0.34, cx - r * 1.18, cy + r * 0.40);
    // Sağ bıyıklar
    ctx.moveTo(cx + r * 0.76, cy + r * 0.14);
    ctx.quadraticCurveTo(cx + r * 1.02, cy + r * 0.10, cx + r * 1.22, cy + r * 0.05);
    ctx.moveTo(cx + r * 0.76, cy + r * 0.30);
    ctx.quadraticCurveTo(cx + r * 1.00, cy + r * 0.34, cx + r * 1.18, cy + r * 0.40);
    ctx.stroke();

    ctx.restore();
  }
}
