import { useEffect } from 'react';
import { reachOf } from '../game/abilities';
import { legOf } from '../game/armies';
import { forceOf, sideColour } from '../game/battles';
import type { GameBridge } from '../game/bridge';
import { playerColour } from '../game/colours';
import { fullAt, healthOf } from '../game/contents';
import { buildingDefinition } from '../game/definitions';
import { productOf, supplyLines } from '../game/links';
import type { GameState } from './useGame';

/** Tells the map what there is to draw, whenever it changes. */
export function useMapView(bridge: GameBridge, game: GameState, playerId: string): void {
  const {
    worldBuildings,
    land,
    settlements,
    ownBuildings,
    armies,
    convoys,
    battles,
    clock,
    isHonored,
  } = game;
  const { schedules } = game;

  useEffect(() => {
    const own = new Map(ownBuildings.map((b) => [b.id, b]));
    const privateView = (id: string) => {
      const b = own.get(id);
      const garrison = b?.defensive && buildingDefinition(b.buildingType)?.garrison;
      return {
        fullAt: b ? fullAt(b) : null,
        defensiveRadius: garrison ? garrison.defensiveRadius : null,
        makes: b ? productOf(b) : null,
      };
    };
    bridge.emit(
      'view.buildings',
      worldBuildings.map((b) => {
        const definition = buildingDefinition(b.buildingType);
        return {
          id: b.id,
          buildingType: b.buildingType,
          name: b.name,
          x: b.x,
          y: b.y,
          ownerId: b.ownerId,
          own: b.ownerId === playerId,
          colour: playerColour(b.ownerColour),
          underConstruction: b.status === 'under_construction',
          construction: {
            startsAt: Date.parse(b.constructionStartedAt),
            completesAt: Date.parse(b.constructionCompletesAt),
          },
          repair:
            b.repairStartedAt && b.repairCompletesAt
              ? {
                  startsAt: Date.parse(b.repairStartedAt),
                  completesAt: Date.parse(b.repairCompletesAt),
                }
              : null,
          radius: (b.status === 'active' && definition?.effects?.supportRadius) || null,
          reach: b.status === 'active' ? reachOf(definition) : null,
          health: healthOf(b),
          ...privateView(b.id),
        };
      }),
    );
  }, [bridge, worldBuildings, ownBuildings, playerId]);

  useEffect(() => bridge.emit('view.land', land), [bridge, land]);

  useEffect(() => {
    bridge.emit('view.links', supplyLines(ownBuildings, schedules));
  }, [bridge, ownBuildings, schedules]);

  useEffect(() => {
    bridge.emit(
      'view.settlements',
      settlements.flatMap((block) =>
        block.parts.map((p) => ({
          id: `${p.ownerId}/${block.x},${block.y}`,
          x: p.x,
          y: p.y,
          ownerId: p.ownerId,
          own: false,
          colour: playerColour(p.colour),
          count: p.count,
          isCapital: p.capital !== undefined,
          name: p.capital?.name ?? null,
          damaged: p.damaged === true,
        })),
      ),
    );
  }, [bridge, settlements]);

  useEffect(() => {
    if (clock) bridge.emit('view.clock', clock);
  }, [bridge, clock]);

  useEffect(() => {
    bridge.emit(
      'view.armies',
      armies.map((a) => ({
        id: a.id,
        own: a.ownerId === playerId,
        colour: playerColour(a.ownerColour),
        size: a.size,
        leg: legOf(a),
        inBattle: a.battleId !== null,
      })),
    );
  }, [bridge, armies, playerId]);

  useEffect(() => {
    bridge.emit(
      'view.convoys',
      convoys.map((c) => ({
        id: c.id,
        own: c.ownerId === playerId,
        colour: playerColour(c.ownerColour),
        leg: legOf(c),
      })),
    );
  }, [bridge, convoys, playerId]);

  useEffect(() => {
    bridge.emit(
      'view.battles',
      battles
        .filter((b) => !b.completedAt)
        .map((b) => {
          const force = (side: 1 | 2) => ({
            size: forceOf(b, side),
            colour: sideColour(b, side, playerId),
          });
          return { id: b.id, location: b.location, forces: [force(1), force(2)] as const };
        }),
    );
  }, [bridge, battles, playerId]);

  useEffect(() => {
    bridge.emit(
      'view.graves',
      battles
        .filter((b) => b.completedAt && !isHonored(b))
        .map(({ id, location }) => ({ id, location })),
    );
  }, [bridge, battles, isHonored]);
}
