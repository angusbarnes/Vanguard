import type { AssetManifest } from './manifest';

/**
 * Sheets that are drawn in the colour of a player. They lose their own colours
 * first, so that art of any colour can be used for them, and are then tinted:
 * white becomes the player's colour and black stays black.
 */
export const TINTED_SHEETS = [
  'armies',
  'convoys',
  'builders',
] as const satisfies readonly (keyof AssetManifest)[];

export const isTinted = (sheet: string): boolean =>
  (TINTED_SHEETS as readonly string[]).includes(sheet);

/** A copy without colours. Its lightest pixel is white, so that tints come out bright. */
export function greyscale(image: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot draw on a canvas');
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  toGrey(pixels.data);
  context.putImageData(pixels, 0, 0);
  return canvas;
}

/** Changes RGBA values in place. */
export function toGrey(data: Uint8ClampedArray): void {
  const lightness = (i: number) =>
    0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
  let lightest = 1;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]) lightest = Math.max(lightest, lightness(i));
  }
  for (let i = 0; i < data.length; i += 4) {
    data.fill((lightness(i) * 255) / lightest, i, i + 3);
  }
}
