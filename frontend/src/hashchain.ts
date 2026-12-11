/** Keep this lockstep with backend/app/compute.py. */
export function hashChain(
  start: number,
  end: number,
  seed: number,
  onProgress?: (fraction: number) => void,
): number {
  let acc = seed >>> 0;
  const step = 50_000;
  let nextMark = start + step;
  for (let i = start; i < end; i += 1) {
    acc = (Math.imul(acc, 1664525) + (i + 1013904223)) >>> 0;
    if (onProgress && i + 1 >= nextMark) {
      nextMark = i + 1 + step;
      onProgress((i + 1 - start) / (end - start));
    }
  }
  return acc >>> 0;
}
