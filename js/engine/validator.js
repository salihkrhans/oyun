// Anlık kural ihlali ve çözüm tamamlama doğrulayıcısı (O(N^2) / < 1 ms)

import { CELL_CAT } from '../config.js';

/**
 * Tahtadaki tüm kural ihlallerini (aynı satır, sütun, bölge veya 8-komşu kediler) tespit eder.
 *
 * @param {number} n Tahta boyutu
 * @param {Uint8Array} regions Bölge haritası
 * @param {Uint8Array} board Hücre durumları (CELL_EMPTY, CELL_MARK, CELL_CAT)
 * @returns {{
 *   catCount: number,
 *   conflictRows: Set<number>,
 *   conflictCols: Set<number>,
 *   conflictRegions: Set<number>,
 *   conflictCells: Set<number>,
 *   adjacentPairs: Array<[number, number]>,
 *   isValid: boolean,
 *   isSolved: boolean
 * }}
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

  const isValid = conflictCells.size === 0;
  const isSolved = isValid && allCats.length === n;

  return {
    catCount: allCats.length,
    conflictRows,
    conflictCols,
    conflictRegions,
    conflictCells,
    adjacentPairs,
    isValid,
    isSolved,
  };
}
