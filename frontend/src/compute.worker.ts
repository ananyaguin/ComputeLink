import { hashChain } from "./hashchain";
import { foldBytes as foldImage, processTile, type ImageOp } from "./imageOps";
import { foldBytes, renderTile } from "./mandelbrot";
import { monteCarloHits } from "./monteCarlo";
import { foldBytes as foldRender, renderTile as render3dTile } from "./render3d";

type HashInput = {
  kind?: "hash_chain";
  start: number;
  end: number;
  seed: number;
  checkpointStep?: number;
  checkpointSum?: number;
};
type MonteInput = {
  kind: "monte_carlo_pi";
  start: number;
  end: number;
  seed: number;
  checkpointStep?: number;
  checkpointSum?: number;
};
type ImageInput = {
  kind: "mandelbrot";
  tile: number;
  cols: number;
  rows: number;
  width: number;
  height: number;
  maxIter: number;
  zoom?: number;
};
type BaselineInput = {
  kind: "baseline";
  cols: number;
  rows: number;
  width: number;
  height: number;
  maxIter: number;
  zoom?: number;
};
type SumInput = {
  kind: "sum_squares";
  start: number;
  end: number;
  checkpointStep?: number;
  checkpointSum?: number;
  allowGpu?: boolean;
};
type Render3dInput = {
  kind: "render_3d";
  tile: number;
  cols: number;
  rows: number;
  width: number;
  height: number;
  samples?: number;
  scene?: string;
};
type ImageProcessInput = {
  kind: "image_processing";
  rgba: Uint8ClampedArray;
  fullWidth: number;
  fullHeight: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  overlap: number;
  operation: ImageOp;
};
type Input = HashInput | ImageInput | BaselineInput | SumInput | MonteInput | Render3dInput | ImageProcessInput;
type Scope = {
  onmessage: ((event: MessageEvent<Input>) => void) | null;
  postMessage: (data: unknown) => void;
};

const scope = self as unknown as Scope;

function addSquares(from: number, end: number, acc: number): number {
  let sum = acc;
  for (let index = from; index < end; index += 1) sum += index * index;
  return sum;
}

function sumSquaresCpu(start: number, end: number, from: number, acc: number): number {
  let sum = acc;
  for (let index = from; index < end; index += 1) {
    sum += index * index;
    if ((index - start) % 2048 === 0) {
      scope.postMessage({ type: "progress", fraction: (index - start) / Math.max(1, end - start) });
      scope.postMessage({ type: "checkpoint", step: index + 1, sum });
    }
  }
  return sum;
}

type GpuBuffer = {
  mapAsync: (mode: number) => Promise<void>;
  getMappedRange: () => ArrayBuffer;
  unmap: () => void;
};

async function gpuSquares(start: number, count: number): Promise<number | null> {
  const gpu = (navigator as Navigator & {
    gpu?: {
      requestAdapter: () => Promise<{
        requestDevice: () => Promise<{
          createShaderModule: (desc: { code: string }) => object;
          createBuffer: (desc: { size: number; usage: number }) => GpuBuffer;
          createComputePipeline: (desc: { layout: "auto"; compute: { module: object; entryPoint: string } }) => {
            getBindGroupLayout: (index: number) => object;
          };
          createBindGroup: (desc: { layout: object; entries: { binding: number; resource: { buffer: GpuBuffer } }[] }) => object;
          createCommandEncoder: () => {
            beginComputePass: () => {
              setPipeline: (pipeline: object) => void;
              setBindGroup: (index: number, group: object) => void;
              dispatchWorkgroups: (count: number) => void;
              end: () => void;
            };
            copyBufferToBuffer: (source: GpuBuffer, sourceOffset: number, destination: GpuBuffer, destinationOffset: number, size: number) => void;
            finish: () => object;
          };
          queue: { submit: (commands: object[]) => void };
        }>;
      } | null>;
    };
  }).gpu;
  if (!gpu || count <= 0 || count > 256) return null;
  const adapter = await gpu.requestAdapter();
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  const module = device.createShaderModule({
    code: `
      @group(0) @binding(0) var<storage, read_write> out: array<f32>;
      @compute @workgroup_size(64)
      fn main(@builtin(global_invocation_id) id: vec3<u32>) {
        if (id.x >= ${count}u) { return; }
        let value = f32(${start}) + f32(id.x);
        out[id.x] = value * value;
      }
    `,
  });
  const storage = 0x80;
  const copySrc = 0x04;
  const copyDst = 0x08;
  const mapRead = 0x01;
  const buffer = device.createBuffer({ size: count * 4, usage: storage | copySrc });
  const read = device.createBuffer({ size: count * 4, usage: copyDst | mapRead });
  const pipeline = device.createComputePipeline({ layout: "auto", compute: { module, entryPoint: "main" } });
  const bind = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer } }],
  });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, bind);
  pass.dispatchWorkgroups(Math.ceil(count / 64));
  pass.end();
  encoder.copyBufferToBuffer(buffer, 0, read, 0, count * 4);
  device.queue.submit([encoder.finish()]);
  await read.mapAsync(1);
  const values = new Float32Array(read.getMappedRange());
  let sum = 0;
  for (const value of values) sum += value;
  read.unmap();
  return sum;
}

scope.onmessage = (event) => {
  void run(event.data);
};

async function run(data: Input) {
  const started = performance.now();
  if (data.kind === "baseline") {
    const zoom = data.zoom ?? 1;
    const count = data.cols * data.rows;
    for (let index = 0; index < count; index += 1) {
      renderTile(index, data.cols, data.rows, data.width, data.height, data.maxIter, zoom);
    }
    scope.postMessage({ type: "done", value: 0, elapsed_ms: performance.now() - started });
    return;
  }
  if (data.kind === "mandelbrot") {
    const pixels = renderTile(
      data.tile,
      data.cols,
      data.rows,
      data.width,
      data.height,
      data.maxIter,
      data.zoom ?? 1,
      (fraction) => {
        scope.postMessage({ type: "progress", fraction });
      },
    );
    scope.postMessage({ type: "done", value: foldBytes(pixels), elapsed_ms: performance.now() - started, pixels });
    return;
  }
  if (data.kind === "render_3d") {
    const pixels = render3dTile(
      data.tile,
      data.cols,
      data.rows,
      data.width,
      data.height,
      data.samples ?? 1,
      data.scene ?? "default",
      (fraction) => scope.postMessage({ type: "progress", fraction }),
    );
    scope.postMessage({ type: "done", value: foldRender(pixels), elapsed_ms: performance.now() - started, pixels });
    return;
  }
  if (data.kind === "image_processing") {
    const pixels = processTile(
      data.rgba,
      data.fullWidth,
      data.fullHeight,
      data.x0,
      data.y0,
      data.x1,
      data.y1,
      data.overlap,
      data.operation,
      (fraction) => scope.postMessage({ type: "progress", fraction }),
    );
    scope.postMessage({ type: "done", value: foldImage(pixels), elapsed_ms: performance.now() - started, pixels });
    return;
  }
  if (data.kind === "sum_squares") {
    const from = data.checkpointStep ?? data.start;
    const acc = data.checkpointSum ?? 0;
    let sum = sumSquaresCpu(data.start, data.end, from, acc);
    let engine = "cpu";
    if (data.allowGpu !== false && data.checkpointStep == null && data.end <= 4096 && data.end - data.start <= 256) {
      try {
        const gpuSum = await gpuSquares(data.start, data.end - data.start);
        const cpu = addSquares(data.start, data.end, 0);
        if (gpuSum != null && gpuSum === cpu) {
          sum = gpuSum;
          engine = "webgpu";
        }
      } catch {
        engine = "cpu";
      }
    }
    scope.postMessage({
      type: "done",
      value: sum % 4294967296,
      elapsed_ms: performance.now() - started,
      engine,
    });
    return;
  }
  if (data.kind === "monte_carlo_pi") {
    const from = data.checkpointStep ?? data.start;
    const acc = data.checkpointSum ?? 0;
    const value = monteCarloHits(
      data.start,
      data.end,
      data.seed,
      from,
      acc,
      (fraction) => scope.postMessage({ type: "progress", fraction }),
      (step, hits) => scope.postMessage({ type: "checkpoint", step, sum: hits }),
    );
    scope.postMessage({ type: "done", value, elapsed_ms: performance.now() - started });
    return;
  }
  const value = hashChain(
    data.start,
    data.end,
    data.seed,
    (fraction) => {
      scope.postMessage({ type: "progress", fraction });
    },
    data.checkpointStep,
    data.checkpointSum,
    (step, sum) => {
      scope.postMessage({ type: "checkpoint", step, sum });
    },
  );
  scope.postMessage({ type: "done", value, elapsed_ms: performance.now() - started });
}
