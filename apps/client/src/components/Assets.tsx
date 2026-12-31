import { useEffect, useState } from 'react';
import { amountMeeting, assetsMeeting, needName } from '@vanguard/game-engine';
import type { AssetBalances } from '@vanguard/shared';
import { loadIcons, type Icon } from '../game/assets/icons';
import { cssColour } from '../game/colours';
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

const ASSET_ORDER = [...RESOURCE_IDS, ...ITEM_IDS];

/** The player's pinned resources, in the top bar. The inventory has the full list. */
export function ResourceBar({
  balances,
  pins,
  onViewAll,
}: {
  balances: AssetBalances;
  pins: readonly string[];
  onViewAll: () => void;
}) {
  // A fixed order, so that the bar does not reshuffle when pins change.
  const ids = ASSET_ORDER.filter((id) => pins.includes(id));
  return (
    <ul className="resource-bar" aria-label="Pinned resources">
      {ids.map((id) => (
        <li key={id} title={assetName(id)}>
          <AssetIcon id={id} />
          <span className="visually-hidden">{assetName(id)}</span>
          {(balances[id] ?? 0).toLocaleString()}
        </li>
      ))}
      <li>
        <button type="button" className="small" onClick={onViewAll}>
          View all
        </button>
      </li>
    </ul>
  );
}

/**
 * Amounts with icons. With `balances`, those the player cannot afford are
 * highlighted. What several goods can meet, such as animal feed, is named as well.
 */
export function AmountList({
  amounts,
  balances,
}: {
  amounts: Readonly<Record<string, number>>;
  balances?: AssetBalances;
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
            title={several ? `${name}: ${members.map(assetName).join(' or ').toLowerCase()}` : name}
          >
            <AssetIcon id={members[0] ?? id} />
            {!several && <span className="visually-hidden">{name}</span>}
            {n.toLocaleString()}
            {several && ` ${name.toLowerCase()}`}
          </span>
        );
      })}
    </span>
  );
}
