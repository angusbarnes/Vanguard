import { trophyPropertiesSchema, type TrophyProperties, type UniqueAsset } from '@vanguard/shared';
import { definitions } from './definitions';

export interface Trophy extends TrophyProperties {
  instanceId: string;
  /** The kind of trophy. */
  assetId: string;
  /** The warehouse it is kept in; null for the main inventory. */
  buildingId: string | null;
}

/** The trophies among a player's unique assets, the latest first. */
export const trophiesIn = (assets: readonly UniqueAsset[]): Trophy[] =>
  assets
    .filter((a) => definitions.trophies.has(a.assetId))
    .flatMap(({ instanceId, assetId, buildingId, properties }) => {
      const parsed = trophyPropertiesSchema.safeParse(properties);
      return parsed.success ? [{ instanceId, assetId, buildingId, ...parsed.data }] : [];
    })
    .sort((a, b) => Date.parse(b.wonAt) - Date.parse(a.wonAt));
