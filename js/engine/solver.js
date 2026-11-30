// Bitmask tabanlı MRV + Constraint Propagation Exact Cover Çözücüsü
// Kısıtlar:
//  - Birincil (3N): Her satır, her sütun ve her renkli bölgede tam 1 kedi
//  - İkincil ((N-1)^2): Her 2×2 alt karede en fazla 1 kedi (8-komşu temas yasağı)

const POP8 = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  POP8[i] = (i & 1) + POP8[i >> 1];
}

export function popcount16(x) {
  return POP8[x & 0xff] + POP8[(x >>> 8) & 0xff];
}

export function ctz16(x) {
  return 31 - Math.clz32(x & -x);
}

/**
 * Bölge kısıtı olmadan 8-komşusuz geçerli bir N-kedi dizilimi üretir.
 * @param {number} n Tahta boyutu (6..14)
 * @param {{ nextInt: (max: number) => number, shuffle: <T>(a: T[]) => T[] }} rng
 * @returns {Int8Array} placement[row] = col
 */
export function generateValidCatPlacement(n, rng) {
  const fullMask = (1 << n) - 1;
  const placement = new Int8Array(n);
  const colsOrder = new Array(n);

  function backtrack(row, usedCols, prevCol) {
    if (row === n) return true;

    let avail = fullMask & ~usedCols;
    if (prevCol >= 0) {
      let adj = 1 << prevCol;
      if (prevCol > 0) adj |= 1 << (prevCol - 1);
      if (prevCol + 1 < n) adj |= 1 << (prevCol + 1);
      avail &= ~adj;
    }

    if (avail === 0) return false;

    let count = 0;
    let bits = avail;
    while (bits) {
      const b = bits & -bits;
      bits ^= b;
      colsOrder[count++] = ctz16(b);
    }

    // Rastgele permütasyon (Fisher-Yates sadece geçerli adaylar üzerinde)
    for (let i = count - 1; i > 0; i--) {
      const j = rng.nextInt(i + 1);
      const tmp = colsOrder[i];
      colsOrder[i] = colsOrder[j];
      colsOrder[j] = tmp;
    }

    // MRV benzeri ileri kontrol: bir sonraki satırı tamamen tıkayan hamleleri ele
    for (let i = 0; i < count; i++) {
      const c = colsOrder[i];
      const nextUsed = usedCols | (1 << c);
      if (row + 1 < n) {
        let nextAdj = 1 << c;
        if (c > 0) nextAdj |= 1 << (c - 1);
        if (c + 1 < n) nextAdj |= 1 << (c + 1);
        if ((fullMask & ~nextUsed & ~nextAdj) === 0) continue;
      }
      placement[row] = c;
      if (backtrack(row + 1, nextUsed, c)) return true;
    }

    return false;
  }

  backtrack(0, 0, -1);
  return placement;
}

/**
 * Verilen bölge haritası (ve isteğe bağlı başlangıç kısıtları) için Exact Cover çözümü yapar.
 *
 * @param {number} n Tahta boyutu (<= 16)
 * @param {Uint8Array} regions regions[r * n + c] = bölge ID (0..n-1)
 * @param {object} [options]
 * @param {number} [options.limit=2] En fazla kaç çözüm aranacağı (tekillik kanıtı için 2)
 * @param {number} [options.maxNodes=200000] Güvenlik düğüm sınırı
 * @param {Uint16Array|null} [options.initialRowMasks=null] İsteğe bağlı hazır aday bitmaskeleri
 * @param {Int8Array|null} [options.fixedCats=null] İsteğe bağlı sabit kediler (fixedCats[r] = c veya -1)
 * @returns {{
 *   solutions: Int8Array[],
 *   nodesVisited: number,
 *   backtracks: number,
 *   hitNodeLimit: boolean,
 *   elapsedMs: number
 * }}
 */
export function solvePuzzle(n, regions, options = {}) {
  const t0 = performance.now();
  const limit = options.limit ?? 2;
  const maxNodes = options.maxNodes ?? 200000;
  const fullMask = (1 << n) - 1;

  // Bölge bitmaskelerini önceden hesapla
  const regionRowMask = new Uint16Array(n * n);
  const regionRows = new Uint16Array(n);
  for (let r = 0; r < n; r++) {
    const rowOff = r * n;
    for (let c = 0; c < n; c++) {
      const g = regions[rowOff + c];
      regionRowMask[g * n + r] |= 1 << c;
      regionRows[g] |= 1 << r;
    }
  }

  // Sıfır heap tahsisi için derinlik havuzları (0..n)
  const rowMaskPool = new Uint16Array((n + 1) * n);
  const placementPool = new Int8Array((n + 1) * n);

  // Kök durumu başlat
  if (options.initialRowMasks) {
    for (let r = 0; r < n; r++) {
      rowMaskPool[r] = options.initialRowMasks[r] & fullMask;
    }
  } else {
    rowMaskPool.fill(fullMask, 0, n);
  }
  placementPool.fill(-1, 0, n);

  // Zorunlu hamle kuyruğu (yerel tekrar kullanım)
  const qRow = new Int8Array(n * 4);
  const qCol = new Int8Array(n * 4);

  const solutions = [];
  let nodesVisited = 0;
  let backtracks = 0;
  let hitNodeLimit = false;

  /**
   * depth konumundaki state üzerinde (initR, initC) yerleşimini ve tüm zincirleme
   * Constraint Propagation (satır/sütun/bölge tekilleri) kurallarını uygular.
   * Başarılıysa güncellenmiş [rowDone, colDone, regDone] bitmaskelerini yazar,
   * çelişkide false döner.
   */
  const doneOut = new Int32Array(3);

  function propagate(depth, initR, initC, rowDone, colDone, regDone) {
    const base = depth * n;
    let qHead = 0;
    let qTail = 0;

    if (initR >= 0) {
      qRow[qTail] = initR;
      qCol[qTail] = initC;
      qTail++;
    }

    while (true) {
      // Kuyruktaki tüm zorunlu yerleşimleri işle
      while (qHead < qTail) {
        const r = qRow[qHead];
        const c = qCol[qHead];
        qHead++;

        const rBit = 1 << r;
        const cBit = 1 << c;
        const g = regions[r * n + c];
        const gBit = 1 << g;

        if (rowDone & rBit) {
          if (placementPool[base + r] === c) continue;
          return false;
        }
        if ((colDone & cBit) || (regDone & gBit)) return false;
        if ((rowMaskPool[base + r] & cBit) === 0) return false;

        // Yerleştir
        placementPool[base + r] = c;
        rowDone |= rBit;
        colDone |= cBit;
        regDone |= gBit;
        rowMaskPool[base + r] = 0;

        // Sütun elemesi
        const clearCol = ~cBit & fullMask;
        for (let rr = 0; rr < n; rr++) {
          rowMaskPool[base + rr] &= clearCol;
        }

        // 8-komşu elemesi (üst ve alt satırda c-1, c, c+1)
        let adj = cBit;
        if (c > 0) adj |= 1 << (c - 1);
        if (c + 1 < n) adj |= 1 << (c + 1);
        const clearAdj = ~adj & fullMask;
        if (r > 0) rowMaskPool[base + r - 1] &= clearAdj;
        if (r + 1 < n) rowMaskPool[base + r + 1] &= clearAdj;

        // Bölge elemesi (sadece g bölgesinin temas ettiği satırlarda)
        let gRows = regionRows[g] & ~rowDone;
        const gOff = g * n;
        while (gRows) {
          const rb = gRows & -gRows;
          gRows ^= rb;
          const rr = ctz16(rb);
          rowMaskPool[base + rr] &= ~regionRowMask[gOff + rr];
        }
      }

      if (rowDone === fullMask) {
        doneOut[0] = rowDone;
        doneOut[1] = colDone;
        doneOut[2] = regDone;
        return true;
      }

      // 1) Satır taraması + Sütun bitmask biriktirme (tek geçiş!)
      let seenOnce = 0;
      let seenTwice = 0;
      let openRows = fullMask & ~rowDone;
      while (openRows) {
        const rb = openRows & -openRows;
        openRows ^= rb;
        const rr = ctz16(rb);
        const m = rowMaskPool[base + rr];
        if (m === 0) return false;
        if ((m & (m - 1)) === 0) {
          qRow[qTail] = rr;
          qCol[qTail] = ctz16(m);
          qTail++;
        }
        seenTwice |= seenOnce & m;
        seenOnce |= m;
      }

      // 2) Sütun kontrolü (O(1) bitwise)
      const activeCols = fullMask & ~colDone;
      if ((activeCols & ~seenOnce) !== 0) return false;
      let uniqueCols = activeCols & ~seenTwice;
      while (uniqueCols) {
        const cb = uniqueCols & -uniqueCols;
        uniqueCols ^= cb;
        const cc = ctz16(cb);
        let rScan = fullMask & ~rowDone;
        while (rScan) {
          const rb = rScan & -rScan;
          rScan ^= rb;
          const rr = ctz16(rb);
          if (rowMaskPool[base + rr] & cb) {
            qRow[qTail] = rr;
            qCol[qTail] = cc;
            qTail++;
            break;
          }
        }
      }

      // 3) Bölge tekil ve boş kontrolü
      let openRegs = fullMask & ~regDone;
      while (openRegs) {
        const gb = openRegs & -openRegs;
        openRegs ^= gb;
        const gg = ctz16(gb);
        const gOff = gg * n;
        let rBits = regionRows[gg] & ~rowDone;
        let count = 0;
        let singleR = -1;
        let singleC = -1;

        while (rBits) {
          const rb = rBits & -rBits;
          rBits ^= rb;
          const rr = ctz16(rb);
          const m = rowMaskPool[base + rr] & regionRowMask[gOff + rr];
          if (m !== 0) {
            if ((m & (m - 1)) !== 0) {
              count = 2;
              break;
            }
            count++;
            if (count > 1) break;
            singleR = rr;
            singleC = ctz16(m);
          }
        }

        if (count === 0) return false;
        if (count === 1) {
          qRow[qTail] = singleR;
          qCol[qTail] = singleC;
          qTail++;
        }
      }

      if (qHead === qTail) {
        // Kuyruk boş ve çelişki yok: yayılım sabit noktaya ulaştı
        doneOut[0] = rowDone;
        doneOut[1] = colDone;
        doneOut[2] = regDone;
        return true;
      }
    }
  }

  function search(depth, rowDone, colDone, regDone) {
    if (solutions.length >= limit) return;
    if (nodesVisited >= maxNodes) {
      hitNodeLimit = true;
      return;
    }

    if (rowDone === fullMask) {
      const sol = new Int8Array(n);
      const base = depth * n;
      for (let r = 0; r < n; r++) sol[r] = placementPool[base + r];
      solutions.push(sol);
      return;
    }

    const base = depth * n;

    // MRV seçimi: tüm açık satır, sütun ve bölgeler arasında en az adaya sahip olanı bul
    let bestType = 0; // 0: row, 1: col, 2: region
    let bestIdx = -1;
    let bestCount = n + 1;

    // Açık satırları tara
    let openRows = fullMask & ~rowDone;
    while (openRows) {
      const rb = openRows & -openRows;
      openRows ^= rb;
      const rr = ctz16(rb);
      const cnt = popcount16(rowMaskPool[base + rr]);
      if (cnt < bestCount) {
        bestCount = cnt;
        bestType = 0;
        bestIdx = rr;
        if (bestCount === 2) break;
      }
    }

    // Açık bölgeleri tara (genellikle çok güçlü kısıtlayıcıdır)
    if (bestCount > 2) {
      let openRegs = fullMask & ~regDone;
      while (openRegs) {
        const gb = openRegs & -openRegs;
        openRegs ^= gb;
        const gg = ctz16(gb);
        const gOff = gg * n;
        let rBits = regionRows[gg] & ~rowDone;
        let cnt = 0;
        while (rBits) {
          const rb = rBits & -rBits;
          rBits ^= rb;
          const rr = ctz16(rb);
          cnt += popcount16(rowMaskPool[base + rr] & regionRowMask[gOff + rr]);
          if (cnt >= bestCount) break;
        }
        if (cnt < bestCount) {
          bestCount = cnt;
          bestType = 2;
          bestIdx = gg;
          if (bestCount === 2) break;
        }
      }
    }

    // Açık sütunları tara
    if (bestCount > 2) {
      let openCols = fullMask & ~colDone;
      while (openCols) {
        const cb = openCols & -openCols;
        openCols ^= cb;
        const cc = ctz16(cb);
        let rScan = fullMask & ~rowDone;
        let cnt = 0;
        while (rScan) {
          const rb = rScan & -rScan;
          rScan ^= rb;
          const rr = ctz16(rb);
          if (rowMaskPool[base + rr] & cb) {
            cnt++;
            if (cnt >= bestCount) break;
          }
        }
        if (cnt < bestCount) {
          bestCount = cnt;
          bestType = 1;
          bestIdx = cc;
          if (bestCount === 2) break;
        }
      }
    }

    // Seçilen MRV biriminin aday hücrelerini topla
    const candR = new Int8Array(bestCount);
    const candC = new Int8Array(bestCount);
    let candLen = 0;

    if (bestType === 0) {
      let m = rowMaskPool[base + bestIdx];
      while (m) {
        const cb = m & -m;
        m ^= cb;
        candR[candLen] = bestIdx;
        candC[candLen] = ctz16(cb);
        candLen++;
      }
    } else if (bestType === 1) {
      const cb = 1 << bestIdx;
      let rScan = fullMask & ~rowDone;
      while (rScan) {
        const rb = rScan & -rScan;
        rScan ^= rb;
        const rr = ctz16(rb);
        if (rowMaskPool[base + rr] & cb) {
          candR[candLen] = rr;
          candC[candLen] = bestIdx;
          candLen++;
        }
      }
    } else {
      const gOff = bestIdx * n;
      let rBits = regionRows[bestIdx] & ~rowDone;
      while (rBits) {
        const rb = rBits & -rBits;
        rBits ^= rb;
        const rr = ctz16(rb);
        let m = rowMaskPool[base + rr] & regionRowMask[gOff + rr];
        while (m) {
          const cb = m & -m;
          m ^= cb;
          candR[candLen] = rr;
          candC[candLen] = ctz16(cb);
          candLen++;
        }
      }
    }

    const nextDepth = depth + 1;
    const nextBase = nextDepth * n;

    for (let i = 0; i < candLen; i++) {
      if (solutions.length >= limit || hitNodeLimit) break;
      nodesVisited++;

      // Durumu alt derinliğe kopyala (sıfır allocation)
      for (let r = 0; r < n; r++) {
        rowMaskPool[nextBase + r] = rowMaskPool[base + r];
        placementPool[nextBase + r] = placementPool[base + r];
      }

      if (propagate(nextDepth, candR[i], candC[i], rowDone, colDone, regDone)) {
        const nRowDone = doneOut[0];
        const nColDone = doneOut[1];
        const nRegDone = doneOut[2];
        search(nextDepth, nRowDone, nColDone, nRegDone);
      } else {
        backtracks++;
      }
    }

    if (solutions.length < limit) {
      backtracks++;
    }
  }

  // Sabit kediler varsa önce onları yerleştir, ardından kök yayılımını başlat
  let initRowDone = 0;
  let initColDone = 0;
  let initRegDone = 0;
  let rootOk = true;

  if (options.fixedCats) {
    let placedAny = false;
    for (let r = 0; r < n; r++) {
      const c = options.fixedCats[r];
      if (c >= 0) {
        placedAny = true;
        if (!propagate(0, r, c, initRowDone, initColDone, initRegDone)) {
          rootOk = false;
          break;
        }
        initRowDone = doneOut[0];
        initColDone = doneOut[1];
        initRegDone = doneOut[2];
      }
    }
    if (rootOk && !placedAny) {
      rootOk = propagate(0, -1, -1, 0, 0, 0);
      if (rootOk) {
        initRowDone = doneOut[0];
        initColDone = doneOut[1];
        initRegDone = doneOut[2];
      }
    }
  } else {
    rootOk = propagate(0, -1, -1, 0, 0, 0);
    if (rootOk) {
      initRowDone = doneOut[0];
      initColDone = doneOut[1];
      initRegDone = doneOut[2];
    }
  }

  if (rootOk) {
    nodesVisited++;
    search(0, initRowDone, initColDone, initRegDone);
  }

  return {
    solutions,
    nodesVisited,
    backtracks,
    hitNodeLimit,
    elapsedMs: performance.now() - t0,
  };
}
