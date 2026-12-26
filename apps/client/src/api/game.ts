import type {
  AssetAmounts,
  BuildingListResponse,
  ClockState,
  CollectResponse,
  ConstructBuildingRequest,
  ConstructBuildingResponse,
  PlayerAssetsResponse,
  TransactionsResponse,
  UpdateClockRequest,
} from '@vanguard/shared';
import { apiRequest } from './http';

export const fetchAssets = () => apiRequest<PlayerAssetsResponse>('GET', '/api/assets');

export const fetchTransactions = (cursor?: number) =>
  apiRequest<TransactionsResponse>(
    'GET',
    `/api/assets/transactions${cursor ? `?cursor=${cursor}` : ''}`,
  );

export const fetchOwnBuildings = () => apiRequest<BuildingListResponse>('GET', '/api/buildings');

export const constructBuilding = (request: ConstructBuildingRequest) =>
  apiRequest<ConstructBuildingResponse>('POST', '/api/buildings', request);

export const collectFromBuilding = (id: string, assets?: AssetAmounts) =>
  apiRequest<CollectResponse>('POST', `/api/buildings/${id}/collect`, assets ? { assets } : {});

/** Collects everywhere, or only within range of one capital. */
export const collectFromAll = (capitalId?: string) =>
  apiRequest<CollectResponse>('POST', '/api/buildings/collect-all', capitalId ? { capitalId } : {});

/** Administrators only. */
export const updateClock = (change: UpdateClockRequest) =>
  apiRequest<ClockState>('PUT', '/api/admin/clock', change);
