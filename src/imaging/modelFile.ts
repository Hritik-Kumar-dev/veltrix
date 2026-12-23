/**
 * Fetches model files once and keeps them on this device. Large ones come in pieces that are stored
 * as they arrive, so a dropped connection or a closed tab never starts the download over.
 */

const CACHE = 'veltrix-models';
const PIECE = 4 * 1024 * 1024;
const TRIES = 6;

export interface ModelFile {
  name: string;
  url: string;
  bytes: number;
  sha256: string;
}

export const CUTOUT_MODEL: ModelFile = {
  name: 'isnet-general-fp16',
  // Pinned to one revision: the file behind this address can never change.
  url: 'https://huggingface.co/imgly/isnet-general-onnx/resolve/440dea96dd4a3b06bbbf5abec3e26569dd7ec49f/onnx/model_fp16.onnx',
  bytes: 88_152_708,
  sha256: '2eb4b5dda7ec41c617e59706e5aafa1f978c9a5f983d2518d9f0ae4d6eb04f20',
};

export const UPSCALE_MODELS = {
  photo: '/models/upscale-photo.onnx',
  drawing: '/models/upscale-drawing.onnx',
};

/** The connection failed, not the picture. */
export class DownloadError extends Error {}

const pieceKey = (file: ModelFile, i: number) => `/model-cache/${file.sha256}/${i}`;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchPiece(file: ModelFile, i: number): Promise<ArrayBuffer> {
  const from = i * PIECE;
  const to = Math.min(file.bytes, from + PIECE) - 1;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(file.url, {
        headers: { Range: `bytes=${from}-${to}` }, signal: AbortSignal.timeout(90_000),
      });
      if (response.status !== 206) throw new Error(`Model server answered ${response.status}`);
      const piece = await response.arrayBuffer();
      if (piece.byteLength !== to - from + 1) throw new Error('A piece of the model arrived incomplete');
      return piece;
    } catch (err) {
      if (attempt === TRIES) throw new DownloadError(String(err));
      await wait(500 * 2 ** attempt);
    }
  }
}

/** A small model that comes with the app. */
export async function fetchModel(url: string): Promise<Uint8Array> {
  const response = await fetch(url).catch((err) => { throw new DownloadError(String(err)); });
  if (!response.ok) throw new DownloadError(`Model server answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** The whole file, from this device where possible. `onProgress` gets the share that is here, 0 to 1. */
export async function loadModelFile(file: ModelFile, onProgress: (share: number) => void): Promise<Uint8Array> {
  const cache = await caches.open(CACHE);
  const whole = new Uint8Array(file.bytes);
  const count = Math.ceil(file.bytes / PIECE);
  const missing: number[] = [];
  let have = 0;
  for (let i = 0; i < count; i++) {
    const saved = await cache.match(pieceKey(file, i));
    if (saved) {
      whole.set(new Uint8Array(await saved.arrayBuffer()), i * PIECE);
      have++;
    } else missing.push(i);
  }

  if (missing.length) {
    onProgress(have / count);
    const next = async (): Promise<void> => {
      for (let i = missing.shift(); i !== undefined; i = missing.shift()) {
        const piece = await fetchPiece(file, i);
        whole.set(new Uint8Array(piece), i * PIECE);
        // A full disk only means downloading again next time.
        await cache.put(pieceKey(file, i), new Response(piece)).catch(() => undefined);
        onProgress(++have / count);
      }
    };
    await Promise.all([next(), next(), next()]);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', whole));
    const hex = [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    if (hex !== file.sha256) {
      await caches.delete(CACHE);
      throw new DownloadError('The model arrived damaged');
    }
  }
  return whole;
}
