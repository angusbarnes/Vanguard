import type { Army } from '../schemas/armies';
import type { AssetBalances } from '../schemas/assets';
import type { CurrentPlayer } from '../schemas/auth';
import type { PublicBuilding } from '../schemas/buildings';
import type { Convoy } from '../schemas/convoys';
import type { ClockState } from '../schemas/clock';
import type { MarketListing } from '../schemas/market';
import type { GoodsSourceChoice } from '../schemas/paying';
import type { Preferences } from '../schemas/preferences';

/** Payload of the `session.ready` socket event. */
export interface SessionReadyPayload {
  player: CurrentPlayer;
  /** Current game time; null if no world has been imported yet. */
  clock: ClockState | null;
  /** Set while the world is catching up. Everything else has to be loaded again after that. */
  catchingUp: CatchUpState | null;
}

/** How far the world has got with what happened while the server was away. All in game time. */
export interface CatchUpState {
  from: string;
  reached: string;
  until: string;
}

export interface PlayerNotificationPayload {
  message: string;
}

/** Tells the owner to reload a building's private state (contents, current job). */
export interface PlayerBuildingChangedPayload {
  buildingId: string;
}

/** Goods, units, trophies or people went into or out of these buildings. */
export interface PlayerStocksChangedPayload {
  buildingIds: string[];
}

/** Tells the player to reload their research, which also affects production. */
export interface PlayerResearchChangedPayload {
  researchId: string;
}

export interface WorldBuildingRemovedPayload {
  buildingId: string;
}

export interface WorldArmyRemovedPayload {
  armyId: string;
}

export interface WorldConvoyRemovedPayload {
  convoyId: string;
}

/** Tells everyone to reload a battle that began, changed or ended. */
export interface WorldBattleChangedPayload {
  battleId: string;
}

/** Tells players to reload their trades. */
export interface TradeChangedPayload {
  tradeId: string;
}

export interface PlayerAssetsChangedPayload {
  balances: AssetBalances;
}

/** Tells the player to reload their trophies. */
export interface PlayerTrophyAwardedPayload {
  instanceId: string;
}

export interface PlayerGraveHonoredPayload {
  battleId: string;
}

/** Typed Socket.IO event maps shared by client and server. */
export interface ServerToClientEvents {
  'session.ready': (payload: SessionReadyPayload) => void;
  'player.notification': (payload: PlayerNotificationPayload) => void;
  /** Private: the player's balances after any change to them. */
  'player.assets.changed': (payload: PlayerAssetsChangedPayload) => void;
  /** Private: a building's contents or job changed. */
  'player.building.changed': (payload: PlayerBuildingChangedPayload) => void;
  /**
   * Private: what is in some buildings changed. The ledger sends it for every
   * movement, so that nobody has to reload all buildings when something moves.
   */
  'player.stocks.changed': (payload: PlayerStocksChangedPayload) => void;
  /** Private: the player's money moved, or they pay from another account now. */
  'player.bank.changed': (payload: Record<string, never>) => void;
  /** Private: orders take their goods from another store now. */
  'player.store.chosen': (payload: GoodsSourceChoice) => void;
  /** Private: research started or completed. */
  'player.research.changed': (payload: PlayerResearchChangedPayload) => void;
  /** Private: an offer to or from the player was made or closed. */
  'player.trade.changed': (payload: TradeChangedPayload) => void;
  /** An open listing was made or closed, which anyone can see. */
  'world.trade.changed': (payload: TradeChangedPayload) => void;
  /** Private: the player won a battle. */
  'player.trophy.awarded': (payload: PlayerTrophyAwardedPayload) => void;
  /** Private: the player changed their preferences, perhaps on another device. */
  'player.preferences.changed': (payload: Preferences) => void;
  /** Private: the player cleared a grave, perhaps on another device. */
  'player.grave.honored': (payload: PlayerGraveHonoredPayload) => void;
  /** An administrator changed the game speed or paused the game. */
  'world.clock.changed': (payload: ClockState) => void;
  /** The world is catching up, or is done with it: then `state` is null and everything is to be reloaded. */
  'world.catchup.changed': (payload: { state: CatchUpState | null }) => void;
  'world.building.created': (payload: PublicBuilding) => void;
  'world.building.completed': (payload: PublicBuilding) => void;
  /** A building was damaged or repaired, or a capital got another name. */
  'world.building.changed': (payload: PublicBuilding) => void;
  /** The building was destroyed. */
  'world.building.removed': (payload: WorldBuildingRemovedPayload) => void;
  /** A new army, new orders or another size. `units` is always null: the owner reloads. */
  'world.army.changed': (payload: Army) => void;
  /** The army was disbanded or destroyed. */
  'world.army.removed': (payload: WorldArmyRemovedPayload) => void;
  /** A convoy set out, turned or was raided. What it carries is left out: the owner reloads. */
  'world.convoy.changed': (payload: Convoy) => void;
  /** It has arrived, or nothing is left of it. */
  'world.convoy.removed': (payload: WorldConvoyRemovedPayload) => void;
  /** Somebody sold something to the market, or bought it. */
  'world.market.changed': (payload: MarketListing) => void;
  /** All prices moved by themselves, or an administrator moved one: reload them. */
  'world.market.moved': (payload: Record<string, never>) => void;
  /** An administrator changed a setting that prices or accounts depend on. */
  'world.settings.changed': (payload: Record<string, never>) => void;
  'world.battle.changed': (payload: WorldBattleChangedPayload) => void;
  /** Something that everybody should hear about. */
  'world.announcement': (payload: PlayerNotificationPayload) => void;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- no client->server events yet
export interface ClientToServerEvents {}

/** Any server event as a `{ event, payload }` pair, for handling them in one switch. */
export type RealtimeEvent = {
  [E in keyof ServerToClientEvents]: {
    event: E;
    payload: Parameters<ServerToClientEvents[E]>[0];
  };
}[keyof ServerToClientEvents];
