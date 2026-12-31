/**
 * What the colour numbers of players look like. The server only makes sure that
 * every player has a number of their own. The colours stand out from the terrain
 * and from each other, and can be read as text on a dark background.
 */
const PLAYER_COLOURS = [
  0x4f9dff, // blue
  0xff5a4d, // red
  0xffd83d, // yellow
  0xb77bff, // violet
  0xff9a2e, // orange
  0x35dfe0, // cyan
  0xff8fd0, // pink
  0xb4ec3f, // lime
  0xf4f4f4, // white
  0xe43fc0, // magenta
  0x22b795, // teal
  0xc58652, // brown
  0x8088f5, // indigo
  0xb2f5cd, // mint
  0xffbfa3, // peach
  0xa0a8b5, // grey
] as const;

/** 0xRRGGBB. After the sixteenth player, colours are used again. */
export const playerColour = (n: number): number =>
  PLAYER_COLOURS[(n - 1) % PLAYER_COLOURS.length] ?? PLAYER_COLOURS[0];

export const cssColour = (colour: number): string => `#${colour.toString(16).padStart(6, '0')}`;
