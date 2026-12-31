import { useLayoutEffect, type RefObject } from 'react';
import type { GameBridge, Insets } from '../game/bridge';

/** What covers more of the screen than this is not beside the map but in front of it. */
const LARGEST_SHARE = 0.6;

/**
 * Measures how much of the map the panels cover, so that the map can centre
 * things in what is left. Every element that covers an edge says which one in
 * `data-edge`. Buttons over the map follow, through CSS variables.
 */
export function useInsets(
  root: RefObject<HTMLElement | null>,
  bridge: GameBridge,
  /** Changes when panels open or close. */
  layout: string,
): void {
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const panels = [...element.querySelectorAll<HTMLElement>('[data-edge]')];
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      const insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
      for (const panel of panels) {
        // Where it is laid out, not where it is on its way in.
        const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = panel;
        if (offsetWidth === 0 || offsetHeight === 0) continue;
        const edge = panel.dataset.edge as keyof Insets;
        const covered = {
          top: offsetTop + offsetHeight,
          right: width - offsetLeft,
          bottom: height - offsetTop,
          left: offsetLeft + offsetWidth,
        }[edge];
        const upright = edge === 'top' || edge === 'bottom';
        const most = LARGEST_SHARE * (upright ? height : width);
        if (covered > most && !upright) continue;
        insets[edge] = Math.max(insets[edge], Math.min(covered, most));
      }
      for (const [edge, size] of Object.entries(insets)) {
        element.style.setProperty(`--inset-${edge}`, `${Math.round(size)}px`);
      }
      bridge.emit('view.insets', insets);
    };
    const observer = new ResizeObserver(measure);
    [element, ...panels].forEach((p) => observer.observe(p));
    measure();
    return () => observer.disconnect();
  }, [root, bridge, layout]);
}
