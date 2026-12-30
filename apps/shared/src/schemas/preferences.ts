import { z } from 'zod';
import { definitionIdSchema } from './definitions';

/** Choices that follow a player to every device (spec 20.1). */

export const MAX_PINNED_RESOURCES = 3;
export const DEFAULT_PINNED_RESOURCES: readonly string[] = ['wood', 'iron', 'copper'];

export const preferencesSchema = z.object({
  /** Resources and goods in the top bar, the one pinned longest ago first. */
  pinnedResources: z
    .array(definitionIdSchema)
    .max(MAX_PINNED_RESOURCES)
    .refine((ids) => new Set(ids).size === ids.length, 'Pin each resource once'),
});

export type Preferences = z.infer<typeof preferencesSchema>;
