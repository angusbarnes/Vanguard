/**
 * Small deterministic random utilities. Game code must never use Math.random()
 * where results need to be reproducible (map generation, simulations, tests).
 */

/** mulberry32: fast seeded 32-bit PRNG returning floats in [0, 1). */
export function createRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hashes a string to a 32-bit seed (FNV-1a). */
export function seedFromString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A normally distributed number, with mean 0 and standard deviation 1. */
export const gaussian = (random: () => number): number =>
  Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

/** One of the options, each as likely as the others. */
export function pick<T>(options: readonly T[], random: () => number): T {
  const chosen = options[Math.floor(random() * options.length)];
  if (chosen === undefined) throw new Error('Nothing to choose from');
  return chosen;
}

/** Picks a key from a weight table using `random` in [0, 1). */
export function weightedPick<K extends string>(weights: Record<K, number>, random: number): K {
  const entries = Object.entries(weights) as [K, number][];
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let roll = random * total;
  for (const [key, weight] of entries) {
    roll -= weight;
    if (roll < 0) return key;
  }
  const last = entries[entries.length - 1];
  if (!last) throw new Error('weightedPick needs at least one entry');
  return last[0];
}

/**
 * Smooth 2D value noise with fractal octaves, values roughly in [0, 1].
 * Each octave uses a lattice of random values with smoothstep interpolation.
 */
export function createFractalNoise(
  seed: number,
  options: { octaves: number; baseFrequency: number; persistence: number },
): (x: number, y: number) => number {
  const octaves = Array.from({ length: options.octaves }, (_, i) => {
    const random = createRandom(seed + i * 9973);
    const lattice = new Map<string, number>();
    const valueAt = (ix: number, iy: number) => {
      const key = `${ix},${iy}`;
      let v = lattice.get(key);
      if (v === undefined) {
        v = random();
        lattice.set(key, v);
      }
      return v;
    };
    return {
      frequency: options.baseFrequency * 2 ** i,
      amplitude: options.persistence ** i,
      valueAt,
    };
  });
  const totalAmplitude = octaves.reduce((s, o) => s + o.amplitude, 0);

  return (x, y) => {
    let sum = 0;
    for (const o of octaves) {
      const fx = x * o.frequency;
      const fy = y * o.frequency;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = smoothstep(fx - x0);
      const ty = smoothstep(fy - y0);
      const top = lerp(o.valueAt(x0, y0), o.valueAt(x0 + 1, y0), tx);
      const bottom = lerp(o.valueAt(x0, y0 + 1), o.valueAt(x0 + 1, y0 + 1), tx);
      sum += lerp(top, bottom, ty) * o.amplitude;
    }
    return sum / totalAmplitude;
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (t: number) => t * t * (3 - 2 * t);
