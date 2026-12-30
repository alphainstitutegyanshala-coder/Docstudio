import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

const MEDIAPIPE_WASM_URLS = [
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm',
  'https://unpkg.com/@mediapipe/tasks-vision@1.5.0/wasm',
];
const SELFIE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

let segmenterPromise: Promise<ImageSegmenter> | null = null;

async function fetchArrayBufferWithRetry(
  urls: string[],
  retriesPerUrl = 2
): Promise<ArrayBuffer> {
  let lastError: unknown;
  for (const url of urls) {
    for (let attempt = 0; attempt <= retriesPerUrl; attempt += 1) {
      try {
        const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} loading ${url}`);
        }
        const buffer = await res.arrayBuffer();
        if (buffer.byteLength === 0) {
          throw new Error(`Empty response loading ${url}`);
        }
        return buffer;
      } catch (err) {
        lastError = err;
        if (attempt < retriesPerUrl) {
          await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
        }
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Failed to download AI segmentation assets.');
}

async function createSegmenterWithWasmFileset(
  wasmBaseUrl: string,
  wasmBuffer: ArrayBuffer,
  modelBuffer: Uint8Array
): Promise<ImageSegmenter> {
  const vision = await FilesetResolver.forVisionTasks(wasmBaseUrl);
  const wasmBlobUrl = URL.createObjectURL(
    new Blob([wasmBuffer], { type: 'application/wasm' })
  );

  try {
    // Serve the already-downloaded WASM from an in-memory application/wasm Blob URL
    // so Emscripten's instantiateStreaming never aborts on flaky CDN/proxy streams.
    const resolvedFileset = {
      ...vision,
      wasmBinaryPath: wasmBlobUrl,
    };

    try {
      return await ImageSegmenter.createFromOptions(resolvedFileset, {
        baseOptions: {
          modelAssetBuffer: modelBuffer.slice(),
          delegate: 'GPU',
        },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    } catch {
      // Fallback cleanly to CPU delegate if WebGL GPU delegate is unavailable
      return await ImageSegmenter.createFromOptions(resolvedFileset, {
        baseOptions: {
          modelAssetBuffer: modelBuffer.slice(),
          delegate: 'CPU',
        },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    }
  } finally {
    URL.revokeObjectURL(wasmBlobUrl);
  }
}

async function getSegmenter(): Promise<ImageSegmenter> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const initialVision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URLS[0]);
      const wasmFileName =
        initialVision.wasmBinaryPath.split('/').pop() || 'vision_wasm_internal.wasm';
      const wasmUrls = MEDIAPIPE_WASM_URLS.map((base) => `${base}/${wasmFileName}`);

      const [modelBytes, wasmBuffer] = await Promise.all([
        fetchArrayBufferWithRetry([SELFIE_MODEL_URL]),
        fetchArrayBufferWithRetry(wasmUrls),
      ]);
      const modelBuffer = new Uint8Array(modelBytes);

      try {
        return await createSegmenterWithWasmFileset(
          MEDIAPIPE_WASM_URLS[0],
          wasmBuffer,
          modelBuffer
        );
      } catch {
        // Fallback to secondary CDN for the loader JS if primary CDN failed
        return await createSegmenterWithWasmFileset(
          MEDIAPIPE_WASM_URLS[1],
          wasmBuffer,
          modelBuffer
        );
      }
    })();

    segmenterPromise.catch(() => {
      segmenterPromise = null;
    });
  }

  return segmenterPromise;
}

/**
 * Bilinearly resamples a Float32 confidence map from (srcW × srcH) to (dstW × dstH)
 * so the AI mask stays silky smooth at full working canvas resolution.
 */
function resizeConfidenceMap(
  src: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Float32Array {
  if (srcW === dstW && srcH === dstH) {
    return new Float32Array(src);
  }
  const dst = new Float32Array(dstW * dstH);
  const scaleX = srcW > 1 ? (srcW - 1) / Math.max(1, dstW - 1) : 0;
  const scaleY = srcH > 1 ? (srcH - 1) / Math.max(1, dstH - 1) : 0;

  for (let y = 0; y < dstH; y += 1) {
    const fy = y * scaleY;
    const y0 = Math.floor(fy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const wy = fy - y0;
    const row0 = y0 * srcW;
    const row1 = y1 * srcW;
    const dstRow = y * dstW;

    for (let x = 0; x < dstW; x += 1) {
      const fx = x * scaleX;
      const x0 = Math.floor(fx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const wx = fx - x0;

      const v00 = src[row0 + x0];
      const v10 = src[row0 + x1];
      const v01 = src[row1 + x0];
      const v11 = src[row1 + x1];

      const top = v00 + (v10 - v00) * wx;
      const bot = v01 + (v11 - v01) * wx;
      dst[dstRow + x] = top + (bot - top) * wy;
    }
  }
  return dst;
}

/**
 * Runs Google MediaPipe Selfie Segmentation completely client-side in the browser.
 * Returns a Float32Array of length (canvas.width * canvas.height) where 1.0 = subject, 0.0 = background.
 */
export async function runAiSubjectSegmentation(
  canvas: HTMLCanvasElement,
  onProgress?: (label: string) => void
): Promise<Float32Array> {
  onProgress?.('Loading AI model…');
  const segmenter = await getSegmenter();

  onProgress?.('Detecting subject…');
  const result = segmenter.segment(canvas);

  try {
    const masks = result.confidenceMasks;
    if (!masks || masks.length === 0) {
      throw new Error('AI model returned no segmentation mask.');
    }

    // For 1-channel selfie_segmenter, mask[0] is person confidence (1=person, 0=bg).
    // For multi-channel models, mask[0] is background confidence, so invert to get foreground.
    const isMultiChannel = masks.length >= 2;
    const primaryMask = masks[0];
    const maskW = primaryMask.width;
    const maskH = primaryMask.height;
    const raw = primaryMask.getAsFloat32Array();
    const fgRaw = new Float32Array(raw.length);

    const labels = typeof segmenter.getLabels === 'function' ? segmenter.getLabels() : [];
    const primaryLabel = (labels[0] ?? '').toLowerCase();
    const isKnownForeground = primaryLabel === 'selfie' || primaryLabel === 'person';

    if (isMultiChannel) {
      for (let i = 0; i < raw.length; i += 1) {
        fgRaw[i] = 1 - raw[i];
      }
    } else if (isKnownForeground) {
      fgRaw.set(raw);
    } else {
      // Auto-check whether the model returned background-high or person-high on corners vs center
      const sampleCorners = [
        raw[0] ?? 0,
        raw[Math.max(0, maskW - 1)] ?? 0,
        raw[Math.max(0, (maskH - 1) * maskW)] ?? 0,
        raw[Math.max(0, maskH * maskW - 1)] ?? 0,
      ];
      const cornerAvg =
        sampleCorners.reduce((sum, v) => sum + v, 0) / sampleCorners.length;
      const centerIdx =
        Math.floor(maskH / 2) * maskW + Math.floor(maskW / 2);
      const centerVal = raw[centerIdx] ?? 0;

      // If corners look strongly "foreground" and center looks empty, invert cleanly
      const invert = cornerAvg > 0.72 && centerVal < 0.35;
      for (let i = 0; i < raw.length; i += 1) {
        fgRaw[i] = invert ? 1 - raw[i] : raw[i];
      }
    }

    return resizeConfidenceMap(fgRaw, maskW, maskH, canvas.width, canvas.height);
  } finally {
    result.close();
  }
}
