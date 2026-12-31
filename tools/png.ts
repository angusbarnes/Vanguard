import { deflateSync, inflateSync } from 'node:zlib';

/**
 * Minimal RGBA canvas + PNG encoder and decoder (no dependencies) for
 * generating placeholder art. Not used at runtime.
 */
export type Rgba = [number, number, number, number];

export class PixelCanvas {
  readonly data: Uint8Array;
  /** Whole chunks of a decoded file that say how its colours are meant, to be written back. */
  colourChunks: Buffer[] = [];

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8Array(width * height * 4);
  }

  set(x: number, y: number, [r, g, b, a]: Rgba): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (Math.floor(y) * this.width + Math.floor(x)) * 4;
    // Alpha-blend over existing pixel.
    const alpha = a / 255;
    const d = this.data;
    d[i] = Math.round(r * alpha + (d[i] ?? 0) * (1 - alpha));
    d[i + 1] = Math.round(g * alpha + (d[i + 1] ?? 0) * (1 - alpha));
    d[i + 2] = Math.round(b * alpha + (d[i + 2] ?? 0) * (1 - alpha));
    d[i + 3] = Math.min(255, Math.round(a + (d[i + 3] ?? 0) * (1 - alpha)));
  }

  fillRect(x: number, y: number, w: number, h: number, colour: Rgba): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, colour);
  }

  fillCircle(cx: number, cy: number, r: number, colour: Rgba): void {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) this.set(x, y, colour);
      }
    }
  }

  /** Filled triangle via barycentric test. */
  fillTriangle(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    cx: number,
    cy: number,
    colour: Rgba,
  ): void {
    const minX = Math.floor(Math.min(ax, bx, cx));
    const maxX = Math.ceil(Math.max(ax, bx, cx));
    const minY = Math.floor(Math.min(ay, by, cy));
    const maxY = Math.ceil(Math.max(ay, by, cy));
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area;
        const w1 = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 >= 0 && w1 >= 0 && w2 >= 0) this.set(x, y, colour);
      }
    }
  }

  /** Copies another canvas over the top left corner of this one. */
  paste(other: PixelCanvas): void {
    this.colourChunks = other.colourChunks;
    for (let y = 0; y < Math.min(other.height, this.height); y++) {
      const row = other.data.subarray(y * other.width * 4, (y + 1) * other.width * 4);
      this.data.set(row.subarray(0, this.width * 4), y * this.width * 4);
    }
  }

  toPng(): Buffer {
    const raw = Buffer.alloc((this.width * 4 + 1) * this.height);
    for (let y = 0; y < this.height; y++) {
      raw[y * (this.width * 4 + 1)] = 0; // filter: none
      Buffer.from(this.data.buffer, y * this.width * 4, this.width * 4).copy(
        raw,
        y * (this.width * 4 + 1) + 1,
      );
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.width, 0);
    ihdr.writeUInt32BE(this.height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // colour type RGBA
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      ...this.colourChunks,
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]);
  }
}

/**
 * Reads a PNG of 8 bits per channel, with or without transparency and without
 * interlacing, which is what art programs write by default.
 */
export function decodePng(png: Buffer): PixelCanvas {
  let offset = 8; // The signature.
  let header: Buffer | null = null;
  const data: Buffer[] = [];
  const colour: Buffer[] = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const body = png.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') header = body;
    if (type === 'IDAT') data.push(body);
    if (['iCCP', 'sRGB', 'gAMA', 'cHRM'].includes(type)) {
      colour.push(png.subarray(offset, offset + length + 12));
    }
    offset += length + 12;
  }
  const channels = header?.[9] === 6 ? 4 : header?.[9] === 2 ? 3 : 0;
  if (!header || header[8] !== 8 || channels === 0 || header[12] !== 0) {
    throw new Error('Save the sheet as an 8-bit RGB or RGBA PNG without interlacing.');
  }
  const canvas = new PixelCanvas(header.readUInt32BE(0), header.readUInt32BE(4));
  const stride = canvas.width * channels;
  const raw = inflateSync(Buffer.concat(data));
  const pixels = Buffer.alloc(stride * canvas.height);
  for (let y = 0; y < canvas.height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      // The bytes to the left, above, and above to the left.
      const a = x >= channels ? (pixels[y * stride + x - channels] ?? 0) : 0;
      const b = y > 0 ? (pixels[(y - 1) * stride + x] ?? 0) : 0;
      const c = x >= channels && y > 0 ? (pixels[(y - 1) * stride + x - channels] ?? 0) : 0;
      const predicted =
        filter === 1
          ? a
          : filter === 2
            ? b
            : filter === 3
              ? (a + b) >> 1
              : filter === 4
                ? paeth(a, b, c)
                : 0;
      pixels[y * stride + x] = ((raw[y * (stride + 1) + 1 + x] ?? 0) + predicted) & 255;
    }
  }
  for (let i = 0; i < canvas.width * canvas.height; i++) {
    const from = i * channels;
    canvas.data.set(pixels.subarray(from, from + channels), i * 4);
    if (channels === 3) canvas.data[i * 4 + 3] = 255;
  }
  canvas.colourChunks = colour;
  return canvas;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export function hex(colour: string, alpha = 255): Rgba {
  const n = parseInt(colour.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
