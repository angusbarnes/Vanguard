import { greyscale, isTinted } from './greyscale';
import { ASSET_BASE, assetManifestSchema, type AssetManifest } from './manifest';

/**
 * Icons for the React interface, cut from the same spritesheets the map uses.
 * New art therefore appears in the menus without further work.
 */

export interface Icon {
  url: string;
  /** Position and size of the frame in the sheet, in source pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  sheetWidth: number;
  sheetHeight: number;
}

const SHEETS = [
  'resources',
  'items',
  'units',
  'buildings',
  'armies',
  'convoys',
  'battles',
  'trophies',
] as const;

let icons: Promise<ReadonlyMap<string, Icon>> | undefined;

/** Loads the icon of every asset id, once. */
export function loadIcons(): Promise<ReadonlyMap<string, Icon>> {
  icons ??= fetchIcons().catch((error: unknown) => {
    icons = undefined; // Try again next time.
    throw error;
  });
  return icons;
}

async function fetchIcons(): Promise<ReadonlyMap<string, Icon>> {
  const response = await fetch(`${ASSET_BASE}manifest.json`);
  const manifest = assetManifestSchema.parse(await response.json());
  const sheets = await Promise.all(
    SHEETS.map((name) => sheetIcons(manifest[name], isTinted(name))),
  );
  return new Map(sheets.flat());
}

async function sheetIcons(sheet: AssetManifest[(typeof SHEETS)[number]], tinted: boolean) {
  const source = `${ASSET_BASE}${sheet.image}`;
  const image = new Image();
  image.src = source;
  await image.decode();
  const url = tinted ? greyscale(image).toDataURL() : source;
  const columns = Math.floor(image.naturalWidth / sheet.frameWidth);
  return Object.entries(sheet.frames).map(([id, frame]): [string, Icon] => [
    id,
    {
      url,
      x: (frame % columns) * sheet.frameWidth,
      y: Math.floor(frame / columns) * sheet.frameHeight,
      width: sheet.frameWidth,
      height: sheet.frameHeight,
      sheetWidth: image.naturalWidth,
      sheetHeight: image.naturalHeight,
    },
  ]);
}
