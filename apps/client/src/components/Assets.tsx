import { useEffect, useState } from 'react';
import type { AssetBalances } from '@vanguard/shared';
import { loadIcons, type Icon } from '../game/assets/icons';
import { assetName, ITEM_IDS, RESOURCE_IDS } from '../game/definitions';

/** The icon of a resource, item, unit or building. Decorative: name it nearby. */
export function AssetIcon({ id, size = 16 }: { id: string; size?: number }) {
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
  return (
    <span
      className="asset-icon"
      aria-hidden
      style={{
        width: size,
        height: icon ? icon.height * scale : size,
        ...(icon && {
          backgroundImage: `url(${icon.url})`,
          backgroundPosition: `${-icon.x * scale}px ${-icon.y * scale}px`,
          backgroundSize: `${icon.sheetWidth * scale}px ${icon.sheetHeight * scale}px`,
        }),
      }}
    />
  );
}

/** What the player can spend, in the top bar. Manufactured goods appear once there are any. */
export function ResourceBar({ balances }: { balances: AssetBalances }) {
  const ids = [...RESOURCE_IDS, ...ITEM_IDS.filter((id) => (balances[id] ?? 0) > 0)];
  return (
    <ul className="resource-bar" aria-label="Your resources">
      {ids.map((id) => (
        <li key={id} title={assetName(id)}>
          <AssetIcon id={id} />
          <span className="visually-hidden">{assetName(id)}</span>
          {(balances[id] ?? 0).toLocaleString()}
        </li>
      ))}
    </ul>
  );
}

/** Amounts with icons. With `balances`, those the player cannot afford are highlighted. */
export function AmountList({
  amounts,
  balances,
}: {
  amounts: Readonly<Record<string, number>>;
  balances?: AssetBalances;
}) {
  return (
    <span className="amount-list">
      {Object.entries(amounts).map(([id, n]) => (
        <span
          key={id}
          className={balances && (balances[id] ?? 0) < n ? 'amount short' : 'amount'}
          title={assetName(id)}
        >
          <AssetIcon id={id} />
          <span className="visually-hidden">{assetName(id)}</span>
          {n.toLocaleString()}
        </span>
      ))}
    </span>
  );
}
