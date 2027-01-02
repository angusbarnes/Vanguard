import { z } from 'zod';
import { buyMaterialsSchema } from './market';
import { assetBalancesSchema } from './assets';
import { definitionIdSchema } from './definitions';

/** Research API contracts (spec 20.8). All timestamps are game time (ISO 8601). */

export const researchResponseSchema = z.object({
  completed: z.array(z.object({ researchId: z.string(), completedAt: z.string() })),
  project: z
    .object({
      researchId: z.string(),
      startedAt: z.string(),
      /** Progress made before `countedFrom`, in the engine's fine unit. */
      bankedProgress: z.number(),
      countedFrom: z.string(),
      /** Null while no university works on it. */
      completesAt: z.string().nullable(),
    })
    .nullable(),
  /**
   * The projects that follow, in their order, with the moment each is expected
   * to be finished. Null while no university works.
   */
  queue: z.array(z.object({ researchId: z.string(), completesAt: z.string().nullable() })),
  /**
   * Every undamaged university, including unfinished ones, with the moment it
   * starts contributing. Progress at any time follows from this and the
   * project, using the engine's `researchPointsAt`.
   */
  universities: z.array(z.object({ activeFrom: z.string(), pointsPerHour: z.number() })),
});

export const startResearchRequestSchema = z.object({
  researchId: definitionIdSchema,
  buy: buyMaterialsSchema.optional(),
});

export const startResearchResponseSchema = z.object({
  research: researchResponseSchema,
  balances: assetBalancesSchema,
});

export type ResearchResponse = z.infer<typeof researchResponseSchema>;
export type StartResearchRequest = z.infer<typeof startResearchRequestSchema>;
export type StartResearchResponse = z.infer<typeof startResearchResponseSchema>;
