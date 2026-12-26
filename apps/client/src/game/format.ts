import { MINUTE_MS } from '@vanguard/game-engine';
import { assetName } from './definitions';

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

const gameTimeFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export const formatGameTime = (time: number | string) => gameTimeFormat.format(new Date(time));

/** "120 iron, 30 wood" */
export const formatAmounts = (amounts: Readonly<Record<string, number>>) =>
  Object.entries(amounts)
    .map(([id, n]) => `${n.toLocaleString()} ${assetName(id).toLowerCase()}`)
    .join(', ');

export const minutesToMs = (minutes: number) => minutes * MINUTE_MS;
