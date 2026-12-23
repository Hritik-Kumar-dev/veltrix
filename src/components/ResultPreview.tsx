import { useEffect, useRef, useState } from 'react';
import { loadImage } from '../autoCrop/imageView';
import { cropResult } from '../core/crop';
import type { Crop } from '../core/crop';
import { formatBytes, targetSize } from '../core/encode';
import { renderCrop } from '../core/renderCrop';
import type { ImageItem, ResizeCompressConfig } from '../types';

const PREVIEW_SIDE = 420;

interface Props {
  image: ImageItem;
  crop: Crop;
  config: ResizeCompressConfig;
}

/** The finished photo as it will be saved, redrawn while the crop changes. */
export function ResultPreview({ image, crop, config }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [source, setSource] = useState<HTMLImageElement | null>(null);
  const { url } = image.original;

  useEffect(() => {
    let current = true;
    loadImage(url).then((img) => { if (current) setSource(img); }, () => {});
    return () => { current = false; };
  }, [url]);

  useEffect(() => {
    if (!source) return;
    const frame = requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const result = renderCrop(source, crop, PREVIEW_SIDE);
      canvas.width = result.width;
      canvas.height = result.height;
      canvas.getContext('2d')?.drawImage(result, 0, 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [source, crop]);

  const { width, height } = cropResult(crop, image.original);
  const size = targetSize({ width: Math.round(width), height: Math.round(height) }, config);
  const saved = image.status === 'done' ? image.processed : null;

  return (
    <figure className="result">
      <div className="result-frame">
        <canvas ref={canvasRef} role="img" aria-label="Result preview" />
      </div>
      <figcaption>
        <span className="data">{saved ? `${saved.width} × ${saved.height}` : `${size.width} × ${size.height}`} px</span>
        <span className="data">{saved ? `${formatBytes(saved.blob.size)} saved` : 'Not saved yet'}</span>
      </figcaption>
    </figure>
  );
}
