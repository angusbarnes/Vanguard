import type {
  ClaimsResponse,
  ClockTimeline,
  PublicBuildingListResponse,
  WorldChunksResponse,
  WorldOverview,
  WorldSummary,
} from '@vanguard/shared';
import { apiRequest } from './http';

export function fetchWorld(): Promise<WorldSummary> {
  return apiRequest<WorldSummary>('GET', '/api/world');
}

export function fetchTimeline(): Promise<ClockTimeline> {
  return apiRequest<ClockTimeline>('GET', '/api/world/timeline');
}

export function fetchOverview(): Promise<WorldOverview> {
  return apiRequest<WorldOverview>('GET', '/api/world/overview');
}

export function fetchChunks(at: readonly { x: number; y: number }[]): Promise<WorldChunksResponse> {
  const query = at.map((c) => `${c.x}.${c.y}`).join();
  return apiRequest<WorldChunksResponse>('GET', `/api/world/chunks?at=${query}`);
}

/** Everything that a player has built, as anybody may see it. */
export function fetchBuildingsOf(playerId: string): Promise<PublicBuildingListResponse> {
  return apiRequest<PublicBuildingListResponse>('GET', `/api/world/buildings?owner=${playerId}`);
}

export function fetchClaims(): Promise<ClaimsResponse> {
  return apiRequest<ClaimsResponse>('GET', '/api/world/claims');
}
