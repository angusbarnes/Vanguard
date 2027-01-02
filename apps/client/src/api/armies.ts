import type {
  ArmyListResponse,
  ArmyRouteResponse,
  ArmyResponse,
  ArmyStance,
  BombardmentTarget,
  CreateArmyRequest,
  MoveArmyRequest,
  StationArmyResponse,
  TransferArmyUnitsRequest,
} from '@vanguard/shared';
import { apiRequest } from './http';

export const fetchArmies = () => apiRequest<ArmyListResponse>('GET', '/api/armies');

/** `query` says where to: see `armyRouteQuerySchema`. */
export const fetchArmyRoutes = (query: string) =>
  apiRequest<ArmyRouteResponse>('GET', `/api/armies/routes?${query}`);

export const createArmy = (request: CreateArmyRequest) =>
  apiRequest<ArmyResponse>('POST', '/api/armies', request);

export const transferArmyUnits = (request: TransferArmyUnitsRequest) =>
  apiRequest<ArmyListResponse>('POST', '/api/armies/transfer', request);

/** An empty name asks for a random one. */
export const nameArmy = (id: string, name: string) =>
  apiRequest<ArmyResponse>('POST', `/api/armies/${id}/name`, { name });

export const moveArmy = (id: string, destination: MoveArmyRequest) =>
  apiRequest<ArmyResponse>('POST', `/api/armies/${id}/move`, destination);

export const pursueArmy = (id: string, targetArmyId: string) =>
  apiRequest<ArmyResponse>('POST', `/api/armies/${id}/pursue`, { targetArmyId });

/** Sends an army to raid a convoy. */
export const raidConvoy = (id: string, convoyId: string) =>
  apiRequest<ArmyResponse>('POST', `/api/armies/${id}/raid`, { convoyId });

/** Sends an army to an own convoy, to stay with it. */
export const escortConvoy = (id: string, convoyId: string) =>
  apiRequest<ArmyResponse>('POST', `/api/armies/${id}/escort`, { convoyId });

/** Whether an army raids every convoy of others that comes close. */
export const setRaiding = (id: string, raiding: boolean) =>
  apiRequest<ArmyResponse>('POST', `/api/armies/${id}/raiding`, { raiding });

/** Sends an army into an own building. */
export const stationArmy = (id: string, buildingId: string) =>
  apiRequest<StationArmyResponse>('POST', `/api/armies/${id}/station`, { buildingId });

export const attackBuilding = (id: string, buildingId: string) =>
  apiRequest<ArmyResponse>('POST', `/api/armies/${id}/attack`, { buildingId });

export const stopArmy = (id: string) => apiRequest<ArmyResponse>('POST', `/api/armies/${id}/stop`);

export const setArmyStance = (id: string, stance: ArmyStance) =>
  apiRequest<ArmyResponse>('POST', `/api/armies/${id}/stance`, { stance });

export const bombardArmy = (id: string, target: BombardmentTarget) =>
  apiRequest<ArmyResponse>('POST', `/api/armies/${id}/bombard`, { target });
