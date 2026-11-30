// Tekrar üretilebilir (seeded) Mulberry32 PRNG

export function generateRandomSeed() {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] >>> 0;
  }
  return ((Date.now() ^ (Math.random() * 0x100000000)) >>> 0);
}

export function createPRNG(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;

  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function nextInt(max) {
    if (max <= 1) return 0;
    return Math.floor(next() * max);
  }

  function range(min, max) {
    return min + next() * (max - min);
  }

  function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
      const j = nextInt(i + 1);
      const tmp = array[i];
      array[i] = array[j];
      array[j] = tmp;
    }
    return array;
  }

  function pick(array) {
    if (array.length === 0) return undefined;
    return array[nextInt(array.length)];
  }

  return { next, nextInt, range, shuffle, pick };
}
