import type { ReactNode } from 'react';
import { AssetIcon } from '../components/Assets';
import { formatCompact } from '../game/format';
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
      aria-label={count === undefined ? name : `${name}, ${count.toLocaleString()}`}
      onPointerDown={onPointerDown}
      onContextMenu={(e) => drag && e.preventDefault()}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    >
      <SlotPicture id={id} count={count} />
      {badge !== undefined && <span className="slot-badge">{badge}</span>}
      <span className="slot-name">{name}</span>
    </button>
  );
}

/** The square alone, without a name or anything to press. */
export function SlotPicture({ id, count }: { id: string; count?: number | undefined }) {
  return (
    <span className="slot-picture">
      <AssetIcon id={id} size={32} />
      {count !== undefined && <span className="slot-count">{formatCompact(count)}</span>}
    </span>
  );
}
