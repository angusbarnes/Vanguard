/**
 * Levels of detail of the map (spec 17.2), by zoom:
 * - near: everything.
 * - middle: no resource icons, builders or small name plates.
 * - far: the overview of the terrain, and one symbol for each group of buildings.
 */
export type Detail = 'near' | 'middle' | 'far';

export const NEAR_MIN_ZOOM = 0.5;
/** Closer than this, the map is made of tiles, which the client needs in detail. */
export const TILES_MIN_ZOOM = 0.25;

export const detailAt = (zoom: number): Detail =>
  zoom >= NEAR_MIN_ZOOM ? 'near' : zoom >= TILES_MIN_ZOOM ? 'middle' : 'far';
