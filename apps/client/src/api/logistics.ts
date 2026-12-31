import type {
  BuildingCommandResponse,
  ConvoyListResponse,
  ConvoyResponse,
  MarketOrderRequest,
  MarketOrderResponse,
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

export const fetchConvoys = () => apiRequest<ConvoyListResponse>('GET', '/api/convoys');

export const sendConvoy = (request: SendConvoyRequest) =>
  apiRequest<ConvoyResponse>('POST', '/api/convoys', request);

export const fetchMarket = () => apiRequest<MarketResponse>('GET', '/api/market');

export const placeOrder = (request: MarketOrderRequest) =>
  apiRequest<MarketOrderResponse>('POST', '/api/market/orders', request);
