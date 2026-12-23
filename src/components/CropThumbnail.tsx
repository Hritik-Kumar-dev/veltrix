import { useEffect, useRef } from 'react';
import { loadImage } from '../autoCrop/imageView';
import type { Crop } from '../core/crop';
import { renderCrop } from '../core/renderCrop';

export function CropThumbnail({ src, crop }: { src: string; crop: Crop }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let current = true;
    loadImage(src).then((img) => {
      const canvas = ref.current;
      if (!current || !canvas) return;
      const result = renderCrop(img, crop, 160);
      canvas.width = result.width;
      canvas.height = result.height;
      canvas.getContext('2d')?.drawImage(result, 0, 0);
    }, () => {});
    return () => { current = false; };
  }, [src, crop]);
  return <canvas ref={ref} />;
}
