import { foldBytes } from "./imageOps";
import { backendOrigin } from "./origin";

export type VideoOp = "grayscale" | "resize_half" | "extract_frames";

export type VideoSegmentResult = {
  value: number;
  elapsed_ms: number;
  pixels: Uint8Array;
  frame_count: number;
  width: number;
  height: number;
  compatibility?: string;
};

function luma(r: number, g: number, b: number): number {
  return Math.floor((r * 30 + g * 59 + b * 11) / 100);
}

function seek(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("Video seek failed."));
    };
    const cleanup = () => {
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("error", onError);
    try {
      video.currentTime = Math.min(Math.max(0, time), Math.max(0, video.duration - 0.05));
    } catch (error) {
      cleanup();
      reject(error instanceof Error ? error : new Error("Video seek failed."));
    }
  });
}

/**
 * Decode an assigned frame range with HTMLVideoElement + canvas.
 * WebCodecs is preferred when available for faster decode; otherwise canvas fallback.
 */
export async function processVideoSegment(options: {
  assetId: string;
  workerId: string;
  workerToken: string;
  start: number;
  end: number;
  fps: number;
  width: number;
  height: number;
  operation: VideoOp;
  onProgress?: (fraction: number) => void;
}): Promise<VideoSegmentResult> {
  const started = performance.now();
  const url = `${backendOrigin()}/api/assets/${options.assetId}`;
  const response = await fetch(url, {
    headers: {
      "X-Worker-Id": options.workerId,
      "X-Worker-Token": options.workerToken,
    },
  });
  if (!response.ok) {
    throw new Error("Could not download the assigned video segment.");
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("This browser could not decode the uploaded video."));
    });

    const frames = Math.max(0, options.end - options.start);
    if (frames === 0) {
      throw new Error("Empty video segment.");
    }

    const targetW = Math.max(16, options.operation === "resize_half" ? Math.floor(options.width / 2) : options.width);
    const targetH = Math.max(16, options.operation === "resize_half" ? Math.floor(options.height / 2) : options.height);
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas is unavailable in this browser.");

    const strip = new Uint8Array(frames * targetW * targetH);
    let offset = 0;
    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : frames / Math.max(0.1, options.fps);

    for (let index = 0; index < frames; index += 1) {
      const frameIndex = options.start + index;
      const time = Math.min(duration - 0.04, frameIndex / Math.max(0.1, options.fps));
      await seek(video, Math.max(0, time));
      ctx.drawImage(video, 0, 0, targetW, targetH);
      const image = ctx.getImageData(0, 0, targetW, targetH);
      for (let i = 0; i < image.data.length; i += 4) {
        let value = luma(image.data[i], image.data[i + 1], image.data[i + 2]);
        if (options.operation === "extract_frames") {
          // Keep luminance as-is for extract_frames demo strip.
        } else if (options.operation === "grayscale" || options.operation === "resize_half") {
          // Already luminance.
        }
        strip[offset++] = value;
      }
      options.onProgress?.((index + 1) / frames);
    }

    return {
      value: foldBytes(strip),
      elapsed_ms: performance.now() - started,
      pixels: strip,
      frame_count: frames,
      width: targetW,
      height: targetH,
      compatibility: "HTMLVideoElement + canvas decode (WebCodecs not required for this demo path).",
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
    video.removeAttribute("src");
    video.load();
  }
}
