import { z } from 'zod';

/**
 * Schemas for data-driven game definitions.
 *
 * Definitions (terrain, resources, and later buildings, units and recipes) are
 * plain data validated by these schemas, never classes. Adding a new terrain
 * type should only ever require adding a data entry. See spec section 6.2.
 */

/** Stable, machine-readable identifier: lowercase snake_case, e.g. `iron` or `forest`. */
export const definitionIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/, 'Definition ids must be lowercase snake_case');

/**
 * How construction is permitted on a terrain.
 * - `general`: any building may be placed unless the building itself restricts its terrain.
 * - `restricted`: only buildings that explicitly list this terrain may be placed (e.g. mines on mountains).
 * - `none`: nothing may be built (e.g. water).
 */
export const constructionPolicySchema = z.enum(['general', 'restricted', 'none']);

export const terrainDefinitionSchema = z.object({
  id: definitionIdSchema,
  name: z.string().min(1),
  description: z.string(),
  constructionPolicy: constructionPolicySchema,
  /**
   * Resource definition ids that may naturally occur as deposits on this terrain.
   * Used for map validation/generation; does not by itself create deposits.
   */
  naturalResources: z.array(definitionIdSchema),
});

export const resourceCategorySchema = z.enum(['mineral', 'organic']);

export const resourceDefinitionSchema = z.object({
  id: definitionIdSchema,
  name: z.string().min(1),
  description: z.string(),
  category: resourceCategorySchema,
});

export const abundanceGradeDefinitionSchema = z.object({
  id: definitionIdSchema,
  name: z.string().min(1),
  /** Ordering from worst (lowest) to best. */
  rank: z.number().int().nonnegative(),
  /** Multiplier applied to a building's base extraction rate (spec 6.3, 7.2). */
  productionMultiplier: z.number().positive(),
});

export type ConstructionPolicy = z.infer<typeof constructionPolicySchema>;
export type TerrainDefinition = z.infer<typeof terrainDefinitionSchema>;
export type ResourceCategory = z.infer<typeof resourceCategorySchema>;
export type ResourceDefinition = z.infer<typeof resourceDefinitionSchema>;
export type AbundanceGradeDefinition = z.infer<typeof abundanceGradeDefinitionSchema>;
