import type {
  BuyMaterials,
  RemovalResponse,
  AssetAmounts,
  BuildingCommandResponse,
  BuildingListResponse,
  ClockState,
  CollectResponse,
  NameBuildingResponse,
  ConstructBuildingRequest,
  ConstructBuildingResponse,
  PlayerAssetsResponse,
  Preferences,
  ResearchResponse,
  OwnedBuildingResponse,
  StartJobRequest,
  StartResearchResponse,
  GoodsTotalsResponse,
  TransactionsResponse,
  TransferUnitsRequest,
  TransferUnitsResponse,
  UpdateClockRequest,
} from '@vanguard/shared';
import { apiRequest } from './http';

export const fetchAssets = () => apiRequest<PlayerAssetsResponse>('GET', '/api/assets');

export const fetchTransactions = (cursor?: number) =>
  apiRequest<TransactionsResponse>(
    'GET',
    `/api/assets/transactions${cursor ? `?cursor=${cursor}` : ''}`,
  );

export const fetchGoodsTotals = () => apiRequest<GoodsTotalsResponse>('GET', '/api/assets/totals');

/** All of the player's buildings, or only some. */
export const fetchOwnBuildings = (ids?: readonly string[]) =>
  apiRequest<BuildingListResponse>('GET', `/api/buildings${ids ? `?ids=${ids.join()}` : ''}`);

export const constructBuilding = (request: ConstructBuildingRequest) =>
  apiRequest<ConstructBuildingResponse>('POST', '/api/buildings', request);

export const collectFromBuilding = (id: string, assets?: AssetAmounts) =>
  apiRequest<CollectResponse>('POST', `/api/buildings/${id}/collect`, assets ? { assets } : {});

/** Sends all goods to the stores of their buildings, and the rest to the main inventory. */
export const collectFromAll = () =>
  apiRequest<CollectResponse>('POST', '/api/buildings/collect-all', {});

export const startJob = (buildingId: string, request: StartJobRequest) =>
  apiRequest<BuildingCommandResponse>('POST', `/api/buildings/${buildingId}/jobs`, request);

export const nameBuilding = (buildingId: string, name: string) =>
  apiRequest<NameBuildingResponse>('POST', `/api/buildings/${buildingId}/name`, { name });

export const setRecipe = (buildingId: string, recipeId: string | null) =>
  apiRequest<BuildingCommandResponse>('POST', `/api/buildings/${buildingId}/recipe`, { recipeId });
export const removeBuilding = (buildingId: string, how: 'cancel' | 'dismantle') =>
  apiRequest<RemovalResponse>('POST', `/api/buildings/${buildingId}/${how}`);

export const repairBuilding = (buildingId: string) =>
  apiRequest<BuildingCommandResponse>('POST', `/api/buildings/${buildingId}/repair`);

export const setDefensive = (buildingId: string, defensive: boolean) =>
  apiRequest<OwnedBuildingResponse>('POST', `/api/buildings/${buildingId}/defensive`, {
    defensive,
  });

export const transferUnits = (buildingId: string, request: TransferUnitsRequest) =>
  apiRequest<TransferUnitsResponse>('POST', `/api/buildings/${buildingId}/transfer-units`, request);

export const fetchResearch = () => apiRequest<ResearchResponse>('GET', '/api/research');

export const startResearch = (researchId: string, buy?: BuyMaterials) =>
  apiRequest<StartResearchResponse>('POST', '/api/research/start', {
    researchId,
    ...(buy && { buy }),
  });

export const fetchPreferences = () => apiRequest<Preferences>('GET', '/api/preferences');

export const savePreferences = (preferences: Preferences) =>
  apiRequest<Preferences>('PUT', '/api/preferences', preferences);

/** Administrators only. */
export const updateClock = (change: UpdateClockRequest) =>
  apiRequest<ClockState>('PUT', '/api/admin/clock', change);
