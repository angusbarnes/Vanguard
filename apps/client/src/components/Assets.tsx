import { useEffect, useState } from 'react';
import { amountMeeting, assetsMeeting, needName } from '@vanguard/game-engine';
import type { AssetBalances } from '@vanguard/shared';
import { loadIcons, type Icon } from '../game/assets/icons';
import { cssColour } from '../game/colours';
import { formatCompact } from '../game/format';
import { assetName, definitions, ITEM_IDS, RESOURCE_IDS } from '../game/definitions';

/** The icon of a resource, item, unit, building or army. Decorative: name it nearby. */
export function AssetIcon({
  id,
  size = 16,
  colour,
}: {
  id: string;
  size?: number;
  /** The tint of art that is drawn in a player's colour, as 0xRRGGBB. */
  colour?: number;
}) {
  const [icons, setIcons] = useState<ReadonlyMap<string, Icon> | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadIcons()
      .then((loaded) => !cancelled && setIcons(loaded))
      .catch(console.warn);
    return () => {
      cancelled = true;
    };
  }, []);

  const icon = icons?.get(id);
  const scale = icon ? size / icon.width : 1;
  const sheet = icon && {
    image: `url(${icon.url})`,
    position: `${-icon.x * scale}px ${-icon.y * scale}px`,
    size: `${icon.sheetWidth * scale}px ${icon.sheetHeight * scale}px`,
  };
  return (
    <span
      className="asset-icon"
      aria-hidden
      style={{
        width: size,
        height: icon ? icon.height * scale : size,
        ...(sheet && {
          backgroundImage: sheet.image,
          backgroundPosition: sheet.position,
          backgroundSize: sheet.size,
        }),
        // The same as a tint on the map. The mask keeps the colour inside the picture.
        ...(sheet &&
          colour !== undefined && {
            backgroundColor: cssColour(colour),
            backgroundBlendMode: 'multiply',
            maskImage: sheet.image,
            maskPosition: sheet.position,
            maskSize: sheet.size,
            maskRepeat: 'no-repeat',
          }),
      }}
    />
  );
}

/** Goods in the order they are always listed in. */
export const GOODS_IDS: readonly string[] = [...RESOURCE_IDS, ...ITEM_IDS];
export const UNIT_IDS: readonly string[] = [...definitions.units.keys()];

/**
 * Amounts with icons. With `balances`, those the player cannot afford are
 * highlighted. What several goods can meet, such as animal feed, is named as well.
 */
export function AmountList({
  amounts,
  balances,
  compact,
}: {
  amounts: Readonly<Record<string, number>>;
  balances?: AssetBalances;
  /** Shortens large numbers; the exact one shows on hover. */
  compact?: boolean;
}) {
  return (
    <span className="amount-list">
      {Object.entries(amounts).map(([id, n]) => {
        const name = needName(definitions, id);
        const members = assetsMeeting(definitions, id);
        const several = members[0] !== id;
        const short = balances && amountMeeting(definitions, id, balances) < n;
        return (
          <span
            key={id}
            className={short ? 'amount short' : 'amount'}
            title={
              (several ? `${name}: ${members.map(assetName).join(' or ').toLowerCase()}` : name) +
              (compact ? ` (${n.toLocaleString()})` : '')
            }
          >
            <AssetIcon id={members[0] ?? id} />
            {!several && <span className="visually-hidden">{name}</span>}
            {compact ? formatCompact(n) : n.toLocaleString()}
            {several && ` ${name.toLowerCase()}`}
          </span>
        );
      })}
    </span>
  );
}
