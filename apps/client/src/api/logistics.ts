import type {
  BuildingCommandResponse,
  ConvoyScheduleRequest,
  ConvoyScheduleResponse,
  ConvoyListResponse,
  ConvoyResponse,
  ConvoyRouteResponse,
  GoodsSource,
  GoodsSourceChoice,
  IntelligenceResponse,
  MarketHistoryResponse,
  MarketOrderRequest,
  MarketOrderResponse,
  MarketRange,
  MarketResponse,
  MoveStockRequest,
  OwnedBuildingResponse,
  SendConvoyRequest,
  SetLinksRequest,
  SetLogisticsRequest,
} from '@vanguard/shared';
import { apiRequest } from './http';

export const setCrop = (buildingId: string, cropId: string) =>
  apiRequest<OwnedBuildingResponse>('POST', `/api/buildings/${buildingId}/crop`, { cropId });

/** Whether a warehouse collects from the buildings around it, and supplies them. */
export const setLogistics = (warehouseId: string, settings: SetLogisticsRequest) =>
  apiRequest<OwnedBuildingResponse>('POST', `/api/buildings/${warehouseId}/logistics`, settings);

/** Which stores a building delivers to and draws from. */
export const setLinks = (buildingId: string, links: SetLinksRequest) =>
  apiRequest<OwnedBuildingResponse>('POST', `/api/buildings/${buildingId}/links`, links);

/** Between a warehouse and the main inventory, at once. */
export const moveStock = (warehouseId: string, request: MoveStockRequest) =>
  apiRequest<BuildingCommandResponse>('POST', `/api/buildings/${warehouseId}/stock`, request);

/** Orders take their goods from here from now on. */
export const chooseGoodsSource = (goodsFrom: GoodsSource) =>
  apiRequest<GoodsSourceChoice>('PUT', '/api/stores/paying', { goodsFrom });

export const fetchConvoys = () => apiRequest<ConvoyListResponse>('GET', '/api/convoys');

/** What the player's radio towers know about others right now. */
export const fetchIntelligence = () => apiRequest<IntelligenceResponse>('GET', '/api/intelligence');

/** How a convoy would get from one building to another. */
export const fetchConvoyRoute = (fromBuildingId: string, toBuildingId: string) =>
  apiRequest<ConvoyRouteResponse>(
    'GET',
    `/api/convoys/route?${new URLSearchParams({ fromBuildingId, toBuildingId })}`,
  );

export const sendConvoy = (request: SendConvoyRequest) =>
  apiRequest<ConvoyResponse>('POST', '/api/convoys', request);

/** Makes a convoy schedule, or changes the one with this id. */
export const saveSchedule = (id: string | null, request: ConvoyScheduleRequest) =>
  id === null
    ? apiRequest<ConvoyScheduleResponse>('POST', '/api/convoys/schedules', request)
    : apiRequest<ConvoyScheduleResponse>('PUT', `/api/convoys/schedules/${id}`, request);

export const deleteSchedule = (id: string) =>
  apiRequest<void>('DELETE', `/api/convoys/schedules/${id}`);

export const fetchMarket = () => apiRequest<MarketResponse>('GET', '/api/market');

export const fetchPriceHistory = (assetId: string, range: MarketRange) =>
  apiRequest<MarketHistoryResponse>('GET', `/api/market/${assetId}/history?range=${range}`);

export const placeOrder = (request: MarketOrderRequest) =>
  apiRequest<MarketOrderResponse>('POST', '/api/market/orders', request);
