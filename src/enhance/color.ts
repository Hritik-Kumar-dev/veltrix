/** Colour correction on raw pixels. Pure, so the live preview and the final image come out the same. */

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, not premultiplied. */
  data: Uint8ClampedArray;
}

/** All from -100 to 100 with 0 for no change, except `sharpen`, from 0 to 100. */
export interface ColorSettings {
  brightness: number;
  contrast: number;
  color: number;
  warmth: number;
  sharpen: number;
  /** Stretch dull tones to the full range and take out a colour cast, measured from the image. */
  auto: boolean;
}

export const NO_COLOR: ColorSettings = { brightness: 0, contrast: 0, color: 0, warmth: 0, sharpen: 0, auto: false };
/** What one click on "Enhance" does. */
export const AUTO_COLOR: ColorSettings = { ...NO_COLOR, auto: true, color: 10, sharpen: 30 };

/** What `auto` found: per channel, the value that becomes black, the one that becomes white, and the midtone curve. */
export interface Levels {
  low: [number, number, number];
  high: [number, number, number];
  gamma: number;
}

const CLIP = 0.004;
/** Tones are never stretched further than this: beyond it, noise and JPEG blocks show. */
const MAX_STRETCH = 1.9;
/** How much of a measured colour cast is taken out. All of it would turn a red poster grey. */
const CAST = 0.6;

function percentile(histogram: Uint32Array, total: number, share: number): number {
  let sum = 0;
  for (let v = 0; v < 256; v++) {
    sum += histogram[v];
    if (sum > total * share) return v;
  }
  return 255;
}

export function measureLevels({ data }: Pixels): Levels {
  const channels = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  const luma = new Uint32Array(256);
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    total++;
    for (let c = 0; c < 3; c++) channels[c][data[i + c]]++;
    luma[(data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8]++;
  }
  if (!total) return { low: [0, 0, 0], high: [255, 255, 255], gamma: 1 };

  const darkest = percentile(luma, total, CLIP);
  const brightest = percentile(luma, total, 1 - CLIP);
  // A picture of few tones is stretched no further than allowed, sharing the spare range between both ends.
  const spare = Math.max(0, 255 / MAX_STRETCH - (brightest - darkest));
  const below = spare * (darkest / Math.max(1, darkest + 255 - brightest));
  const low = Math.max(0, darkest - below);
  const high = Math.min(255, brightest + spare - below);
  const ends = (share: number, whole: number) => channels.map((h) => {
    const own = percentile(h, total, share);
    // Channels that differ wildly are the picture's own colours, not a cast.
    const cast = Math.max(-28, Math.min(28, own - whole));
    return Math.max(0, Math.min(255, whole + cast * CAST));
  }) as [number, number, number];
  const lows = ends(CLIP, low);
  const highs = ends(1 - CLIP, high);

  // Lift pictures that are dark overall, and only a little calm ones that are washed out.
  const middle = (percentile(luma, total, 0.5) - low) / Math.max(1, high - low);
  const gamma = middle > 0.02 && middle < 0.98 ? Math.log(0.46) / Math.log(middle) : 1;
  return { low: lows, high: highs, gamma: Math.max(0.72, Math.min(1.12, 1 + (gamma - 1) * 0.5)) };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** One lookup table per channel for everything that treats the channels separately. */
function toneTables(settings: ColorSettings, levels: Levels | null): Uint8ClampedArray[] {
  const { brightness, contrast, warmth } = settings;
  const lift = Math.pow(2, -brightness / 100);
  const slope = contrast / 100;
  const tint = [warmth * 0.0016, 0, -warmth * 0.0016];
  return [0, 1, 2].map((c) => {
    const table = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) {
      let v = i / 255;
      if (levels) v = Math.pow(clamp01((i - levels.low[c]) / Math.max(1, levels.high[c] - levels.low[c])), levels.gamma);
      v = clamp01(v * (1 + tint[c]));
      v = Math.pow(v, lift);
      // An S-curve keeps black black and white white, so nothing is cut off.
      const curve = v * v * (3 - 2 * v);
      v = slope >= 0 ? v + (curve - v) * slope * 1.2 : v + (0.5 - v) * -slope * 0.6;
      table[i] = Math.round(clamp01(v) * 255);
    }
    return table;
  });
}

/** Change `pixels` in place. `levels` must come from the whole image when working on a part or a preview. */
export function applyColor(pixels: Pixels, settings: ColorSettings, levels: Levels = measureLevels(pixels)): void {
  const { data } = pixels;
  const [r, g, b] = toneTables(settings, settings.auto ? levels : null);
  const color = settings.color / 100;
  for (let i = 0; i < data.length; i += 4) {
    let red = r[data[i]];
    let green = g[data[i + 1]];
    let blue = b[data[i + 2]];
    if (color) {
      const grey = red * 0.299 + green * 0.587 + blue * 0.114;
      const spread = (Math.max(red, green, blue) - Math.min(red, green, blue)) / 255;
      // Strong colours are already strong: push the weak ones, so that skin and logos stay believable.
      const k = 1 + (color > 0 ? color * 1.3 * (1 - spread) : color);
      red = grey + (red - grey) * k;
      green = grey + (green - grey) * k;
      blue = grey + (blue - grey) * k;
    }
    data[i] = red;
    data[i + 1] = green;
    data[i + 2] = blue;
  }
}

/**
 * Unsharp mask on brightness only, which leaves no coloured fringes. `radius` is in pixels, so give
 * it in step with the size of the image. Weak detail, which is mostly noise, is left alone.
 */
export function sharpen({ width, height, data }: Pixels, amount: number, radius: number): void {
  if (amount <= 0 || width < 3 || height < 3) return;
  const luma = new Float32Array(width * height);
  for (let i = 0; i < luma.length; i++) luma[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
  const soft = blur(luma, width, height, Math.max(1, Math.round(radius)));
  const strength = (amount / 100) * 1.4;
  for (let i = 0; i < luma.length; i++) {
    const detail = luma[i] - soft[i];
    const size = Math.abs(detail);
    if (size < 1.5) continue;
    // Fades in from the noise floor, and stops short of the white halos strong edges would get.
    const change = Math.sign(detail) * Math.min(26, (size - 1.5) * strength);
    data[i * 4] += change;
    data[i * 4 + 1] += change;
    data[i * 4 + 2] += change;
  }
}

/** Two box blurs, close to a Gaussian and as fast for any radius. */
export function blur(source: Float32Array, width: number, height: number, radius: number): Float32Array {
  let from = source;
  for (let pass = 0; pass < 2; pass++) {
    const across = new Float32Array(from.length);
    const down = new Float32Array(from.length);
    const size = radius * 2 + 1;
    for (let y = 0; y < height; y++) {
      const row = y * width;
      let sum = from[row] * radius;
      for (let x = 0; x <= radius; x++) sum += from[row + Math.min(width - 1, x)];
      for (let x = 0; x < width; x++) {
        across[row + x] = sum / size;
        sum += from[row + Math.min(width - 1, x + radius + 1)] - from[row + Math.max(0, x - radius)];
      }
    }
    const sums = new Float32Array(width);
    for (let x = 0; x < width; x++) sums[x] = across[x] * radius;
    for (let y = 0; y <= radius; y++) for (let x = 0, row = Math.min(height - 1, y) * width; x < width; x++) sums[x] += across[row + x];
    for (let y = 0; y < height; y++) {
      const add = Math.min(height - 1, y + radius + 1) * width;
      const drop = Math.max(0, y - radius) * width;
      for (let x = 0; x < width; x++) {
        down[y * width + x] = sums[x] / size;
        sums[x] += across[add + x] - across[drop + x];
      }
    }
    from = down;
  }
  return from;
}

/** Everything the sliders do, in order. */
export function correct(pixels: Pixels, settings: ColorSettings, levels?: Levels, radius = 1): void {
  applyColor(pixels, settings, levels);
  sharpen(pixels, settings.sharpen, radius);
}

export const isNeutral = (s: ColorSettings): boolean =>
  !s.auto && !s.brightness && !s.contrast && !s.color && !s.warmth && !s.sharpen;
