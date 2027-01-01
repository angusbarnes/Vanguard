import {
  gameDayAt,
  HOUR_MS,
  MINUTE_MS,
  needName,
  realTimeAt,
  type Timeline,
} from '@vanguard/game-engine';
import { definitions } from './definitions';

/** "2d 3h", "2h 05m", "4m 09s", "12s" */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  const seconds = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return hours ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return minutes ? `${hours}h ${pad(minutes)}m` : `${hours}h`;
  if (minutes > 0) return seconds ? `${minutes}m ${pad(seconds)}s` : `${minutes}m`;
  return `${seconds}s`;
}

const realTimeFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** When something in game time (ISO 8601) happened for the player: "30 Dec 2026, 21:40". */
export const formatRealTime = (timeline: Timeline | null, gameTime: string): string =>
  timeline ? realTimeFormat.format(realTimeAt(timeline, Date.parse(gameTime))) : '';

/** "Day 12, 07:05": the time of the world, counted from its start. */
export function formatGameDay(worldStart: number, gameTime: number): string {
  const { day, time } = gameDayAt(worldStart, gameTime);
  const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');
  return `Day ${day}, ${pad(time / HOUR_MS)}:${pad((time % HOUR_MS) / MINUTE_MS)}`;
}

/** "120 iron, 30 wood", or "2 animal feed" for a need that several goods can meet. */
export const formatAmounts = (amounts: Readonly<Record<string, number>>) =>
  Object.entries(amounts)
    .map(([id, n]) => `${n.toLocaleString()} ${needName(definitions, id).toLowerCase()}`)
    .join(', ');

const compactFormat = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumFractionDigits: 1,
  roundingMode: 'floor',
});

/** For small places: "950", "12.3K". Up to four digits are written out. Never more than there is. */
export const formatCompact = (n: number): string =>
  n < 10_000 ? String(Math.floor(n)) : compactFormat.format(n);

const shortFormat = new Intl.NumberFormat('en', {
  notation: 'compact',
  maximumSignificantDigits: 3,
  roundingMode: 'floor',
});

/** For two numbers in a small place: "950", "12.3K", "123K". At most four digits. */
export const formatShort = (n: number): string =>
  n < 10_000 ? String(Math.floor(n)) : shortFormat.format(n);

/** Shortens the long numbers in a text: "Sold 379K × Iron". */
export const compactNumbers = (text: string): string =>
  text.replace(/\b\d{1,3}(?:,\d{3})+\b|\b\d{5,}\b/g, (n) =>
    formatCompact(Number(n.replaceAll(',', ''))),
  );

/** "+12.5", "−3" */
export const formatRate = (n: number): string =>
  `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 1 })}`;

/** What one of something costs: "104.20", "3.05". */
export const formatPrice = (price: number): string =>
  price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "+1.2%", "−0.4%", "0.0%" */
export function formatChange(fraction: number): string {
  const percent = Math.round(fraction * 1000) / 10;
  const sign = percent > 0 ? '+' : percent < 0 ? '−' : '';
  return `${sign}${Math.abs(percent).toLocaleString(undefined, { minimumFractionDigits: 1 })}%`;
}

export const minutesToMs = (minutes: number) => minutes * MINUTE_MS;
