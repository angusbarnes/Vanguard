import type { TileBounds, TileDetail, WorldSummary, WorldTilesResponse } from '@vanguard/shared';
import { apiRequest } from './http';

export function fetchWorld(): Promise<WorldSummary> {
  return apiRequest<WorldSummary>('GET', '/api/world');
}

export function fetchWorldTiles(bounds?: TileBounds): Promise<WorldTilesResponse> {
  const query = bounds
    ? `?${new URLSearchParams({
        x: String(bounds.x),
        y: String(bounds.y),
        width: String(bounds.width),
        height: String(bounds.height),
      })}`
    : '';
  return apiRequest<WorldTilesResponse>('GET', `/api/world/tiles${query}`);
}

export function fetchTileDetail(x: number, y: number): Promise<TileDetail> {
  return apiRequest<TileDetail>('GET', `/api/world/tiles/${x}/${y}`);
}
