import type {
  AdminMarketResponse,
  BankResponse,
  BankTransferRequest,
  EconomyResponse,
  UpdateCommodityRequest,
  UpdateWorldSettingsRequest,
  WorldSettingsResponse,
} from '@vanguard/shared';
import { apiRequest } from './http';

export const fetchBank = () => apiRequest<BankResponse>('GET', '/api/bank');

/** Everything is paid from this account from now on, or from all with `AUTOMATIC`. */
export const choosePayingAccount = (accountId: string) =>
  apiRequest<BankResponse>('PUT', '/api/bank/paying', { accountId });

export const transferMoney = (request: BankTransferRequest) =>
  apiRequest<BankResponse>('POST', '/api/bank/transfers', request);

/** Administrators only, like the settings. */
export const fetchEconomy = () => apiRequest<EconomyResponse>('GET', '/api/admin/economy');

export const fetchAdminMarket = () => apiRequest<AdminMarketResponse>('GET', '/api/admin/market');

export const updateCommodity = (assetId: string, request: UpdateCommodityRequest) =>
  apiRequest<AdminMarketResponse>('PUT', `/api/admin/market/${assetId}`, request);

export const fetchWorldSettings = () =>
  apiRequest<WorldSettingsResponse>('GET', '/api/admin/settings');

export const updateWorldSettings = (request: UpdateWorldSettingsRequest) =>
  apiRequest<WorldSettingsResponse>('PUT', '/api/admin/settings', request);
