import type {
  AcceptTradeRequest,
  CreateTradeRequest,
  PlayerListResponse,
  TradeListResponse,
  TradeResponse,
} from '@vanguard/shared';
import { apiRequest } from './http';

export const fetchTrades = () => apiRequest<TradeListResponse>('GET', '/api/trades');

export const fetchPlayers = () => apiRequest<PlayerListResponse>('GET', '/api/players');

export const createTrade = (request: CreateTradeRequest) =>
  apiRequest<TradeResponse>('POST', '/api/trades', request);

export const acceptTrade = (id: string, request: AcceptTradeRequest) =>
  apiRequest<TradeResponse>('POST', `/api/trades/${id}/accept`, request);

/** Takes back an own offer, or turns down one that was received. */
export const closeTrade = (id: string, how: 'cancel' | 'decline') =>
  apiRequest<TradeResponse>('POST', `/api/trades/${id}/${how}`, {});
