/** Deterministic Monte Carlo hits — must match TileMath.monteCarloHits. */

const MASK = 0xffffffffn;
const MULTIPLIER = 1664525n;
const INCREMENT = 1013904223n;
const GOLDEN = 0x9e3779b97f4a7c15n;

export function monteCarloHits(
  start: number,
  end: number,
  seed: number,
  from = start,
  acc = 0,
  onProgress?: (fraction: number) => void,
  onCheckpoint?: (step: number, hits: number) => void,
): number {
  let hits = acc;
  const total = Math.max(1, end - start);
  const seedBig = BigInt(seed) & MASK;
  for (let index = from; index < end; index += 1) {
    let state = (seedBig ^ (BigInt(index) * GOLDEN)) & MASK;
    state = (state * MULTIPLIER + INCREMENT) & MASK;
    const x = state;
    state = (state * MULTIPLIER + INCREMENT) & MASK;
    const y = state;
    const xd = (Number(x) / Number(MASK)) * 2 - 1;
    const yd = (Number(y) / Number(MASK)) * 2 - 1;
    if (xd * xd + yd * yd <= 1) hits += 1;
    if ((index - start) % 4096 === 0) {
      onProgress?.((index - start + 1) / total);
      onCheckpoint?.(index + 1, hits);
    }
  }
  onProgress?.(1);
  return hits;
}
