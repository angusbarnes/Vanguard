import { expect, it } from 'vitest';
import { toGrey } from './greyscale';

it('takes the colours out, makes the lightest pixel white and leaves transparency alone', () => {
  const transparent = [255, 255, 255, 0];
  const pixels = new Uint8ClampedArray([
    ...[0, 0, 0, 255],
    ...[200, 100, 0, 255],
    ...[100, 50, 0, 128],
    ...transparent,
  ]);
  toGrey(pixels);
  expect([...pixels.slice(0, 12)]).toEqual([0, 0, 0, 255, 255, 255, 255, 255, 128, 128, 128, 128]);
  expect(pixels[15]).toBe(0);
});
