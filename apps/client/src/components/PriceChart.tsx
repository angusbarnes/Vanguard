import { useEffect, useRef, useState } from 'react';
import { HOUR_MS } from '@vanguard/game-engine';
import { MARKET_RANGES, type MarketRange, type MarketResponse } from '@vanguard/shared';
import { fetchPriceHistory } from '../api/logistics';
import { resourceName } from '../game/definitions';
import { formatChange, formatPrice } from '../game/format';
import { usePlay, useRealNow } from '../state/play';
import { Segmented } from '../ui/controls';

interface Point {
  at: number;
  price: number;
}

const HEIGHT = 150;
const PAD = { top: 10, right: 10, bottom: 20, left: 46 };
/** A price that hardly moves looks that way: the chart shows at least this part of it. */
const LEAST_SPAN = 0.04;
const Y_TICKS = 3;

const RANGES: { id: MarketRange; label: string }[] = [
  { id: 'day', label: '24 h' },
  { id: 'week', label: '7 d' },
  { id: 'month', label: '30 d' },
];
const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const moment = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** What the market paid for a commodity over time, up to now (spec 17.16). Real time. */
export function PriceChart({ listing }: { listing: MarketResponse['listings'][number] }) {
  const { game } = usePlay();
  const { assetId, sellPrice, dayAgo } = listing;
  const now = useRealNow();
  const [range, setRange] = useState<MarketRange>('day');
  const [past, setPast] = useState<{ key: string; points: Point[] } | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);

  const { marketSteps } = game;
  /** What is asked for, so that the last commodity is not shown as this one meanwhile. */
  const key = `${assetId} ${range}`;
  useEffect(() => {
    let cancelled = false;
    fetchPriceHistory(assetId, range)
      .then(({ points }) => {
        if (cancelled) return;
        setPast({ key, points: points.map((p) => ({ ...p, at: Date.parse(p.at) })) });
      })
      .catch(console.warn);
    return () => {
      cancelled = true;
    };
  }, [key, assetId, range, marketSteps]);

  const from = now - MARKET_RANGES[range].hours * HOUR_MS;
  const loaded = past?.key === key;
  // It ends at the price of this moment, orders since the last step included.
  const points = [
    ...(loaded ? past.points.filter((p) => p.at >= from && p.at < now) : []),
    { at: now, price: sellPrice },
  ];
  const prices = points.map((p) => p.price);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  // The same as in the table, which counts from the last step before the day began.
  const first = (range === 'day' && dayAgo) || points[0]!.price;
  const shown = cursor === null ? undefined : points[Math.min(cursor, points.length - 1)];
  return (
    <section className="price-chart" aria-label={`Price of ${resourceName(assetId)}`}>
      <div className="between">
        <span className="reading">
          {resourceName(assetId)}{' '}
          <strong className="number">{formatPrice((shown ?? { price: sellPrice }).price)}</strong>{' '}
          <span className="muted">
            {shown
              ? moment.format(shown.at)
              : points.length > 1 && `${formatChange(sellPrice / first - 1)} in this time`}
          </span>
        </span>
        <Segmented label="Time shown" value={range} options={RANGES} onChange={setRange} />
      </div>
      <Plot
        points={points}
        from={from}
        to={now}
        low={low}
        high={high}
        cursor={shown}
        onCursor={setCursor}
        label={`Between ${formatPrice(low)} and ${formatPrice(high)}, now ${formatPrice(sellPrice)}. Arrow keys read single prices.`}
        formatTime={range === 'day' ? time.format : day.format}
        empty={loaded && points.length < 2}
      />
    </section>
  );
}

function Plot({
  points,
  from,
  to,
  low,
  high,
  cursor,
  onCursor,
  label,
  formatTime,
  empty,
}: {
  points: readonly Point[];
  from: number;
  to: number;
  low: number;
  high: number;
  cursor: Point | undefined;
  onCursor: (change: number | null | ((index: number | null) => number | null)) => void;
  label: string;
  formatTime: (at: number) => string;
  empty: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const middle = (low + high) / 2;
  const half = Math.max((high - low) / 2, (middle * LEAST_SPAN) / 2);
  const right = width - PAD.right;
  const bottom = HEIGHT - PAD.bottom;
  const x = (at: number) => PAD.left + ((at - from) / (to - from)) * (right - PAD.left);
  const y = (price: number) => bottom - ((price - middle + half) / (2 * half)) * (bottom - PAD.top);
  const nearest = (clientX: number) => {
    const at = clientX - box.current!.getBoundingClientRect().left;
    const distance = (p: Point) => Math.abs(x(p.at) - at);
    return points.reduce((best, p, i) => (distance(p) < distance(points[best]!) ? i : best), 0);
  };
  const last = points.at(-1)!;
  const yTicks = Array.from({ length: Y_TICKS }, (_, i) => middle - half + i * half);
  const columns = width > 420 ? 4 : 3;
  const xTicks = Array.from({ length: columns + 1 }, (_, i) => from + (i * (to - from)) / columns);
  return (
    <div
      ref={box}
      className="price-plot"
      role="img"
      aria-label={label}
      tabIndex={0}
      onPointerMove={(e) => onCursor(nearest(e.clientX))}
      onPointerDown={(e) => onCursor(nearest(e.clientX))}
      onPointerLeave={() => onCursor(null)}
      onBlur={() => onCursor(null)}
      onKeyDown={(e) => {
        const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
        if (by === 0) return;
        e.preventDefault();
        const end = points.length - 1;
        onCursor((i) => Math.min(end, Math.max(0, (i ?? end) + by)));
      }}
    >
      {width > 0 && (
        <svg width={width} height={HEIGHT} aria-hidden>
          {yTicks.map((price) => (
            <g key={price}>
              <line className="grid" x1={PAD.left} x2={right} y1={y(price)} y2={y(price)} />
              <text x={PAD.left - 6} y={y(price) + 4} textAnchor="end">
                {formatPrice(price)}
              </text>
            </g>
          ))}
          {xTicks.map((at, i) => (
            <text
              key={i}
              x={x(at)}
              y={HEIGHT - 5}
              textAnchor={i === 0 ? 'start' : i === columns ? 'end' : 'middle'}
            >
              {i === columns ? 'now' : formatTime(at)}
            </text>
          ))}
          <polyline
            className="line"
            points={points.map((p) => `${x(p.at)},${y(p.price)}`).join(' ')}
          />
          {cursor && (
            <line className="cursor" x1={x(cursor.at)} x2={x(cursor.at)} y1={PAD.top} y2={bottom} />
          )}
          <circle
            className="dot"
            r={5}
            cx={x((cursor ?? last).at)}
            cy={y((cursor ?? last).price)}
          />
          {empty && (
            <text x={(PAD.left + right) / 2} y={PAD.top + 14} textAnchor="middle">
              No earlier prices yet
            </text>
          )}
        </svg>
      )}
    </div>
  );
}
