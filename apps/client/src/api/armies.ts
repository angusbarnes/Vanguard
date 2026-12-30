import type {
  ArmyListResponse,
  ArmyResponse,
  CreateArmyRequest,
  MoveArmyRequest,
  TransferArmyUnitsRequest,
} from '@vanguard/shared';
import { apiRequest } from './http';

export const fetchArmies = () => apiRequest<ArmyListResponse>('GET', '/api/armies');

export const createArmy = (request: CreateArmyRequest) =>
  apiRequest<ArmyResponse>('POST', '/api/armies', request);

export const transferArmyUnits = (request: TransferArmyUnitsRequest) =>
  apiRequest<ArmyListResponse>('POST', '/api/armies/transfer', request);

export const moveArmy = (id: string, destination: MoveArmyRequest) =>
  apiRequest<ArmyResponse>('POST', `/api/armies/${id}/move`, destination);

export const pursueArmy = (id: string, targetArmyId: string) =>
  apiRequest<ArmyResponse>('POST', `/api/armies/${id}/pursue`, { targetArmyId });

export const stopArmy = (id: string) => apiRequest<ArmyResponse>('POST', `/api/armies/${id}/stop`);
