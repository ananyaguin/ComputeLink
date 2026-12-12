/** Keep this lockstep with backend/app/compute.py. */
export function hashChain(
  start: number,
  end: number,
  seed: number,
  onProgress?: (fraction: number) => void,
  resumeFrom?: number,
  resumeAcc?: number,
  onCheckpoint?: (step: number, sum: number) => void,
): number {
  const from = resumeFrom ?? start;
  let acc = from === start ? seed >>> 0 : (resumeAcc ?? seed) >>> 0;
  const step = 50_000;
  let nextMark = from + step;
  for (let i = from; i < end; i += 1) {
    acc = (Math.imul(acc, 1664525) + (i + 1013904223)) >>> 0;
    if (onCheckpoint && (i + 1 - start) % step === 0) onCheckpoint(i + 1, acc >>> 0);
    if (onProgress && i + 1 >= nextMark) {
      nextMark = i + 1 + step;
      onProgress((i + 1 - start) / (end - start));
    }
  }
  return acc >>> 0;
}
