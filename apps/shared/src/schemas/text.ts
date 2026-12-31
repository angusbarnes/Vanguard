import { z } from 'zod';

/** A short line of text that others will see, with superfluous spaces removed. May be empty. */
export const visibleTextSchema = (maxLength: number) =>
  z
    .string()
    .transform((s) => s.trim().replace(/ +/g, ' '))
    .pipe(
      z
        .string()
        .max(maxLength, `At most ${maxLength} characters`)
        .regex(/^\P{C}*$/u, 'Use only visible characters'),
    );
