import type {
  AcceptTradeRequest,
  CreateTradeOrderRequest,
  CreateTradeRequest,
  PlayerListResponse,
  TradeListResponse,
  TradeOrderListResponse,
  TradeResponse,
} from '@vanguard/shared';
import { apiRequest } from './http';

export const fetchTrades = () => apiRequest<TradeListResponse>('GET', '/api/trades');

export const fetchPlayers = () => apiRequest<PlayerListResponse>('GET', '/api/players');

export const createTrade = (request: CreateTradeRequest) =>
  apiRequest<TradeResponse>('POST', '/api/trades', request);

export const acceptTrade = (id: string, request: AcceptTradeRequest) =>
  apiRequest<TradeResponse>('POST', `/api/trades/${id}/accept`, request);

export const fetchTradeOrders = () =>
  apiRequest<TradeOrderListResponse>('GET', '/api/trade-orders');

export const createTradeOrder = (request: CreateTradeOrderRequest) =>
  apiRequest('POST', '/api/trade-orders', request);

export const removeTradeOrder = (id: string) => apiRequest('DELETE', `/api/trade-orders/${id}`);

/** Takes back an own offer, or turns down one that was received. */
export const closeTrade = (id: string, how: 'cancel' | 'decline') =>
  apiRequest<TradeResponse>('POST', `/api/trades/${id}/${how}`, {});
