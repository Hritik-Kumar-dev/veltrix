import { useEffect, useRef } from 'react';
import { getCell, unpackGrid } from './bitGrid';

const PX = 3;

/** Stripes over the part of a sheet that is printed already. */
export function UsedPaper({ used }: { used: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const grid = unpackGrid(used);
    canvas.width = grid.width * PX;
    canvas.height = grid.height * PX;
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(canvas.width, canvas.height);
    for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
      if (!getCell(grid, Math.floor(x / PX), Math.floor(y / PX))) continue;
      const at = (y * canvas.width + x) * 4;
      image.data.fill(110, at, at + 3);
      image.data[at + 3] = (x + y) % 12 < 4 ? 130 : 40;
    }
    ctx.putImageData(image, 0, 0);
  }, [used]);
  return <canvas ref={ref} className="page-used" role="img" aria-label="Part of the sheet that is printed already" />;
}
