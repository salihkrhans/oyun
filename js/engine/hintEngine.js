// 7 Katmanlı İnsan Mantığı Çıkarım (Akıllı İpucu) Motoru
// Gizli çözüme bakmadan yalnızca mevcut tahta durumundan mantıksal çıkarım üretir.

import { CELL_EMPTY, CELL_CAT, getRegionName } from '../config.js';
import { validateBoard } from './validator.js';
import { popcount16, ctz16, solvePuzzle } from './solver.js';

function fmtCell(n, idx) {
  const r = ((idx / n) | 0) + 1;
  const c = (idx % n) + 1;
  return `${r}. satır, ${c}. sütun`;
}

function fmtRegion(g) {
  return `${getRegionName(g)} bölge`;
}

function makeHint(t0, payload) {
  return {
    ...payload,
    computeMs: performance.now() - t0,
  };
}

/**
 * Mevcut tahta için katmanlı insan mantığıyla bir sonraki kesin hamleyi bulur.
 */
export function computeSmartHint(n, regions, board) {
  const t0 = performance.now();
  const validation = validateBoard(n, regions, board);

  // =========================================================================
  // SEVİYE 0: Çözüm tamamlandı mı veya aktif kural ihlali var mı?
  // =========================================================================
  if (validation.isSolved) {
    return makeHint(t0, {
      level: 0,
      ruleName: 'Bulmaca Tamamlandı',
      action: 'complete',
      targets: [],
      highlightUnits: { rows: [], cols: [], regions: [], focusCells: [] },
      explanation: 'Tebrikler! Tüm kediler kurallara tam uyacak şekilde yerleştirildi.',
    });
  }

  if (!validation.isValid) {
    const reasons = [];
    if (validation.conflictRows.size > 0) {
      const list = [...validation.conflictRows].map((r) => `${r + 1}.`).join(', ');
      reasons.push(`${list} satırda birden fazla kedi var`);
    }
    if (validation.conflictCols.size > 0) {
      const list = [...validation.conflictCols].map((c) => `${c + 1}.`).join(', ');
      reasons.push(`${list} sütunda birden fazla kedi var`);
    }
    if (validation.conflictRegions.size > 0) {
      const list = [...validation.conflictRegions].map((g) => fmtRegion(g)).join(', ');
      reasons.push(`${list} içinde birden fazla kedi var`);
    }
    if (validation.adjacentPairs.length > 0) {
      reasons.push('birbirine komşu (yatay, dikey veya çapraz) kediler temas ediyor');
    }

    return makeHint(t0, {
      level: 0,
      ruleName: 'Kural İhlali Uyarısı',
      action: 'fix',
      targets: [...validation.conflictCells],
      highlightUnits: {
        rows: [...validation.conflictRows],
        cols: [...validation.conflictCols],
        regions: [...validation.conflictRegions],
        focusCells: [...validation.conflictCells],
      },
      explanation: `Devam etmeden önce mevcut çakışmayı düzeltmelisin: ${reasons.join('; ')}.`,
    });
  }

  // Yerleştirilmiş kedileri ve tamamlanan birimleri topla
  const rowHasCat = new Uint8Array(n);
  const colHasCat = new Uint8Array(n);
  const regHasCat = new Uint8Array(n);
  const catCoords = [];

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const idx = r * n + c;
      if (board[idx] === CELL_CAT) {
        const g = regions[idx];
        rowHasCat[r] = 1;
        colHasCat[c] = 1;
        regHasCat[g] = 1;
        catCoords.push({ r, c, g, idx });
      }
    }
  }

  // =========================================================================
  // SEVİYE 1: Temel Eleme (Yerleştirilmiş kedilerin satır/sütun/bölge/komşuları)
  // =========================================================================
  for (const cat of catCoords) {
    const eliminations = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const idx = r * n + c;
        if (board[idx] !== CELL_EMPTY) continue;
        const sameRow = r === cat.r;
        const sameCol = c === cat.c;
        const sameReg = regions[idx] === cat.g;
        const isAdj = Math.abs(r - cat.r) <= 1 && Math.abs(c - cat.c) <= 1;
        if (sameRow || sameCol || sameReg || isAdj) {
          eliminations.push(idx);
        }
      }
    }
    if (eliminations.length > 0) {
      return makeHint(t0, {
        level: 1,
        ruleName: 'Temel Eleme',
        action: 'mark',
        targets: eliminations,
        highlightUnits: {
          rows: [cat.r],
          cols: [cat.c],
          regions: [cat.g],
          focusCells: [cat.idx],
        },
        explanation: `${fmtCell(n, cat.idx)} karesindeki kedi nedeniyle aynı satır, sütun, ${fmtRegion(cat.g)} ve 8 komşu kareye başka kedi gelemez. İşaretli ${eliminations.length} kareyi X ile ele.`,
      });
    }
  }

  // Aday haritasını oluştur (tüm boş ve bloklanmamış kareler)
  const candRowMask = new Uint16Array(n);
  const rowCands = Array.from({ length: n }, () => []);
  const colCands = Array.from({ length: n }, () => []);
  const regCands = Array.from({ length: n }, () => []);
  const allCands = [];

  for (let r = 0; r < n; r++) {
    if (rowHasCat[r]) continue;
    for (let c = 0; c < n; c++) {
      if (colHasCat[c]) continue;
      const idx = r * n + c;
      const g = regions[idx];
      if (regHasCat[g]) continue;
      if (board[idx] !== CELL_EMPTY) continue;

      candRowMask[r] |= 1 << c;
      rowCands[r].push(idx);
      colCands[c].push(idx);
      regCands[g].push(idx);
      allCands.push(idx);
    }
  }

  // Boş kalan (çözümsüz) birim kontrolü (Seviye 0 çelişki)
  for (let g = 0; g < n; g++) {
    if (!regHasCat[g] && regCands[g].length === 0) {
      return makeHint(t0, {
        level: 0,
        ruleName: 'Çelişki Tespiti',
        action: 'fix',
        targets: [],
        highlightUnits: { rows: [], cols: [], regions: [g], focusCells: [] },
        explanation: `${fmtRegion(g)} içinde kedi yerleştirilebilecek hiçbir boş kare kalmadı! Önceki bir kedi yerleşimini veya X işaretini geri almalısın.`,
      });
    }
  }
  for (let r = 0; r < n; r++) {
    if (!rowHasCat[r] && rowCands[r].length === 0) {
      return makeHint(t0, {
        level: 0,
        ruleName: 'Çelişki Tespiti',
        action: 'fix',
        targets: [],
        highlightUnits: { rows: [r], cols: [], regions: [], focusCells: [] },
        explanation: `${r + 1}. satırda kedi yerleştirilebilecek hiçbir boş kare kalmadı! Önceki bir hamleni geri almalısın.`,
      });
    }
  }
  for (let c = 0; c < n; c++) {
    if (!colHasCat[c] && colCands[c].length === 0) {
      return makeHint(t0, {
        level: 0,
        ruleName: 'Çelişki Tespiti',
        action: 'fix',
        targets: [],
        highlightUnits: { rows: [], cols: [c], regions: [], focusCells: [] },
        explanation: `${c + 1}. sütunda kedi yerleştirilebilecek hiçbir boş kare kalmadı! Önceki bir hamleni geri almalısın.`,
      });
    }
  }

  // =========================================================================
  // SEVİYE 2: Tek Kalan Kare (Hidden / Naked Single)
  // =========================================================================
  for (let g = 0; g < n; g++) {
    if (!regHasCat[g] && regCands[g].length === 1) {
      const target = regCands[g][0];
      return makeHint(t0, {
        level: 2,
        ruleName: 'Tek Kalan Kare (Bölge)',
        action: 'cat',
        targets: [target],
        highlightUnits: { rows: [], cols: [], regions: [g], focusCells: [target] },
        explanation: `${fmtRegion(g)} içinde kedi konabilecek yalnızca tek bir geçerli kare kaldı: ${fmtCell(n, target)}. Buraya kesinlikle kedi yerleşir.`,
      });
    }
  }
  for (let r = 0; r < n; r++) {
    if (!rowHasCat[r] && rowCands[r].length === 1) {
      const target = rowCands[r][0];
      return makeHint(t0, {
        level: 2,
        ruleName: 'Tek Kalan Kare (Satır)',
        action: 'cat',
        targets: [target],
        highlightUnits: { rows: [r], cols: [], regions: [], focusCells: [target] },
        explanation: `${r + 1}. satırda kedi konabilecek yalnızca tek bir geçerli kare kaldı: ${fmtCell(n, target)}. Buraya kesinlikle kedi yerleşir.`,
      });
    }
  }
  for (let c = 0; c < n; c++) {
    if (!colHasCat[c] && colCands[c].length === 1) {
      const target = colCands[c][0];
      return makeHint(t0, {
        level: 2,
        ruleName: 'Tek Kalan Kare (Sütun)',
        action: 'cat',
        targets: [target],
        highlightUnits: { rows: [], cols: [c], regions: [], focusCells: [target] },
        explanation: `${c + 1}. sütunda kedi konabilecek yalnızca tek bir geçerli kare kaldı: ${fmtCell(n, target)}. Buraya kesinlikle kedi yerleşir.`,
      });
    }
  }

  // =========================================================================
  // SEVİYE 3: Çizgi–Bölge Kesişimi (Pointing & Claiming)
  // =========================================================================
  // 3a: Bölgenin tüm adayları tek bir satır veya tek bir sütunda toplanmışsa
  for (let g = 0; g < n; g++) {
    if (regHasCat[g] || regCands[g].length === 0) continue;
    const cells = regCands[g];
    const firstR = (cells[0] / n) | 0;
    const firstC = cells[0] - firstR * n;
    let sameRow = true;
    let sameCol = true;
    for (let i = 1; i < cells.length; i++) {
      const cr = (cells[i] / n) | 0;
      const cc = cells[i] - cr * n;
      if (cr !== firstR) sameRow = false;
      if (cc !== firstC) sameCol = false;
    }

    if (sameRow) {
      const elim = rowCands[firstR].filter((idx) => regions[idx] !== g);
      if (elim.length > 0) {
        return makeHint(t0, {
          level: 3,
          ruleName: 'Çizgi–Bölge Daraltma (Satır)',
          action: 'mark',
          targets: elim,
          highlightUnits: { rows: [firstR], cols: [], regions: [g], focusCells: cells },
          explanation: `${fmtRegion(g)} içindeki tüm olası kedi kareleri ${firstR + 1}. satırda toplanmış durumda. Bu bölgenin kedisi kesinlikle ${firstR + 1}. satırda olacağı için, o satırdaki diğer bölgelere ait ${elim.length} kare X olmalıdır.`,
        });
      }
    }

    if (sameCol) {
      const elim = colCands[firstC].filter((idx) => regions[idx] !== g);
      if (elim.length > 0) {
        return makeHint(t0, {
          level: 3,
          ruleName: 'Çizgi–Bölge Daraltma (Sütun)',
          action: 'mark',
          targets: elim,
          highlightUnits: { rows: [], cols: [firstC], regions: [g], focusCells: cells },
          explanation: `${fmtRegion(g)} içindeki tüm olası kedi kareleri ${firstC + 1}. sütunda toplanmış durumda. Bu bölgenin kedisi kesinlikle ${firstC + 1}. sütunda olacağı için, o sütundaki diğer bölgelere ait ${elim.length} kare X olmalıdır.`,
        });
      }
    }
  }

  // 3b: Bir satırın veya sütunun tüm adayları tek bir bölge içindeyse
  for (let r = 0; r < n; r++) {
    if (rowHasCat[r] || rowCands[r].length === 0) continue;
    const cells = rowCands[r];
    const g0 = regions[cells[0]];
    if (cells.every((idx) => regions[idx] === g0)) {
      const elim = regCands[g0].filter((idx) => ((idx / n) | 0) !== r);
      if (elim.length > 0) {
        return makeHint(t0, {
          level: 3,
          ruleName: 'Satır–Bölge Daraltma',
          action: 'mark',
          targets: elim,
          highlightUnits: { rows: [r], cols: [], regions: [g0], focusCells: cells },
          explanation: `${r + 1}. satırın tüm geçerli adayları ${fmtRegion(g0)} içinde kalıyor. Bu nedenle ${fmtRegion(g0)} içindeki diğer satırlarda bulunan ${elim.length} kare kesinlikle X olmalıdır.`,
        });
      }
    }
  }

  for (let c = 0; c < n; c++) {
    if (colHasCat[c] || colCands[c].length === 0) continue;
    const cells = colCands[c];
    const g0 = regions[cells[0]];
    if (cells.every((idx) => regions[idx] === g0)) {
      const elim = regCands[g0].filter((idx) => idx % n !== c);
      if (elim.length > 0) {
        return makeHint(t0, {
          level: 3,
          ruleName: 'Sütun–Bölge Daraltma',
          action: 'mark',
          targets: elim,
          highlightUnits: { rows: [], cols: [c], regions: [g0], focusCells: cells },
          explanation: `${c + 1}. sütunun tüm geçerli adayları ${fmtRegion(g0)} içinde kalıyor. Bu nedenle ${fmtRegion(g0)} içindeki diğer sütunlarda bulunan ${elim.length} kare kesinlikle X olmalıdır.`,
        });
      }
    }
  }

  // =========================================================================
  // SEVİYE 4: Ortak Komşu Elemesi (Forced Adjacency)
  // Bir birimin TÜM aday karelerine 8-komşu olan dış kareler kesinlikle X olur!
  // =========================================================================
  const unitsToCheck = [];
  for (let g = 0; g < n; g++) {
    if (!regHasCat[g] && regCands[g].length >= 2 && regCands[g].length <= 6) {
      unitsToCheck.push({ type: 'region', id: g, label: fmtRegion(g), cells: regCands[g] });
    }
  }
  for (let r = 0; r < n; r++) {
    if (!rowHasCat[r] && rowCands[r].length >= 2 && rowCands[r].length <= 4) {
      unitsToCheck.push({ type: 'row', id: r, label: `${r + 1}. satır`, cells: rowCands[r] });
    }
  }
  for (let c = 0; c < n; c++) {
    if (!colHasCat[c] && colCands[c].length >= 2 && colCands[c].length <= 4) {
      unitsToCheck.push({ type: 'col', id: c, label: `${c + 1}. sütun`, cells: colCands[c] });
    }
  }

  for (const unit of unitsToCheck) {
    const unitSet = new Set(unit.cells);
    const elim = [];

    for (const cand of allCands) {
      if (unitSet.has(cand)) continue;
      const cr = (cand / n) | 0;
      const cc = cand - cr * n;
      let touchesAll = true;
      for (let i = 0; i < unit.cells.length; i++) {
        const ur = (unit.cells[i] / n) | 0;
        const uc = unit.cells[i] - ur * n;
        if (Math.abs(cr - ur) > 1 || Math.abs(cc - uc) > 1) {
          touchesAll = false;
          break;
        }
      }
      if (touchesAll) elim.push(cand);
    }

    if (elim.length > 0) {
      return makeHint(t0, {
        level: 4,
        ruleName: 'Ortak Komşu Elemesi',
        action: 'mark',
        targets: elim,
        highlightUnits: {
          rows: unit.type === 'row' ? [unit.id] : [],
          cols: unit.type === 'col' ? [unit.id] : [],
          regions: unit.type === 'region' ? [unit.id] : [],
          focusCells: unit.cells,
        },
        explanation: `${unit.label} için kalan tüm olası kedi konumları işaretli ${elim.length} kareye doğrudan (yatay/dikey/çapraz) komşu. Kedi hangisine yerleşirse yerleşsin temas edeceği için bu ${elim.length} kare kesinlikle X olmalıdır.`,
      });
    }
  }

  // =========================================================================
  // SEVİYE 5: Alt Küme Daraltma (k = 2, 3 Bölge–Çizgi Kümeleri)
  // =========================================================================
  const openRegs = [];
  const regRowBits = new Uint16Array(n);
  const regColBits = new Uint16Array(n);
  for (let g = 0; g < n; g++) {
    if (regHasCat[g] || regCands[g].length === 0) continue;
    openRegs.push(g);
    let rb = 0;
    let cb = 0;
    for (const idx of regCands[g]) {
      const r = (idx / n) | 0;
      const c = idx - r * n;
      rb |= 1 << r;
      cb |= 1 << c;
    }
    regRowBits[g] = rb;
    regColBits[g] = cb;
  }

  // 5a & 5b: k=2 ve k=3 bölge kümeleri satır/sütun ekseninde daralıyor mu?
  for (const k of [2, 3]) {
    if (openRegs.length <= k) continue;
    const subsetResult = findRegionLineSubset(n, regions, openRegs, regRowBits, regColBits, rowCands, colCands, k);
    if (subsetResult) {
      return makeHint(t0, subsetResult);
    }
  }

  // =========================================================================
  // SEVİYE 6: Tek Adımlı Çelişki Kanıtı (1-Step Forcing / Reductio ad Absurdum)
  // =========================================================================
  const fixedCats = new Int8Array(n);
  fixedCats.fill(-1);
  for (const cat of catCoords) fixedCats[cat.r] = cat.c;

  // En dar birimlerin adaylarını öne alarak en anlaşılır çelişkiyi bul
  const orderedCands = [...allCands].sort((a, b) => {
    const scoreA = Math.min(rowCands[(a / n) | 0].length, colCands[a % n].length, regCands[regions[a]].length);
    const scoreB = Math.min(rowCands[(b / n) | 0].length, colCands[b % n].length, regCands[regions[b]].length);
    return scoreA - scoreB;
  });

  const oneStepResult = findOneStepContradiction(n, regions, candRowMask, rowHasCat, colHasCat, regHasCat, orderedCands);
  if (oneStepResult) {
    return makeHint(t0, oneStepResult);
  }

  // Mevcut tahtanın hâlâ çözülebilir olup olmadığını kontrol et (oyuncu daha önce yanlış X/kedi koymuş olabilir)
  const checkRes = solvePuzzle(n, regions, {
    limit: 1,
    maxNodes: 40000,
    initialRowMasks: buildSolverRowMasks(n, board, candRowMask, fixedCats),
    fixedCats,
  });

  if (!checkRes.hitNodeLimit && checkRes.solutions.length === 0) {
    return makeHint(t0, {
      level: 0,
      ruleName: 'Çözümsüz Durum Tespiti',
      action: 'fix',
      targets: [],
      highlightUnits: { rows: [], cols: [], regions: [], focusCells: [] },
      explanation: 'Mevcut kedi ve X işaretleriyle geçerli bir çözüme ulaşmak mümkün görünmüyor. Son hamlelerinden birinde yanlış yerleştirilmiş bir kedi veya X olabilir; Geri Al (Undo) ile kontrol et.',
    });
  }

  // Çok derin 14×14 tahtalarda nadir 2-adımlı zorunlu çelişki kanıtı (gizli çözüme bakmadan!)
  for (const cand of orderedCands) {
    const r = (cand / n) | 0;
    const c = cand - r * n;
    const testFixed = Int8Array.from(fixedCats);
    testFixed[r] = c;
    const testRes = solvePuzzle(n, regions, {
      limit: 1,
      maxNodes: 25000,
      initialRowMasks: buildSolverRowMasks(n, board, candRowMask, testFixed),
      fixedCats: testFixed,
    });
    if (!testRes.hitNodeLimit && testRes.solutions.length === 0) {
      return makeHint(t0, {
        level: 6,
        ruleName: 'İleri Zincir Çelişki Kanıtı',
        action: 'mark',
        targets: [cand],
        highlightUnits: { rows: [r], cols: [c], regions: [regions[cand]], focusCells: [cand] },
        explanation: `Derin Çelişki Kanıtı: ${fmtCell(n, cand)} karesine kedi yerleştirildiğinde tahtanın geri kalanında hiçbir geçerli tamamlanma kalmıyor. Dolayısıyla bu kare kesinlikle X olmalıdır.`,
      });
    }
  }

  return makeHint(t0, {
    level: 6,
    ruleName: 'İpucu Bulunamadı',
    action: 'fix',
    targets: [],
    highlightUnits: { rows: [], cols: [], regions: [], focusCells: [] },
    explanation: 'Bu konumda tek adımlı çıkarım üretilemedi; son hamlelerini gözden geçirebilirsin.',
  });
}

function buildSolverRowMasks(n, board, candRowMask, fixedCats) {
  const masks = new Uint16Array(n);
  for (let r = 0; r < n; r++) {
    if (fixedCats[r] >= 0) {
      masks[r] = 1 << fixedCats[r];
    } else {
      masks[r] = candRowMask[r];
    }
  }
  return masks;
}

/**
 * Seviye 5 yardımcısı: k adet bölgenin yalnızca k satıra veya k sütuna sıkışmasını arar.
 */
function findRegionLineSubset(n, regions, openRegs, regRowBits, regColBits, rowCands, colCands, k) {
  const m = openRegs.length;
  const chosen = new Array(k);

  function searchAxis(axis) {
    const bitsArr = axis === 'row' ? regRowBits : regColBits;
    const lineCands = axis === 'row' ? rowCands : colCands;

    function rec(startIdx, depth, unionMask) {
      if (popcount16(unionMask) > k) return null;

      if (depth === k) {
        if (popcount16(unionMask) !== k) return null;
        const chosenSet = new Set(chosen);
        const lines = [];
        const elim = [];
        let b = unionMask;
        while (b) {
          const lb = b & -b;
          b ^= lb;
          const lineIdx = ctz16(lb);
          lines.push(lineIdx);
          for (const cell of lineCands[lineIdx]) {
            if (!chosenSet.has(regions[cell])) {
              elim.push(cell);
            }
          }
        }
        if (elim.length > 0) {
          const regNames = chosen.map((g) => fmtRegion(g)).join(', ');
          const lineNames = lines.map((x) => `${x + 1}.`).join(', ');
          const axisLabel = axis === 'row' ? 'satırlara' : 'sütunlara';
          const axisSingle = axis === 'row' ? 'satır' : 'sütun';
          return {
            level: 5,
            ruleName: `${k}'li Alt Küme Daraltma (${axis === 'row' ? 'Satır' : 'Sütun'})`,
            action: 'mark',
            targets: elim,
            highlightUnits: {
              rows: axis === 'row' ? lines : [],
              cols: axis === 'col' ? lines : [],
              regions: [...chosen],
              focusCells: [],
            },
            explanation: `${regNames} bölgelerinin tüm adayları yalnızca ${lineNames} ${axisLabel} sıkışmış durumda. Bu ${k} kedi o ${k} ${axisSingle}ı dolduracağından, ilgili ${axisLabel} düşen diğer bölgelerin ${elim.length} karesi kesinlikle X olmalıdır.`,
          };
        }
        return null;
      }

      for (let i = startIdx; i <= m - (k - depth); i++) {
        const g = openRegs[i];
        if (popcount16(bitsArr[g]) > k) continue;
        chosen[depth] = g;
        const found = rec(i + 1, depth + 1, unionMask | bitsArr[g]);
        if (found) return found;
      }
      return null;
    }

    return rec(0, 0, 0);
  }

  return searchAxis('row') || searchAxis('col');
}

/**
 * Seviye 6 yardımcısı: Tek bir aday kareye geçici kedi koyup yalnızca Seviye 1-2
 * zorunlu yayılımıyla çelişki (boş satır/sütun/bölge) yakalayan saf mantık testi.
 */
function findOneStepContradiction(n, regions, baseRowMask, rowHasCat, colHasCat, regHasCat, orderedCands) {
  const fullMask = (1 << n) - 1;
  const regionRowMask = new Uint16Array(n * n);
  const regionRows = new Uint16Array(n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const g = regions[r * n + c];
      regionRowMask[g * n + r] |= 1 << c;
      regionRows[g] |= 1 << r;
    }
  }

  let baseRowDone = 0;
  let baseColDone = 0;
  let baseRegDone = 0;
  for (let i = 0; i < n; i++) {
    if (rowHasCat[i]) baseRowDone |= 1 << i;
    if (colHasCat[i]) baseColDone |= 1 << i;
    if (regHasCat[i]) baseRegDone |= 1 << i;
  }

  const rowMask = new Uint16Array(n);
  const placedCol = new Int8Array(n);
  const qRow = new Int8Array(n * 4);
  const qCol = new Int8Array(n * 4);

  for (const cand of orderedCands) {
    const startR = (cand / n) | 0;
    const startC = cand - startR * n;

    for (let r = 0; r < n; r++) rowMask[r] = baseRowMask[r];
    placedCol.fill(-1);
    let rowDone = baseRowDone;
    let colDone = baseColDone;
    let regDone = baseRegDone;
    let qHead = 0;
    let qTail = 0;
    qRow[qTail] = startR;
    qCol[qTail] = startC;
    qTail++;

    let contradiction = null;

    while (!contradiction) {
      while (qHead < qTail) {
        const r = qRow[qHead];
        const c = qCol[qHead];
        qHead++;
        const rBit = 1 << r;
        const cBit = 1 << c;
        const g = regions[r * n + c];
        const gBit = 1 << g;

        if (rowDone & rBit) {
          if (placedCol[r] === c) continue;
          contradiction = { type: 'row', id: r, label: `${r + 1}. satır` };
          break;
        }
        if ((colDone & cBit) || (regDone & gBit) || (rowMask[r] & cBit) === 0) {
          contradiction = { type: 'region', id: g, label: fmtRegion(g) };
          break;
        }

        placedCol[r] = c;
        rowDone |= rBit;
        colDone |= cBit;
        regDone |= gBit;
        rowMask[r] = 0;

        const clearCol = ~cBit & fullMask;
        for (let rr = 0; rr < n; rr++) rowMask[rr] &= clearCol;

        let adj = cBit;
        if (c > 0) adj |= 1 << (c - 1);
        if (c + 1 < n) adj |= 1 << (c + 1);
        const clearAdj = ~adj & fullMask;
        if (r > 0) rowMask[r - 1] &= clearAdj;
        if (r + 1 < n) rowMask[r + 1] &= clearAdj;

        let gRows = regionRows[g] & ~rowDone;
        while (gRows) {
          const rb = gRows & -gRows;
          gRows ^= rb;
          const rr = ctz16(rb);
          rowMask[rr] &= ~regionRowMask[g * n + rr];
        }
      }

      if (contradiction || rowDone === fullMask) break;

      // Satır ve sütun taraması
      let seenOnce = 0;
      let seenTwice = 0;
      let openRows = fullMask & ~rowDone;
      while (openRows) {
        const rb = openRows & -openRows;
        openRows ^= rb;
        const rr = ctz16(rb);
        const m = rowMask[rr];
        if (m === 0) {
          contradiction = { type: 'row', id: rr, label: `${rr + 1}. satır` };
          break;
        }
        if ((m & (m - 1)) === 0) {
          qRow[qTail] = rr;
          qCol[qTail] = ctz16(m);
          qTail++;
        }
        seenTwice |= seenOnce & m;
        seenOnce |= m;
      }
      if (contradiction) break;

      const activeCols = fullMask & ~colDone;
      const deadCols = activeCols & ~seenOnce;
      if (deadCols !== 0) {
        const cc = ctz16(deadCols);
        contradiction = { type: 'col', id: cc, label: `${cc + 1}. sütun` };
        break;
      }

      let uniqueCols = activeCols & ~seenTwice;
      while (uniqueCols) {
        const cb = uniqueCols & -uniqueCols;
        uniqueCols ^= cb;
        const cc = ctz16(cb);
        for (let rr = 0; rr < n; rr++) {
          if (rowMask[rr] & cb) {
            qRow[qTail] = rr;
            qCol[qTail] = cc;
            qTail++;
            break;
          }
        }
      }

      // Bölge taraması
      let openRegs = fullMask & ~regDone;
      while (openRegs) {
        const gb = openRegs & -openRegs;
        openRegs ^= gb;
        const gg = ctz16(gb);
        let rBits = regionRows[gg] & ~rowDone;
        let cnt = 0;
        let sR = -1;
        let sC = -1;
        while (rBits) {
          const rb = rBits & -rBits;
          rBits ^= rb;
          const rr = ctz16(rb);
          const m = rowMask[rr] & regionRowMask[gg * n + rr];
          if (m !== 0) {
            if ((m & (m - 1)) !== 0) {
              cnt = 2;
              break;
            }
            cnt++;
            if (cnt > 1) break;
            sR = rr;
            sC = ctz16(m);
          }
        }
        if (cnt === 0) {
          contradiction = { type: 'region', id: gg, label: fmtRegion(gg) };
          break;
        }
        if (cnt === 1) {
          qRow[qTail] = sR;
          qCol[qTail] = sC;
          qTail++;
        }
      }

      if (qHead === qTail) break;
    }

    if (contradiction) {
      return {
        level: 6,
        ruleName: 'Tek Adımlı Çelişki Kanıtı',
        action: 'mark',
        targets: [cand],
        highlightUnits: {
          rows: contradiction.type === 'row' ? [contradiction.id] : [],
          cols: contradiction.type === 'col' ? [contradiction.id] : [],
          regions: contradiction.type === 'region' ? [contradiction.id] : [],
          focusCells: [cand],
        },
        explanation: `Varsayım Kanıtı: ${fmtCell(n, cand)} karesine kedi yerleştirildiğinde, zorunlu elemeler ${contradiction.label} için hiç geçerli kare bırakmıyor. Bu nedenle bu kare kesinlikle X olmalıdır.`,
      };
    }
  }

  return null;
}
