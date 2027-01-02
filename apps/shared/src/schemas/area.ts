import { z } from 'zod';
import type { Army } from './armies';
import type { PublicBuilding } from './buildings';
import type { Convoy } from './convoys';

/**
 * Sending by area (spec 21.1). A client says what it looks at, and is then told
 * what is there and what changes. What belongs to the player is not part of
 * this: it is loaded from its own routes, wherever it is.
 */

/** More than any screen shows. */
export const MAX_WATCHED_CHUNKS = 1024;
const MAX_FOLLOWED = 4;

const chunkCoordinate = z.number().int().nonnegative().max(99_999);

export const areaRequestSchema = z.object({
  /** In chunks (see `CHUNK_SIZE`). This replaces what was watched before. */
  chunks: z.array(z.object({ x: chunkCoordinate, y: chunkCoordinate })).max(MAX_WATCHED_CHUNKS),
  /** Whether the whole world is on screen from far away: then settlements are wanted as well. */
  far: z.boolean(),
  /** What the player has selected. They are told about it wherever it goes. */
  follow: z.array(z.string().uuid()).max(MAX_FOLLOWED),
  /** The client knows nothing (any more): tell it everything again. */
  fresh: z.boolean(),
});
export type AreaRequest = z.infer<typeof areaRequestSchema>;

/** Settlements are counted in squares of this many tiles a side. */
export const SETTLEMENT_BLOCK_SIZE = 4;

/** What one player has in a square of the map, for those who look from far away. */
export interface SettlementPart {
  ownerId: string;
  colour: number;
  count: number;
  /** In tiles: a capital in it, or else the middle of its buildings. */
  x: number;
  y: number;
  /** Set if there is a working capital. */
  capital?: { name: string | null };
  damaged?: true;
}

export interface SettlementBlock {
  /** In blocks, not in tiles. */
  x: number;
  y: number;
  /** Without the player's own buildings. Empty once nothing is left. */
  parts: SettlementPart[];
}

export interface TerritoryOwner {
  id: string;
  name: string;
  colour: number;
}

/** Whose land is whose (spec 6.4), in zones: the chunks of the map. */
export interface TerritoryUpdate {
  /** These are all zones with land. Otherwise only those that have changed. */
  all: boolean;
  owners: TerritoryOwner[];
  zones: {
    /** In chunks, not in tiles. */
    x: number;
    y: number;
    /**
     * Pairs, for the `CHUNK_SIZE` x `CHUNK_SIZE` tiles row by row: how many tiles,
     * and whose. 0 is nobody, 1 the first of `owners`.
     */
    runs: number[];
  }[];
}

/** What a client has to change about what it knows. */
export interface AreaUpdate {
  /** Forget everything that came before. */
  fresh: boolean;
  /** New or changed, of other players. */
  buildings: PublicBuilding[];
  armies: Army[];
  convoys: Convoy[];
  /** Out of sight, or no longer there. */
  gone: string[];
  /** Battles to load again. */
  battles: string[];
  /** What changed of the player's own, to load again. */
  own: { buildings: { id: string; buildingType: string }[]; armies: boolean; convoys: boolean };
  /** `all` if these are all there are. Only while looking from far away. */
  settlements: { all: boolean; blocks: SettlementBlock[] } | null;
  /** Of the whole world, wherever the client looks: borders are no secret. */
  territory: TerritoryUpdate | null;
}

/**
 * What a player has to know about the whole world before placing a building
 * (spec 20.2), besides whose land is whose: how many there are of what is rare.
 */
export interface ClaimsResponse {
  /** How many stand in the world, for building types that have a limit per world. */
  standing: Record<string, number>;
}
