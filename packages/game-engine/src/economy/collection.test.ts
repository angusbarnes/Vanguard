import { expect, it } from 'vitest';
import { HOUR_MS } from '../clock/game-clock';
import { loadDefaultDefinitions } from '../definitions/defaults';
import { isCollectedFor } from './collection';

it('collects for players who are online or left a short time ago', () => {
  const registry = loadDefaultDefinitions();
  const limit = registry.config.offlineCollectionHours * HOUR_MS;
  expect(isCollectedFor(registry, null, 1e15)).toBe(true);
  expect(isCollectedFor(registry, 1000, 1000 + limit)).toBe(true);
  expect(isCollectedFor(registry, 1000, 1001 + limit)).toBe(false);
});
