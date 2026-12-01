// Benzersiz Çözümlü Prosedürel Harita Üretici
// 1) Geçerli 8-komşusuz kedi dizilimi (S*) üretir
// 2) Ağırlıklı Rastgele BFS ile organik renkli bölgeler büyütür
// 3) Exact Cover çözücüsü ile tekilliği kanıtlar; 2+ çözüm çıkarsa
//    Karşı-Örnek Odaklı Sınır Revizyonu (Counterexample-Guided Refinement) uygular.

import { REGION_PALETTE } from '../config.js';
import { createPRNG, generateRandomSeed } from './prng.js';
import { generateValidCatPlacement, solvePuzzle } from './solver.js';

const DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

/**
 * Bir hücre çıkarıldığında ilgili bölgenin tek parça (4-bağlantılı) kalıp kalmadığını
 * hızlı BFS ile doğrular.
 */
function isRegionConnectedWithout(n, regions, regionId, excludeIdx, expectedRemaining) {
  if (expectedRemaining <= 1) return true;

  let startIdx = -1;
  const total = n * n;
  for (let i = 0; i < total; i++) {
    if (i !== excludeIdx && regions[i] === regionId) {
      startIdx = i;
      break;
    }
  }
  if (startIdx === -1) return false;

  const visited = new Uint8Array(total);
  const queue = new Int16Array(expectedRemaining);
  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  while (head < tail) {
    const cur = queue[head++];
    const r = (cur / n) | 0;
    const c = cur - r * n;

    if (r > 0) {
      const ni = cur - n;
      if (ni !== excludeIdx && !visited[ni] && regions[ni] === regionId) {
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (r + 1 < n) {
      const ni = cur + n;
      if (ni !== excludeIdx && !visited[ni] && regions[ni] === regionId) {
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (c > 0) {
      const ni = cur - 1;
      if (ni !== excludeIdx && !visited[ni] && regions[ni] === regionId) {
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
    if (c + 1 < n) {
      const ni = cur + 1;
      if (ni !== excludeIdx && !visited[ni] && regions[ni] === regionId) {
        visited[ni] = 1;
        queue[tail++] = ni;
      }
    }
  }

  return tail === expectedRemaining;
}

/**
 * S* tohumlarından başlayarak Ağırlıklı Rastgele BFS ile organik ve bağlantılı N bölge üretir.
 */
function growOrganicRegions(n, solution, rng) {
  const total = n * n;
  const regions = new Uint8Array(total);
  regions.fill(255);

  const sizes = new Int16Array(n);
  const frontiers = Array.from({ length: n }, () => []);
  const inFrontier = Array.from({ length: n }, () => new Uint8Array(total));
  const regionBias = new Float64Array(n);

  function addNeighborsToFrontier(g, idx) {
    const r = (idx / n) | 0;
    const c = idx - r * n;
    for (let d = 0; d < 4; d++) {
      const nr = r + DIRS[d][0];
      const nc = c + DIRS[d][1];
      if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
      const ni = nr * n + nc;
      if (regions[ni] === 255 && !inFrontier[g][ni]) {
        inFrontier[g][ni] = 1;
        frontiers[g].push(ni);
      }
    }
  }

  // Her kedi kendi bölgesinin başlangıç tohumudur
  for (let r = 0; r < n; r++) {
    const c = solution[r];
    const idx = r * n + c;
    regions[idx] = r;
    sizes[r] = 1;
    // Bölgelere hafif organik boyut çeşitliliği ver
    regionBias[r] = 0.7 + rng.next() * 0.7;
  }
  for (let r = 0; r < n; r++) {
    addNeighborsToFrontier(r, r * n + solution[r]);
  }

  let assigned = n;
  const activeRegions = [];
  const weights = [];

  while (assigned < total) {
    activeRegions.length = 0;
    weights.length = 0;
    let totalWeight = 0;

    for (let g = 0; g < n; g++) {
      const f = frontiers[g];
      // Zaten atanmış hücreleri sınır listesinden temizle
      let writePos = 0;
      for (let i = 0; i < f.length; i++) {
        if (regions[f[i]] === 255) {
          f[writePos++] = f[i];
        }
      }
      f.length = writePos;

      if (writePos > 0) {
        // Küçük bölgelere öncelik vererek 1-karelik sıkışmaları azalt
        const w = regionBias[g] / Math.pow(sizes[g], 1.35);
        activeRegions.push(g);
        weights.push(w);
        totalWeight += w;
      }
    }

    if (activeRegions.length === 0) break;

    // Ağırlıklı rastgele bölge seçimi
    let pickRoll = rng.next() * totalWeight;
    let chosenG = activeRegions[activeRegions.length - 1];
    for (let i = 0; i < activeRegions.length; i++) {
      pickRoll -= weights[i];
      if (pickRoll <= 0) {
        chosenG = activeRegions[i];
        break;
      }
    }

    const f = frontiers[chosenG];
    // Hafif kompaktlık tercihi: bölgeyle daha fazla ortak kenarı olan hücreyi biraz daha sık seç
    let chosenCell = f[0];
    let bestScore = -1;
    const sampleCount = Math.min(f.length, 4);
    for (let s = 0; s < sampleCount; s++) {
      const cand = f[rng.nextInt(f.length)];
      const cr = (cand / n) | 0;
      const cc = cand - cr * n;
      let touching = 0;
      if (cr > 0 && regions[cand - n] === chosenG) touching++;
      if (cr + 1 < n && regions[cand + n] === chosenG) touching++;
      if (cc > 0 && regions[cand - 1] === chosenG) touching++;
      if (cc + 1 < n && regions[cand + 1] === chosenG) touching++;
      const score = touching * 0.45 + rng.next();
      if (score > bestScore) {
        bestScore = score;
        chosenCell = cand;
      }
    }

    regions[chosenCell] = chosenG;
    sizes[chosenG]++;
    assigned++;
    addNeighborsToFrontier(chosenG, chosenCell);
  }

  return { regions, sizes };
}

/**
 * İki çözümün aynı olup olmadığını kontrol eder.
 */
function solutionsEqual(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Algısal (Redmean ağırlıklı RGB) renk mesafesi hesaplar.
 */
function perceptualColorDist(rgbA, rgbB) {
  const rMean = (rgbA[0] + rgbB[0]) * 0.5;
  const dr = rgbA[0] - rgbB[0];
  const dg = rgbA[1] - rgbB[1];
  const db = rgbA[2] - rgbB[2];
  return Math.sqrt(
    (2 + rMean / 256) * dr * dr +
    4 * dg * dg +
    (2 + (255 - rMean) / 256) * db * db
  );
}

/**
 * Birbirine komşu bölgelerin renk tonu olarak en uzak renklerle eşleşmesini sağlayan
 * graf-tabanlı renk atama optimizasyonu (8 bölge için < 0.2 ms).
 */
function optimizeAdjacentRegionColors(n, regions, rng) {
  const paletteLen = REGION_PALETTE.length;
  if (n > paletteLen) {
    const fallback = Array.from({ length: n }, (_, i) => i);
    return rng.shuffle(fallback);
  }

  // Komşuluk grafı ve ortak kenar ağırlıkları
  const adj = Array.from({ length: n }, () => new Int16Array(n));
  const pairs = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const g = regions[r * n + c];
      if (c + 1 < n) {
        const gR = regions[r * n + c + 1];
        if (g !== gR) {
          adj[g][gR]++;
          adj[gR][g]++;
        }
      }
      if (r + 1 < n) {
        const gD = regions[(r + 1) * n + c];
        if (g !== gD) {
          adj[g][gD]++;
          adj[gD][g]++;
        }
      }
    }
  }
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      if (adj[a][b] > 0) pairs.push([a, b, adj[a][b]]);
    }
  }

  // Renk mesafe matrisi
  const distMat = Array.from({ length: paletteLen }, (_, i) =>
    Array.from({ length: paletteLen }, (_, j) =>
      i === j ? 0 : perceptualColorDist(REGION_PALETTE[i].rgb, REGION_PALETTE[j].rgb)
    )
  );

  function scoreMapping(perm) {
    let minDist = Infinity;
    let weightedSum = 0;
    for (let i = 0; i < pairs.length; i++) {
      const [a, b, w] = pairs[i];
      const d = distMat[perm[a]][perm[b]];
      if (d < minDist) minDist = d;
      weightedSum += d * (1 + w * 0.25);
    }
    // Önce en yakın komşu çiftini maksimize et, eşitlikte toplam kontrastı artır
    return minDist * 1000 + weightedSum;
  }

  let bestPerm = Array.from({ length: n }, (_, i) => i);
  let bestScore = -1;

  // 8 rastgele başlangıç + 2-opt yerel arama ile en yüksek komşu kontrastını bul
  for (let trial = 0; trial < 8; trial++) {
    const perm = Array.from({ length: n }, (_, i) => i);
    rng.shuffle(perm);
    let curScore = scoreMapping(perm);

    let improved = true;
    while (improved) {
      improved = false;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const tmp = perm[i];
          perm[i] = perm[j];
          perm[j] = tmp;
          const sc = scoreMapping(perm);
          if (sc > curScore + 1e-6) {
            curScore = sc;
            improved = true;
          } else {
            perm[j] = perm[i];
            perm[i] = tmp;
          }
        }
      }
    }

    if (curScore > bestScore) {
      bestScore = curScore;
      bestPerm = perm;
    }
  }

  return bestPerm;
}

/**
 * Bir çözümün tüm 4 temel kuralı (her satır/sütun/bölgede tam 1 kedi + 8-komşusuzluk)
 * bağımsız olarak sağladığını kesin biçimde doğrular.
 */
function verifySolutionInvariants(n, regions, sol) {
  if (!sol || sol.length !== n) return false;
  const seenCol = new Uint8Array(n);
  const seenReg = new Uint8Array(n);

  for (let r = 0; r < n; r++) {
    const c = sol[r];
    if (c < 0 || c >= n) return false;
    if (seenCol[c]) return false;
    seenCol[c] = 1;

    const g = regions[r * n + c];
    if (g >= n || seenReg[g]) return false;
    seenReg[g] = 1;

    // 8-komşu temas kontrolü
    if (r > 0 && Math.abs(sol[r - 1] - c) <= 1) return false;
  }
  return true;
}

/**
 * 8×8 boyutunda matematiksel olarak TEKİL çözümlü (1/1) bulmaca üretir.
 *
 * @param {number} [size=8] Tahta boyutu (8)
 * @param {number|null} [customSeed=null] İsteğe bağlı tohum
 * @returns {{
 *   size: number,
 *   seed: number,
 *   regions: Uint8Array,
 *   solution: Int8Array,
 *   telemetry: {
 *     generationMs: number,
 *     verifyMs: number,
 *     solverCalls: number,
 *     refinementSteps: number,
 *     restarts: number,
 *     totalBacktracks: number,
 *     totalNodes: number,
 *     finalBacktracks: number,
 *     finalNodes: number,
 *     uniqueProven: boolean
 *   }
 * }}
 */
export function generatePuzzle(size = 8, customSeed = null) {
  const tStart = performance.now();
  const seed = customSeed !== null ? (customSeed >>> 0) : generateRandomSeed();
  const rng = createPRNG(seed);

  const maxRefinements = 32;
  const maxSolveNodes = 60000;
  const maxRestarts = 60;

  let solverCalls = 0;
  let refinementSteps = 0;
  let restarts = 0;
  let totalBacktracks = 0;
  let totalNodes = 0;

  let solution = generateValidCatPlacement(size, rng);
  const seedMask = new Uint8Array(size * size);

  function refreshSeedMask() {
    seedMask.fill(0);
    for (let r = 0; r < size; r++) {
      seedMask[r * size + solution[r]] = 1;
    }
  }
  refreshSeedMask();

  for (let attempt = 0; attempt < maxRestarts; attempt++) {
    if (attempt > 0) {
      restarts++;
      // Her 2 yeniden başlatmada yeni bir gizli kedi yerleşimi üret
      if (attempt % 2 === 0) {
        solution = generateValidCatPlacement(size, rng);
        refreshSeedMask();
      }
    }

    const { regions, sizes } = growOrganicRegions(size, solution, rng);
    let lastMovedIdx = -1;

    for (let step = 0; step <= maxRefinements; step++) {
      const solveRes = solvePuzzle(size, regions, {
        limit: 2,
        maxNodes: maxSolveNodes,
      });

      solverCalls++;
      totalBacktracks += solveRes.backtracks;
      totalNodes += solveRes.nodesVisited;

      // Tekil çözüm matematiksel olarak kanıtlandı!
      if (!solveRes.hitNodeLimit && solveRes.solutions.length === 1) {
        // Komşu bölgelerin renk tonu olarak en uzak renkleri alması için graf-tabanlı eşleme
        const colorPerm = optimizeAdjacentRegionColors(size, regions, rng);
        const remappedRegions = new Uint8Array(size * size);
        for (let i = 0; i < remappedRegions.length; i++) {
          remappedRegions[i] = colorPerm[regions[i]];
        }

        // Son bir temiz doğrulama ölçümü (telemetride saf final çözücü performansını görmek için)
        const verifyRes = solvePuzzle(size, remappedRegions, {
          limit: 2,
          maxNodes: maxSolveNodes,
        });
        solverCalls++;
        totalBacktracks += verifyRes.backtracks;
        totalNodes += verifyRes.nodesVisited;

        if (
          !verifyRes.hitNodeLimit &&
          verifyRes.solutions.length === 1 &&
          verifySolutionInvariants(size, remappedRegions, verifyRes.solutions[0])
        ) {
          return {
            size,
            seed,
            regions: remappedRegions,
            solution: verifyRes.solutions[0],
            telemetry: {
              generationMs: performance.now() - tStart,
              verifyMs: verifyRes.elapsedMs,
              solverCalls,
              refinementSteps,
              restarts,
              totalBacktracks,
              totalNodes,
              finalBacktracks: verifyRes.backtracks,
              finalNodes: verifyRes.nodesVisited,
              uniqueProven: true,
            },
          };
        }
      }

      if (solveRes.hitNodeLimit || solveRes.solutions.length < 2 || step === maxRefinements) {
        break;
      }

      // Alternatif çözüm S_alt'ı tespit et
      const altSol = solutionsEqual(solveRes.solutions[0], solution)
        ? solveRes.solutions[1]
        : solveRes.solutions[0];

      // S_alt \ S* farkındaki hücreleri topla
      const diffCells = [];
      for (let r = 0; r < size; r++) {
        if (altSol[r] !== solution[r]) {
          diffCells.push(r * size + altSol[r]);
        }
      }
      rng.shuffle(diffCells);

      let mutated = false;

      // Strateji 1: S_alt'ın kedisini komşu başka bir bölgeye aktararak S_alt'ı doğrudan öldür
      for (let i = 0; i < diffCells.length && !mutated; i++) {
        const idx = diffCells[i];
        if (idx === lastMovedIdx || seedMask[idx]) continue;

        const gOld = regions[idx];
        if (sizes[gOld] <= 1) continue;

        const r = (idx / size) | 0;
        const c = idx - r * size;
        const adjRegions = [];

        for (let d = 0; d < 4; d++) {
          const nr = r + DIRS[d][0];
          const nc = c + DIRS[d][1];
          if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
          const gAdj = regions[nr * size + nc];
          if (gAdj !== gOld && !adjRegions.includes(gAdj)) {
            adjRegions.push(gAdj);
          }
        }

        if (adjRegions.length === 0) continue;

        // 4-bağlantılılığı bozmadan aktarılabiliyor mu kontrol et
        if (!isRegionConnectedWithout(size, regions, gOld, idx, sizes[gOld] - 1)) {
          continue;
        }

        // Daha dengeli boyut için komşu bölgeler arasından en küçük olanı tercih et (hafif rastgelelikle)
        adjRegions.sort((a, b) => sizes[a] - sizes[b]);
        const gNew = adjRegions.length > 1 && rng.next() < 0.3 ? adjRegions[1] : adjRegions[0];

        regions[idx] = gNew;
        sizes[gOld]--;
        sizes[gNew]++;
        lastMovedIdx = idx;
        refinementSteps++;
        mutated = true;
      }

      // Strateji 2: Fark hücrelerinin hepsi bölge içindeyse, ilgili bölgenin sınırından bir hücreyi
      // fark hücresine en yakın yönde komşu bölgeye kaydırarak sınırı içeri çek
      if (!mutated) {
        const targetIdx = diffCells[0];
        const targetR = (targetIdx / size) | 0;
        const targetC = targetIdx - targetR * size;
        const gOld = regions[targetIdx];

        const boundaryCands = [];
        for (let idx = 0; idx < size * size; idx++) {
          if (regions[idx] !== gOld || seedMask[idx] || idx === lastMovedIdx) continue;
          const r = (idx / size) | 0;
          const c = idx - r * size;
          let gAdj = -1;
          for (let d = 0; d < 4; d++) {
            const nr = r + DIRS[d][0];
            const nc = c + DIRS[d][1];
            if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
            const ng = regions[nr * size + nc];
            if (ng !== gOld) {
              gAdj = ng;
              break;
            }
          }
          if (gAdj !== -1) {
            const dist = Math.abs(r - targetR) + Math.abs(c - targetC);
            boundaryCands.push({ idx, gAdj, dist });
          }
        }

        boundaryCands.sort((a, b) => a.dist - b.dist);
        for (let i = 0; i < boundaryCands.length; i++) {
          const { idx, gAdj } = boundaryCands[i];
          if (
            sizes[gOld] > 1 &&
            isRegionConnectedWithout(size, regions, gOld, idx, sizes[gOld] - 1)
          ) {
            regions[idx] = gAdj;
            sizes[gOld]--;
            sizes[gAdj]++;
            lastMovedIdx = idx;
            refinementSteps++;
            mutated = true;
            break;
          }
        }
      }

      if (!mutated) break;
    }
  }

  throw new Error(`${size}×${size} boyutunda benzersiz çözümlü bulmaca üretilemedi.`);
}
