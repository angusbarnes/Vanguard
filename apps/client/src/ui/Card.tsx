import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Icon } from './Icon';

/** Pulling the sheet further than this (px) opens or closes it. */
const PULL = 36;

/**
 * Whatever is selected on the map: picture, name, status, a row of orders and
 * then the details. On a large screen it stands at the right. On a small one it
 * is a sheet at the bottom that shows only the name and the orders until it is
 * pulled up, so that the map stays in sight.
 */
export function Card({
  label,
  compact,
  picture,
  title,
  subtitle,
  status,
  actions,
  onClose,
  children,
}: {
  label: string;
  compact: boolean;
  picture: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  children?: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const pull = useRef<{ y: number; moved: boolean } | null>(null);
  const sheet = useRef<HTMLElement>(null);

  const onDown = (e: PointerEvent<HTMLElement>) => {
    if (!compact || (e.target as Element).closest('button, input, a')) return;
    pull.current = { y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    if (!pull.current || !sheet.current) return;
    const dy = e.clientY - pull.current.y;
    if (Math.abs(dy) > 4) pull.current.moved = true;
    sheet.current.style.translate = `0 ${Math.max(-24, dy)}px`;
  };
  const onUp = (e: PointerEvent) => {
    const start = pull.current;
    pull.current = null;
    if (sheet.current) sheet.current.style.translate = '';
    if (!start) return;
    const dy = e.clientY - start.y;
    if (!start.moved) setExpanded((x) => !x);
    else if (dy < -PULL) setExpanded(true);
    else if (dy > PULL) {
      if (expanded) setExpanded(false);
      else onClose();
    }
  };

  const open = !compact || expanded;
  return (
    <aside
      ref={sheet}
      className={`card-panel ${open ? 'open' : 'peek'}`}
      aria-label={label}
      data-edge={compact ? 'bottom' : 'right'}
    >
      <header
        className="card-header"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        {compact && <span className="sheet-handle" aria-hidden />}
        <span className="card-picture">{picture}</span>
        <div className="card-title">
          {typeof title === 'string' ? <h2>{title}</h2> : title}
          {subtitle && <div className="card-subtitle">{subtitle}</div>}
        </div>
        {compact && children && (
          <button
            type="button"
            className="icon-btn"
            aria-expanded={expanded}
            aria-label={expanded ? 'Show less' : 'Show details'}
            onClick={() => setExpanded((x) => !x)}
          >
            <Icon name={expanded ? 'down' : 'up'} />
          </button>
        )}
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <Icon name="close" />
        </button>
      </header>
      {status && <div className="card-status">{status}</div>}
      {actions && <div className="actions">{actions}</div>}
      {children && (
        <div className="card-body" inert={!open}>
          {children}
        </div>
      )}
    </aside>
  );
}
