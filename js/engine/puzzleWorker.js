// 14×14 ve diğer boyutlarda arayüzü dondurmadan bulmaca üreten ES6 Web Worker

import { generatePuzzle } from './generator.js';

self.onmessage = (event) => {
  const { requestId, size, seed = null } = event.data || {};
  try {
    const puzzle = generatePuzzle(size, seed);
    self.postMessage({
      requestId,
      ok: true,
      puzzle: {
        size: puzzle.size,
        seed: puzzle.seed,
        regions: Array.from(puzzle.regions),
        solution: Array.from(puzzle.solution),
        telemetry: puzzle.telemetry,
      },
    });
  } catch (err) {
    self.postMessage({
      requestId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
