import { useEffect, useState } from 'react';
import type { TileDetail } from '@vanguard/shared';
import { fetchTileDetail } from '../api/world';
import type { TileCoordinate } from '../game/bridge';
import {
  CONSTRUCTION_POLICY_LABEL,
  gradeDefinition,
  gradeName,
  resourceName,
  terrainDefinition,
  terrainName,
} from '../game/definitions';

interface TilePanelProps {
  tile: TileCoordinate;
  onClose: () => void;
}

type State =
  | { status: 'loading' }
  | { status: 'loaded'; detail: TileDetail }
  | { status: 'error'; message: string };

/**
 * Inspector for the selected tile. Details come from the server, the authority
 * on world state. Render with `key` set to the tile so each tile starts fresh.
 */
export function TilePanel({ tile, onClose }: TilePanelProps) {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    fetchTileDetail(tile.x, tile.y)
      .then((detail) => !cancelled && setState({ status: 'loaded', detail }))
      .catch((error: Error) => !cancelled && setState({ status: 'error', message: error.message }));
    return () => {
      cancelled = true;
    };
  }, [tile.x, tile.y]);

  return (
    <aside className="inspector" aria-label="Selected tile">
      <header className="inspector-header">
        <h2>
          Tile ({tile.x}, {tile.y})
        </h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>

      {state.status === 'loading' && <p className="muted">Loading…</p>}
      {state.status === 'error' && <p className="form-error">{state.message}</p>}
      {state.status === 'loaded' && <TileDetails detail={state.detail} />}
    </aside>
  );
}

function TileDetails({ detail }: { detail: TileDetail }) {
  const terrain = terrainDefinition(detail.terrainId);
  return (
    <>
      <section>
        <h3>Terrain</h3>
        <p className="terrain-name">{terrainName(detail.terrainId)}</p>
        {terrain && <p className="muted">{terrain.description}</p>}
        {terrain && <p className="note">{CONSTRUCTION_POLICY_LABEL[terrain.constructionPolicy]}</p>}
      </section>

      <section>
        <h3>Resource deposits</h3>
        {detail.deposits.length === 0 ? (
          <p className="muted">None</p>
        ) : (
          <ul className="deposit-list">
            {detail.deposits.map((d) => (
              <li key={d.resourceId}>
                <span className={`resource-dot resource-${d.resourceId}`} />
                <span className="deposit-name">{resourceName(d.resourceId)}</span>
                <span className={`grade grade-${d.abundanceGradeId}`}>
                  {gradeName(d.abundanceGradeId)}
                  {gradeDefinition(d.abundanceGradeId) &&
                    ` ×${gradeDefinition(d.abundanceGradeId)?.productionMultiplier}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3>Buildings</h3>
        <p className="muted">Construction arrives in Milestone 3.</p>
      </section>
    </>
  );
}
