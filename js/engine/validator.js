// Anlık kural ihlali, çıkmaz (kilitli birim) ve tamamlanan birim doğrulayıcısı

import { CELL_EMPTY, CELL_CAT, getRegionName } from '../config.js';

/**
 * Mevcut kedilerin bloke ettiği (aynı satır, sütun, bölge veya 8-komşu) kare maskesini üretir.
 *
 * @param {number} n Tahta boyutu
 * @param {Uint8Array} regions Bölge haritası
 * @param {Uint8Array} board Hücre durumları
 * @returns {Uint8Array} blocked[idx] = 1 ise bir kedi tarafından bloke edilmiştir
 */
export function computeCatBlockedMask(n, regions, board) {
  const total = n * n;
  const blocked = new Uint8Array(total);
  const rowHasCat = new Uint8Array(n);
  const colHasCat = new Uint8Array(n);
  const regHasCat = new Uint8Array(n);
  const cats = [];

  for (let r = 0; r < n; r++) {
    const off = r * n;
    for (let c = 0; c < n; c++) {
      const idx = off + c;
      if (board[idx] === CELL_CAT) {
        rowHasCat[r] = 1;
        colHasCat[c] = 1;
        regHasCat[regions[idx]] = 1;
        cats.push({ r, c });
      }
    }
  }

  for (let r = 0; r < n; r++) {
    const off = r * n;
    for (let c = 0; c < n; c++) {
      const idx = off + c;
      if (board[idx] === CELL_CAT) continue;
      if (rowHasCat[r] || colHasCat[c] || regHasCat[regions[idx]]) {
        blocked[idx] = 1;
      }
    }
  }

  for (const cat of cats) {
    for (let dr = -1; dr <= 1; dr++) {
      const nr = cat.r + dr;
      if (nr < 0 || nr >= n) continue;
      for (let dc = -1; dc <= 1; dc++) {
        const nc = cat.c + dc;
        if (nc < 0 || nc >= n) continue;
        if (dr === 0 && dc === 0) continue;
        const ni = nr * n + nc;
        if (board[ni] !== CELL_CAT) {
          blocked[ni] = 1;
        }
      }
    }
  }

  return blocked;
}

/**
 * Tahtadaki tüm kural ihlallerini, tamamlanan satır/sütun/bölgeleri ve
 * kedi konulabilecek 0 geçerli kare kalan kilitlenmiş (çıkmaz) birimleri tespit eder.
 */
export function validateBoard(n, regions, board) {
  const rowCats = Array.from({ length: n }, () => []);
  const colCats = Array.from({ length: n }, () => []);
  const regCats = Array.from({ length: n }, () => []);
  const allCats = [];

  for (let r = 0; r < n; r++) {
    const off = r * n;
    for (let c = 0; c < n; c++) {
      const idx = off + c;
      if (board[idx] === CELL_CAT) {
        const g = regions[idx];
        rowCats[r].push(idx);
        colCats[c].push(idx);
        regCats[g].push(idx);
        allCats.push(idx);
      }
    }
  }

  const conflictRows = new Set();
  const conflictCols = new Set();
  const conflictRegions = new Set();
  const conflictCells = new Set();
  const adjacentPairs = [];

  for (let i = 0; i < n; i++) {
    if (rowCats[i].length > 1) {
      conflictRows.add(i);
      for (const idx of rowCats[i]) conflictCells.add(idx);
    }
    if (colCats[i].length > 1) {
      conflictCols.add(i);
      for (const idx of colCats[i]) conflictCells.add(idx);
    }
    if (regCats[i].length > 1) {
      conflictRegions.add(i);
      for (const idx of regCats[i]) conflictCells.add(idx);
    }
  }

  // 8-komşu temas kontrolü
  for (let i = 0; i < allCats.length; i++) {
    const idxA = allCats[i];
    const rA = (idxA / n) | 0;
    const cA = idxA - rA * n;
    for (let j = i + 1; j < allCats.length; j++) {
      const idxB = allCats[j];
      const rB = (idxB / n) | 0;
      const cB = idxB - rB * n;
      if (Math.abs(rA - rB) <= 1 && Math.abs(cA - cB) <= 1) {
        conflictCells.add(idxA);
        conflictCells.add(idxB);
        adjacentPairs.push([idxA, idxB]);
      }
    }
  }

  // Kurala uygun tamamlanmış birimler (tam 1 kedi ve çakışmasız)
  const completedRows = new Set();
  const completedCols = new Set();
  const completedRegions = new Set();

  for (let i = 0; i < n; i++) {
    if (rowCats[i].length === 1 && !conflictCells.has(rowCats[i][0])) {
      completedRows.add(i);
    }
    if (colCats[i].length === 1 && !conflictCells.has(colCats[i][0])) {
      completedCols.add(i);
    }
    if (regCats[i].length === 1 && !conflictCells.has(regCats[i][0])) {
      completedRegions.add(i);
    }
  }

  // Kilitlenmiş (Çıkmaz) birim tespiti:
  // Kedi yerleştirilmemiş bir satır/sütun/bölgede kedi konulabilecek 0 geçerli kare kaldıysa!
  const blockedByCat = computeCatBlockedMask(n, regions, board);
  const rowLegal = new Int16Array(n);
  const colLegal = new Int16Array(n);
  const regLegal = new Int16Array(n);
  const rowOpen = new Int16Array(n);
  const colOpen = new Int16Array(n);
  const regOpen = new Int16Array(n);

  for (let r = 0; r < n; r++) {
    const off = r * n;
    for (let c = 0; c < n; c++) {
      const idx = off + c;
      if (board[idx] === CELL_CAT || blockedByCat[idx]) continue;
      const g = regions[idx];
      rowLegal[r]++;
      colLegal[c]++;
      regLegal[g]++;
      if (board[idx] === CELL_EMPTY) {
        rowOpen[r]++;
        colOpen[c]++;
        regOpen[g]++;
      }
    }
  }

  const deadlockRegions = new Set();
  const deadlockRows = new Set();
  const deadlockCols = new Set();
  const deadlockUnits = [];

  // Önce kilitlenen renkli bölgeler (oyuncu gözünde en net çıkmaz)
  for (let g = 0; g < n; g++) {
    if (regCats[g].length === 0 && regOpen[g] === 0) {
      deadlockRegions.add(g);
      deadlockUnits.push({
        type: 'region',
        id: g,
        label: `${getRegionName(g)} bölge`,
        blockedByCatsOnly: regLegal[g] === 0,
      });
    }
  }

  for (let r = 0; r < n; r++) {
    if (rowCats[r].length === 0 && rowOpen[r] === 0) {
      deadlockRows.add(r);
      deadlockUnits.push({
        type: 'row',
        id: r,
        label: `${r + 1}. satır`,
        blockedByCatsOnly: rowLegal[r] === 0,
      });
    }
  }

  for (let c = 0; c < n; c++) {
    if (colCats[c].length === 0 && colOpen[c] === 0) {
      deadlockCols.add(c);
      deadlockUnits.push({
        type: 'col',
        id: c,
        label: `${c + 1}. sütun`,
        blockedByCatsOnly: colLegal[c] === 0,
      });
    }
  }

  const isValid = conflictCells.size === 0;
  const hasDeadlock = deadlockUnits.length > 0;
  const isSolved = isValid && allCats.length === n;

  return {
    catCount: allCats.length,
    conflictRows,
    conflictCols,
    conflictRegions,
    conflictCells,
    adjacentPairs,
    completedRows,
    completedCols,
    completedRegions,
    deadlockRegions,
    deadlockRows,
    deadlockCols,
    deadlockUnits,
    blockedByCat,
    isValid,
    hasDeadlock,
    isSolved,
  };
}
