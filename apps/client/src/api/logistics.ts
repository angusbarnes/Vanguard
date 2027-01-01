import type {
  BuildingCommandResponse,
  ConvoyListResponse,
  ConvoyResponse,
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
  SetLogisticsRequest,
} from '@vanguard/shared';
import { apiRequest } from './http';

export const setCrop = (buildingId: string, cropId: string) =>
  apiRequest<OwnedBuildingResponse>('POST', `/api/buildings/${buildingId}/crop`, { cropId });

/** Whether a warehouse collects from the buildings around it, and supplies them. */
export const setLogistics = (warehouseId: string, settings: SetLogisticsRequest) =>
  apiRequest<OwnedBuildingResponse>('POST', `/api/buildings/${warehouseId}/logistics`, settings);

/** Between a warehouse and the main inventory, at once. */
export const moveStock = (warehouseId: string, request: MoveStockRequest) =>
  apiRequest<BuildingCommandResponse>('POST', `/api/buildings/${warehouseId}/stock`, request);

/** Orders take their goods from here from now on. */
export const chooseGoodsSource = (goodsFrom: GoodsSource) =>
  apiRequest<GoodsSourceChoice>('PUT', '/api/stores/paying', { goodsFrom });

export const fetchConvoys = () => apiRequest<ConvoyListResponse>('GET', '/api/convoys');

/** What the player's radio towers know about others right now. */
export const fetchIntelligence = () => apiRequest<IntelligenceResponse>('GET', '/api/intelligence');

export const sendConvoy = (request: SendConvoyRequest) =>
  apiRequest<ConvoyResponse>('POST', '/api/convoys', request);

export const fetchMarket = () => apiRequest<MarketResponse>('GET', '/api/market');

export const fetchPriceHistory = (assetId: string, range: MarketRange) =>
  apiRequest<MarketHistoryResponse>('GET', `/api/market/${assetId}/history?range=${range}`);

export const placeOrder = (request: MarketOrderRequest) =>
  apiRequest<MarketOrderResponse>('POST', '/api/market/orders', request);
