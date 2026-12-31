/** Line icons of the interface, 24 × 24. Things in the game have pixel art instead (AssetIcon). */
const PATHS = {
  build: 'M14 4l6 6-3 3-6-6 3-3zM12.5 8.5L4 17l3 3 8.5-8.5',
  buildings: 'M4 20V9l6-4v15M10 20h10V11l-10-3M13.5 13h3M13.5 16.5h3M7 12v.01M7 16v.01',
  stores: 'M4 8l8-4 8 4v9l-8 4-8-4V8zM4 8l8 4 8-4M12 12v9M8 6l8 4',
  army: 'M5 21V4M5 5c4-2.5 7 2 14-.5v9C12 16 9 11.5 5 14',
  research: 'M9 4h6M10 4v6l-5 8.5A1.7 1.7 0 0 0 6.5 21h11a1.7 1.7 0 0 0 1.5-2.5L14 10V4M7.5 15h9',
  trade: 'M12 4v16M8 20h8M5 7h14M5 7l-3 7h6L5 7zM19 7l-3 7h6l-3-7z',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l5 5L20 7',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  home: 'M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6',
  world: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  prospect: 'M6 4h12l3 5-9 11L3 9l3-5zM3 9h18M9 9l3 11 3-11M9 9l1.5-5M15 9l-1.5-5',
  march: 'M4 12h15M13 6l6 6-6 6',
  stop: 'M7 7h10v10H7z',
  split: 'M12 20v-7M12 13L6 7M12 13l6-6M6 11V7h4M18 11V7h-4',
  troops:
    'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5M16 11a2.5 2.5 0 1 0 0-5M16.5 14c2.8 0 5 2 5 5',
  target: 'M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM12 2v5M12 17v5M2 12h5M17 12h5',
  edit: 'M4 20l1-4L16 5l3 3L8 19l-4 1zM14 7l3 3',
  pin: 'M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8v.01',
  left: 'M14.5 6l-6 6 6 6',
  right: 'M9.5 6l6 6-6 6',
  up: 'M6 14.5l6-6 6 6',
  down: 'M6 9.5l6 6 6-6',
  player: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.5-6.5 8-6.5s8 2.5 8 6.5',
  convoy:
    'M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  trophy: 'M8 4h8v6a4 4 0 0 1-8 0V4zM8 6H4c0 3 1.5 5 4 5M16 6h4c0 3-1.5 5-4 5M12 14v4M8 20h8',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2',
  alert: 'M12 4l9 16H3L12 4zM12 10v4.5M12 17.5v.01',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L21 21',
  swap: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  collect: 'M12 3v11M7.5 10l4.5 4.5L16.5 10M4 15v5h16v-5',
  repair: 'M20 7l-3.5 3.5-3-3L17 4a5 5 0 0 0-6.5 6.5L4 17l3 3 6.5-6.5A5 5 0 0 0 20 7z',
  shield: 'M12 3l8 3v6c0 4.5-3.5 7.5-8 9-4.5-1.5-8-4.5-8-9V6l8-3z',
  history: 'M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4M12 8v4l3 2',
  play: 'M8 5l11 7-11 7V5z',
  pause: 'M8 5v14M16 5v14',
  logout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  bomb: 'M10.5 21a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15 9.5L17.5 7M17.5 7c0-2 1-3 3-3',
  swords:
    'M4 4l11 11M4 4h3.5M4 4v3.5M20 4L9 15M20 4h-3.5M20 4v3.5M13 17l4-4M15.5 15.5L20 20M11 17l-4-4M8.5 15.5L4 20',
} as const;

export type IconName = keyof typeof PATHS;

/** Decorative: the button or text beside it has the name. */
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
