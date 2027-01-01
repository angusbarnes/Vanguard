import type { ReactNode } from 'react';
import { AssetIcon } from '../components/Assets';
import { formatCompact, formatShort } from '../game/format';
import { Meter } from './controls';
import { useDragSource, type DragItem } from './dnd';

/**
 * A square with something in it: goods, units, a trophy or a building. They
 * look and work the same wherever they are. Tapping it does what the place it
 * is in says; some can be dragged as well.
 */
export function Slot({
  id,
  name,
  count,
  badge,
  fill,
  limit,
  selected = false,
  empty = false,
  disabled = false,
  hint,
  drag,
  onClick,
  onDoubleClick,
}: {
  /** Of the picture. */
  id: string;
  /** Shown below the picture. */
  name: string;
  count?: number;
  /** In the upper corner. */
  badge?: ReactNode;
  /** How full the place for it is, from 0 to 1, if it has a limit of its own. */
  fill?: number;
  /** The most that there may be of it, if the player has set one. In the corner opposite the count. */
  limit?: number | undefined;
  selected?: boolean;
  /** Drawn faintly: there is none of it. */
  empty?: boolean;
  disabled?: boolean;
  hint?: string;
  /** Where it comes from, if it can be dragged. */
  drag?: Pick<DragItem, 'kind' | 'source'> & { id?: string };
  onClick?: () => void;
  onDoubleClick?: () => void;
}) {
  const { attach, onPointerDown, isDragged } = useDragSource(
    drag && !disabled
      ? {
          kind: drag.kind,
          source: drag.source,
          id: drag.id ?? id,
          count: count ?? 1,
          picture: <SlotPicture id={id} count={count} />,
        }
      : undefined,
  );
  const className = [
    'slot',
    selected && 'selected',
    empty && 'empty',
    drag && 'draggable',
    isDragged && 'dragged',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type="button"
      ref={attach}
      className={className}
      disabled={disabled}
      title={hint}
      aria-pressed={selected}
      aria-label={[
        name,
        count?.toLocaleString(),
        limit !== undefined && `limit ${limit.toLocaleString()}`,
      ]
        .filter(Boolean)
        .join(', ')}
      onPointerDown={onPointerDown}
      onContextMenu={(e) => drag && e.preventDefault()}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    >
      <SlotPicture id={id} count={count} limit={limit} />
      {fill !== undefined && (
        <Meter label="Filled" value={fill} tone={fill >= 1 ? 'warn' : 'normal'} />
      )}
      {badge !== undefined && <span className="slot-badge">{badge}</span>}
      <span className="slot-name">{name}</span>
    </button>
  );
}

/** The square alone, without a name or anything to press. */
export function SlotPicture({
  id,
  count,
  limit,
}: {
  id: string;
  count?: number | undefined;
  limit?: number | undefined;
}) {
  const limited = limit !== undefined;
  const format = limited ? formatShort : formatCompact;
  return (
    <span className={limited ? 'slot-picture limited' : 'slot-picture'}>
      <AssetIcon id={id} size={32} />
      {limited && <span className="slot-limit">{format(limit)}</span>}
      {count !== undefined && <span className="slot-count">{format(count)}</span>}
    </span>
  );
}
