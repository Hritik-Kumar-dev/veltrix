/// <reference lib="webworker" />
/** Runs the border search off the main thread so the editor never stalls. */

import { findQuad, refineQuad } from './quadSearch.ts';
import { peelMargin } from './peelMargin.ts';
import type { QuadMatch, QuadSearchOptions, Raster } from './quadSearch.ts';
import type { Quad } from './geometry.ts';

export type DetectRequest =
  | { id: number; kind: 'find'; raster: Raster; options: QuadSearchOptions }
  | { id: number; kind: 'refine'; raster: Raster; quad: Quad; reach: number; peel: boolean };

export type DetectResponse =
  | { id: number; result: QuadMatch | Quad | null }
  | { id: number; error: string };

function run(request: DetectRequest): QuadMatch | Quad | null {
  if (request.kind === 'find') return findQuad(request.raster, request.options);
  const { raster, quad, reach } = request;
  const outline = refineQuad(raster, quad, reach);
  return request.peel ? peelMargin(raster, outline) : outline;
}

self.onmessage = ({ data }: MessageEvent<DetectRequest>) => {
  let response: DetectResponse;
  try {
    response = { id: data.id, result: run(data) };
  } catch (err) {
    response = { id: data.id, error: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(response);
};
