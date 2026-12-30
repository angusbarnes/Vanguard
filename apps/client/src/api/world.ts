import type {
  ClockTimeline,
  PublicBuildingListResponse,
  TileBounds,
  WorldSummary,
  WorldTilesResponse,
} from '@vanguard/shared';
import { apiRequest } from './http';

export function fetchWorld(): Promise<WorldSummary> {
  return apiRequest<WorldSummary>('GET', '/api/world');
}

export function fetchTimeline(): Promise<ClockTimeline> {
  return apiRequest<ClockTimeline>('GET', '/api/world/timeline');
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

export function fetchWorldBuildings(): Promise<PublicBuildingListResponse> {
  return apiRequest<PublicBuildingListResponse>('GET', '/api/world/buildings');
}
