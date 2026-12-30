import type { TileCoordinate } from '../game/bridge';
import type { WorldMapData } from '../game/map/WorldMapData';
import { resourceName, terrainName } from '../game/definitions';

interface MapStatusBarProps {
  world: WorldMapData;
  hovered: TileCoordinate | null;
  zoom: number;
  showResources: boolean;
  onToggleResources: () => void;
  onZoomStep: (direction: 1 | -1) => void;
  onReset: () => void;
}

/** Bottom bar: hovered tile readout, zoom controls and overlay toggles. */
export function MapStatusBar(props: MapStatusBarProps) {
  const { world, hovered, zoom } = props;
  const hoveredTerrain = hovered ? world.terrainAt(hovered.x, hovered.y) : undefined;
  const hoveredDeposits = hovered ? world.depositsAt(hovered.x, hovered.y) : [];

  return (
    <footer className="status-bar">
      <span className="hover-readout">
        {hovered && hoveredTerrain ? (
          <>
            ({hovered.x}, {hovered.y}) · {terrainName(hoveredTerrain)}
            {hoveredDeposits.length > 0 &&
              ` · ${hoveredDeposits.map((d) => resourceName(d.resourceId)).join(', ')}`}
          </>
        ) : (
          <span className="muted">Drag to pan · Scroll to zoom · Click a tile · WASD / arrows</span>
        )}
      </span>
      <span className="status-spacer" />
      <label className="toggle">
        <input type="checkbox" checked={props.showResources} onChange={props.onToggleResources} />
        Prospecting Mode
      </label>
      <span className="zoom-controls">
        <button type="button" onClick={() => props.onZoomStep(-1)} aria-label="Zoom out">
          −
        </button>
        <span className="zoom-value">{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={() => props.onZoomStep(1)} aria-label="Zoom in">
          +
        </button>
        <button type="button" onClick={props.onReset}>
          Whole map
        </button>
      </span>
    </footer>
  );
}
