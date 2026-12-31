import { useEffect, useState } from 'react';
import { armyPosition, formatTile, tileOf } from '../game/armies';
import type { GameBridge, TileCoordinate } from '../game/bridge';
import { buildingName, gradeName, resourceName, terrainName } from '../game/definitions';
import { capitalsOf } from '../game/stores';
import { useNow, usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { Icon } from '../ui/Icon';

const PROSPECTING = 'vanguard.prospecting';

/** Buttons over the map: the way home, zooming, and what lies in the ground. */
export function MapControls({ bridge }: { bridge: GameBridge }) {
  const { game } = usePlay();
  const { showTile } = useUi();
  const [prospecting, setProspecting] = useState(() => localStorage.getItem(PROSPECTING) === 'on');
  useEffect(() => {
    bridge.emit('view.showResources', prospecting);
    localStorage.setItem(PROSPECTING, prospecting ? 'on' : 'off');
  }, [bridge, prospecting]);
  const capital = capitalsOf(game.ownBuildings)[0];
  return (
    <div className="map-controls" role="group" aria-label="Map">
      <button
        type="button"
        aria-pressed={prospecting}
        title="Show resource deposits"
        onClick={() => setProspecting((on) => !on)}
      >
        <Icon name="prospect" />
        <span className="visually-hidden">Show resource deposits</span>
      </button>
      {capital && (
        <button
          type="button"
          title="Go to your capital"
          onClick={() => {
            showTile({ x: capital.x, y: capital.y });
            bridge.emit('view.focus', { tile: capital, minZoom: 1 });
          }}
        >
          <Icon name="home" />
          <span className="visually-hidden">Go to your capital</span>
        </button>
      )}
      <button type="button" title="Whole map" onClick={() => bridge.emit('view.reset', undefined)}>
        <Icon name="world" />
        <span className="visually-hidden">Whole map</span>
      </button>
      <button
        type="button"
        className="zoom"
        title="Zoom in"
        onClick={() => bridge.emit('view.zoomStep', 1)}
      >
        <Icon name="plus" />
        <span className="visually-hidden">Zoom in</span>
      </button>
      <button
        type="button"
        className="zoom"
        title="Zoom out"
        onClick={() => bridge.emit('view.zoomStep', -1)}
      >
        <Icon name="minus" />
        <span className="visually-hidden">Zoom out</span>
      </button>
    </div>
  );
}

/** What the mouse is on. Not on touch screens, which have no pointer that hovers. */
export function HoverReadout({ bridge }: { bridge: GameBridge }) {
  const { game, world } = usePlay();
  const now = useNow();
  const [tile, setTile] = useState<TileCoordinate | null>(null);
  useEffect(() => bridge.on('tile.hovered', setTile), [bridge]);
  if (!tile) return null;
  const terrain = world.terrainAt(tile.x, tile.y);
  if (!terrain) return null;
  const building = game.worldBuildings.find((b) => b.x === tile.x && b.y === tile.y);
  const armies = game.armies.filter((a) => {
    const at = tileOf(armyPosition(a, now));
    return at.x === tile.x && at.y === tile.y;
  });
  const parts = [
    terrainName(terrain),
    ...world
      .depositsAt(tile.x, tile.y)
      .map((d) => `${resourceName(d.resourceId)} (${gradeName(d.abundanceGradeId).toLowerCase()})`),
    building && `${building.name ?? buildingName(building.buildingType)}, ${building.ownerName}`,
    ...armies.map((a) => `${a.name}, ${a.ownerName}`),
  ];
  return (
    <div className="hover-readout" aria-hidden>
      <span className="number">{formatTile(tile)}</span> {parts.filter(Boolean).join(' · ')}
    </div>
  );
}
