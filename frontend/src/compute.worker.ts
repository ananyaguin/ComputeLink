import { hashChain } from "./hashchain";
import { foldBytes, renderTile } from "./mandelbrot";

type HashInput = { kind?: "hash_chain"; start: number; end: number; seed: number };
type ImageInput = {
  kind: "mandelbrot";
  tile: number;
  cols: number;
  rows: number;
  width: number;
  height: number;
  maxIter: number;
};
type Input = HashInput | ImageInput;
type Scope = {
  onmessage: ((event: MessageEvent<Input>) => void) | null;
  postMessage: (data: unknown) => void;
};

const scope = self as unknown as Scope;

scope.onmessage = (event) => {
  const started = performance.now();
  const data = event.data;
  if (data.kind === "mandelbrot") {
    const pixels = renderTile(data.tile, data.cols, data.rows, data.width, data.height, data.maxIter, (fraction) => {
      scope.postMessage({ type: "progress", fraction });
    });
    scope.postMessage({ type: "done", value: foldBytes(pixels), elapsed_ms: performance.now() - started });
    return;
  }
  const value = hashChain(data.start, data.end, data.seed, (fraction) => {
    scope.postMessage({ type: "progress", fraction });
  });
  scope.postMessage({ type: "done", value, elapsed_ms: performance.now() - started });
};
