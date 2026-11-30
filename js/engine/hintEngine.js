// 7 Katmanlı İnsan Mantığı Çıkarım (Akıllı İpucu) Motoru (8×8 Gizli Kedi Modu)
// Gizli çözüme bakmadan yalnızca mevcut tahta durumundan mantıksal çıkarım üretir;
// yalnızca oyuncunun hatalı bir güvenli X yüzünden tahtayı çözümsüz bırakması hâlinde
// gizli kediyi ifşa etmeden (spoiler vermeden) ilgili hatalı X'i kaldırmayı önerir.

import { CELL_EMPTY, CELL_MARK, CELL_CAT, getRegionName } from '../config.js';
import { validateBoard } from './validator.js';
import { popcount16, ctz16, solvePuzzle } from './solver.js';

function fmtCell(n, idx) {
  const r = ((idx / n) | 0) + 1;
  const c = (idx % n) + 1;
  return `${r}. satır, ${c}. sütun`;
}

function fmtCoord(n, idx) {
  const r = ((idx / n) | 0) + 1;
  const c = (idx % n) + 1;
  return `(${r},${c})`;
}

function fmtRegion(g) {
  return `${getRegionName(g)} bölge`;
}

function fmtRegionList(regionIds) {
  const names = regionIds.map((g) => getRegionName(g));
  if (names.length === 1) return `${names[0]} bölgesinin`;
  if (names.length === 2) return `${names[0]} ve ${names[1]} bölgelerinin`;
  const last = names[names.length - 1];
  return `${names.slice(0, -1).join(', ')} ve ${last} bölgelerinin`;
}

function makeHint(t0, payload) {
  return {
    ...payload,
    computeMs: performance.now() - t0,
  };
}

/**
 * Oyuncunun yanlışlıkla gerçek bir kedi karesine koyduğu güvenli X'i tespit eder.
 * Gizli kediyi doğrudan açmak (spoiler) yerine yalnızca hatalı X işaretini kaldırmayı önerir.
 */
function buildWrongMarkRecoveryHint(n, regions, board, solution, validation, t0) {
  if (!solution || solution.length !== n) return null;

  const primaryDeadlock = validation.deadlockUnits.length > 0 ? validation.deadlockUnits[0] : null;
  const wrongMarks = [];

  for (let r = 0; r < n; r++) {
    const c = solution[r];
    const idx = r * n + c;
    if (board[idx] === CELL_MARK) {
      wrongMarks.push({ r, c, g: regions[idx], idx });
    }
  }

  if (wrongMarks.length === 0) return null;

  if (primaryDeadlock) {
    wrongMarks.sort((a, b) => {
      const inA =
        (primaryDeadlock.type === 'row' && a.r === primaryDeadlock.id) ||
        (primaryDeadlock.type === 'col' && a.c === primaryDeadlock.id) ||
        (primaryDeadlock.type === 'region' && a.g === primaryDeadlock.id)
          ? 1
          : 0;
      const inB =
        (primaryDeadlock.type === 'row' && b.r === primaryDeadlock.id) ||
        (primaryDeadlock.type === 'col' && b.c === primaryDeadlock.id) ||
        (primaryDeadlock.type === 'region' && b.g === primaryDeadlock.id)
          ? 1
          : 0;
      return inB - inA;
    });
  }

  const wm = wrongMarks[0];
  const explanation = primaryDeadlock
    ? `${fmtCoord(n, wm.idx)} karesindeki güvenli X işareti ${primaryDeadlock.label} için geçerli kare bırakmıyor; bu karedeki X işaretini kaldırmalısın.`
    : `${fmtCoord(n, wm.idx)} karesindeki güvenli X işareti tahtayı çözümsüz bırakıyor; bu karedeki X işaretini kaldırmalısın.`;

  return makeHint(t0, {
    level: 0,
    ruleName: 'Hatalı X Düzeltmesi',
    action: 'clear-mark',
    targets: [wm.idx],
    highlightUnits: {
      rows: primaryDeadlock && primaryDeadlock.type === 'row' ? [primaryDeadlock.id] : [],
      cols: primaryDeadlock && primaryDeadlock.type === 'col' ? [primaryDeadlock.id] : [],
      regions: primaryDeadlock && primaryDeadlock.type === 'region' ? [primaryDeadlock.id] : [],
      focusCells: [wm.idx],
    },
    explanation,
  });
}

/**
 * Mevcut 8×8 tahta için katmanlı insan mantığıyla bir sonraki kesin hamleyi bulur.
 */
export function computeSmartHint(n, regions, board, solution = null) {
  const t0 = performance.now();
  const validation = validateBoard(n, regions, board);

  // =========================================================================
  // SEVİYE 0: Tamamlanma ve çıkmaz (kilitli birim) kontrolü
  // =========================================================================
  if (validation.isSolved) {
    return makeHint(t0, {
      level: 0,
      ruleName: 'Bulmaca Tamamlandı',
      action: 'complete',
      targets: [],
      highlightUnits: { rows: [], cols: [], regions: [], focusCells: [] },
      explanation: 'Tebrikler! 8 gizli kedinin tamamı kurallara uygun şekilde bulundu.',
    });
  }

  if (validation.hasDeadlock) {
    const recovery = buildWrongMarkRecoveryHint(n, regions, board, solution, validation, t0);
    if (recovery) return recovery;

    const u = validation.deadlockUnits[0];
    return makeHint(t0, {
      level: 0,
      ruleName: 'Çıkmaz Tespiti',
      action: 'fix',
      targets: [],
      highlightUnits: {
        rows: u.type === 'row' ? [u.id] : [],
        cols: u.type === 'col' ? [u.id] : [],
        regions: u.type === 'region' ? [u.id] : [],
        focusCells: [],
      },
      explanation: `${u.label} için geçerli boş kare kalmadı! Önceki güvenli X işaretlerini gözden geçirmelisin.`,
    });
  }

  // Açılmış kedileri ve tamamlanan birimleri topla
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

  // Aday haritasını oluştur (tüm boş ve açık kedilerce bloke edilmemiş kareler)
  const candRowMask = new Uint16Array(n);
  const rowCands = Array.from({ length: n }, () => []);
  const colCands = Array.from({ length: n }, () => []);
  const regCands = Array.from({ length: n }, () => []);
  const allCands = [];
  let hasManualMarks = false;

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const idx = r * n + c;
      if (board[idx] === CELL_MARK) hasManualMarks = true;
      if (rowHasCat[r] || colHasCat[c]) continue;
      const g = regions[idx];
      if (regHasCat[g]) continue;
      if (validation.blockedByCat[idx]) continue;
      if (board[idx] !== CELL_EMPTY) continue;

      candRowMask[r] |= 1 << c;
      rowCands[r].push(idx);
      colCands[c].push(idx);
      regCands[g].push(idx);
      allCands.push(idx);
    }
  }

  // Oyuncunun koyduğu bir güvenli X tahtayı çözümsüz bıraktıysa,
  // yanıltıcı çıkarım üretmeden önce hatalı X'i kaldırmayı öner (spoiler vermeden!)
  if (hasManualMarks) {
    const preFixedCats = new Int8Array(n);
    preFixedCats.fill(-1);
    for (const cat of catCoords) preFixedCats[cat.r] = cat.c;
    const preCheck = solvePuzzle(n, regions, {
      limit: 1,
      maxNodes: 25000,
      initialRowMasks: buildSolverRowMasks(n, candRowMask, preFixedCats),
      fixedCats: preFixedCats,
    });
    if (!preCheck.hitNodeLimit && preCheck.solutions.length === 0) {
      const recovery = buildWrongMarkRecoveryHint(n, regions, board, solution, validation, t0);
      if (recovery) return recovery;
    }
  }

  // =========================================================================
  // SEVİYE 1: Temel Eleme (Bulunan kedilerin satır/sütun/bölge/8-komşuları)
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
        explanation: `${fmtRegion(g)} içinde gizli kedi bulunabilecek yalnızca tek bir geçerli kare kaldı: ${fmtCell(n, target)}. Gizli kedi kesinlikle bu karededir.`,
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
        explanation: `${r + 1}. satırda gizli kedi bulunabilecek yalnızca tek bir geçerli kare kaldı: ${fmtCell(n, target)}. Gizli kedi kesinlikle bu karededir.`,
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
        explanation: `${c + 1}. sütunda gizli kedi bulunabilecek yalnızca tek bir geçerli kare kaldı: ${fmtCell(n, target)}. Gizli kedi kesinlikle bu karededir.`,
      });
    }
  }

  // =========================================================================
  // SEVİYE 3: Çizgi–Bölge Kesişimi (Pointing & Claiming)
  // =========================================================================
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
        explanation: `${unit.label} için kalan tüm olası kedi konumları işaretli ${elim.length} kareye doğrudan (yatay/dikey/çapraz) komşu. Kedi hangisinde olursa olsun temas edeceği için bu ${elim.length} kare kesinlikle X olmalıdır.`,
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

  const orderedCands = [...allCands].sort((a, b) => {
    const scoreA = Math.min(rowCands[(a / n) | 0].length, colCands[a % n].length, regCands[regions[a]].length);
    const scoreB = Math.min(rowCands[(b / n) | 0].length, colCands[b % n].length, regCands[regions[b]].length);
    return scoreA - scoreB;
  });

  const oneStepResult = findOneStepContradiction(n, regions, candRowMask, rowHasCat, colHasCat, regHasCat, orderedCands);
  if (oneStepResult) {
    return makeHint(t0, oneStepResult);
  }

  // Nadir 2-adımlı zorunlu çelişki kanıtı (gizli çözüme bakmadan)
  for (const cand of orderedCands) {
    const r = (cand / n) | 0;
    const c = cand - r * n;
    const testFixed = Int8Array.from(fixedCats);
    testFixed[r] = c;
    const testRes = solvePuzzle(n, regions, {
      limit: 1,
      maxNodes: 25000,
      initialRowMasks: buildSolverRowMasks(n, candRowMask, testFixed),
      fixedCats: testFixed,
    });
    if (!testRes.hitNodeLimit && testRes.solutions.length === 0) {
      return makeHint(t0, {
        level: 6,
        ruleName: 'İleri Zincir Çelişki Kanıtı',
        action: 'mark',
        targets: [cand],
        highlightUnits: { rows: [r], cols: [c], regions: [regions[cand]], focusCells: [cand] },
        explanation: `Derin Çelişki Kanıtı: ${fmtCell(n, cand)} karesinde kedi olduğu varsayıldığında tahtanın geri kalanında hiçbir geçerli tamamlanma kalmıyor. Dolayısıyla bu kare kesinlikle X olmalıdır.`,
      });
    }
  }

  return makeHint(t0, {
    level: 6,
    ruleName: 'İpucu Bulunamadı',
    action: 'fix',
    targets: [],
    highlightUnits: { rows: [], cols: [], regions: [], focusCells: [] },
    explanation: 'Bu konumda tek adımlı çıkarım üretilemedi; son güvenli X işaretlerini gözden geçirebilirsin.',
  });
}

function buildSolverRowMasks(n, candRowMask, fixedCats) {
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
          const regPhrase = fmtRegionList(chosen);
          const lineNames = lines.map((x) => `${x + 1}.`).join(', ');
          const axisLabel = axis === 'row' ? 'satırlara' : 'sütunlara';
          const axisAccusative = axis === 'row' ? 'satırı' : 'sütunu';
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
            explanation: `${regPhrase} tüm adayları yalnızca ${lineNames} ${axisLabel} sıkışmış durumda. Bu ${k} kedi o ${k} ${axisAccusative} dolduracağından, ilgili ${axisLabel} düşen diğer bölgelerin ${elim.length} karesi kesinlikle X olmalıdır.`,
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
        explanation: `Varsayım Kanıtı: ${fmtCell(n, cand)} karesinde kedi olduğu varsayıldığında, zorunlu elemeler ${contradiction.label} için hiç geçerli kare bırakmıyor. Bu nedenle bu kare kesinlikle X olmalıdır.`,
      };
    }
  }

  return null;
}
