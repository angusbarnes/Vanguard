import type {
  ArmyResponse,
  BattleDetailResponse,
  BattleListResponse,
  JoinBattleRequest,
} from '@vanguard/shared';
import { apiRequest } from './http';

/** What the player may want to see, or only some. */
export const fetchBattles = (ids?: readonly string[]) =>
  apiRequest<BattleListResponse>('GET', `/api/battles${ids ? `?ids=${ids.join()}` : ''}`);

export const fetchBattle = (id: string) =>
  apiRequest<BattleDetailResponse>('GET', `/api/battles/${id}`);

export const honorGrave = (id: string) => apiRequest<void>('POST', `/api/battles/${id}/honor`);

export const joinBattle = (id: string, request: JoinBattleRequest) =>
  apiRequest<ArmyResponse>('POST', `/api/battles/${id}/join`, request);
