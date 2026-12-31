import {
  createContext,
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';

/**
 * Dragging things between slots with a mouse or a finger. HTML's own drag and
 * drop does not work on touch screens, so this follows pointers itself. A
 * finger has to rest for a moment first, because moving it scrolls the list.
 *
 * Dragging is always a shortcut: whatever it does can also be done with taps.
 */
export interface DragItem {
  kind: 'goods' | 'trophy' | 'unit';
  id: string;
  /** Where it comes from, so that it cannot be dropped back there. */
  source: string;
  count: number;
  /** What follows the pointer. */
  picture: ReactNode;
}

interface Target {
  accepts: (item: DragItem) => boolean;
  onDrop: (item: DragItem) => void;
}

interface Drag {
  item: DragItem | null;
  /** The drop target under the pointer, if it accepts the item. */
  over: string | null;
  start: (item: DragItem, x: number, y: number) => void;
  register: (id: string, target: Target) => () => void;
}

const MOUSE_THRESHOLD = 6;
const HOLD_MS = 220;
const HOLD_TOLERANCE = 10;

const DragContext = createContext<Drag | null>(null);

function useDragContext(): Drag {
  const drag = use(DragContext);
  if (!drag) throw new Error('Dragging needs a DragProvider');
  return drag;
}

export function DragProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<DragItem | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const targets = useRef(new Map<string, Target>());
  const ghost = useRef<HTMLDivElement>(null);
  const at = useRef({ x: 0, y: 0 });

  const register = useCallback((id: string, target: Target) => {
    targets.current.set(id, target);
    return () => void targets.current.delete(id);
  }, []);
  const start = useCallback((next: DragItem, x: number, y: number) => {
    at.current = { x, y };
    setItem(next);
  }, []);

  useEffect(() => {
    if (!item) return;
    const follow = () => {
      const { x, y } = at.current;
      if (ghost.current) ghost.current.style.translate = `${x}px ${y}px`;
    };
    const find = (): string | null => {
      const { x, y } = at.current;
      const element = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]');
      const id = element?.dataset.drop;
      return id && targets.current.get(id)?.accepts(item) ? id : null;
    };
    const onMove = (e: PointerEvent) => {
      at.current = { x: e.clientX, y: e.clientY };
      follow();
      setOver(find());
    };
    const stop = () => {
      setItem(null);
      setOver(null);
    };
    const onUp = () => {
      const id = find();
      // The press that ends the drag is not a click on whatever is there.
      const swallow = (e: MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
      };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
      if (id) targets.current.get(id)?.onDrop(item);
      stop();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      stop();
    };
    follow();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', onKey, { capture: true });
    document.body.classList.add('dragging');
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', onKey, { capture: true });
      document.body.classList.remove('dragging');
    };
  }, [item]);

  const drag = useMemo(() => ({ item, over, start, register }), [item, over, start, register]);
  return (
    <DragContext value={drag}>
      {children}
      {item && (
        <div className="drag-ghost" ref={ghost} aria-hidden>
          {item.picture}
        </div>
      )}
    </DragContext>
  );
}

/** Makes an element something that can be dragged. Without an item it cannot. */
export function useDragSource(item: DragItem | undefined) {
  const { start, item: dragged } = useDragContext();
  const holding = useRef<number | undefined>(undefined);
  const active = useRef(false);
  const element = useRef<HTMLElement | null>(null);
  const isDragged = !!item && !!dragged && dragged.id === item.id && dragged.source === item.source;

  // Only a listener that is there from the start can keep the list from scrolling.
  const attach = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    element.current = node;
    const keep = (e: TouchEvent) => active.current && e.preventDefault();
    node.addEventListener('touchmove', keep, { passive: false });
    return () => node.removeEventListener('touchmove', keep);
  }, []);
  useEffect(() => {
    if (!dragged) active.current = false;
  }, [dragged]);

  const onPointerDown = (down: ReactPointerEvent) => {
    if (!item || down.button !== 0) return;
    const { clientX: x, clientY: y, pointerType } = down;
    const cleanUp = () => {
      clearTimeout(holding.current);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanUp);
      window.removeEventListener('pointercancel', cleanUp);
    };
    const begin = (atX: number, atY: number) => {
      cleanUp();
      active.current = true;
      if (pointerType !== 'mouse') navigator.vibrate?.(10);
      // A finger holds on to the element it touched; the map of targets needs to see past it.
      element.current?.releasePointerCapture?.(down.pointerId);
      start(item, atX, atY);
    };
    const onMove = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - x, e.clientY - y);
      if (pointerType === 'mouse') {
        if (moved > MOUSE_THRESHOLD) begin(e.clientX, e.clientY);
      } else if (moved > HOLD_TOLERANCE) cleanUp(); // It scrolls.
    };
    if (pointerType !== 'mouse') holding.current = window.setTimeout(() => begin(x, y), HOLD_MS);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanUp);
    window.addEventListener('pointercancel', cleanUp);
  };
  return { attach, onPointerDown, isDragged };
}

/** Makes an element a place to drop things. Spread `props` on it. */
export function useDropTarget(target: Target) {
  const id = useId();
  const { item, over, register } = useDragContext();
  const accepts = useEffectEvent((i: DragItem) => target.accepts(i));
  const onDrop = useEffectEvent((i: DragItem) => target.onDrop(i));
  useEffect(
    () => register(id, { accepts: (i) => accepts(i), onDrop: (i) => onDrop(i) }),
    [id, register],
  );
  const welcome = item !== null && target.accepts(item);
  return {
    props: { 'data-drop': id },
    /** For the class of the element. */
    state: welcome ? (over === id ? 'drop-over' : 'drop-here') : '',
  };
}
