import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { productionProfile, type StoreLink } from '@vanguard/game-engine';
import type {
  Army,
  AssetBalances,
  BattleSide,
  BuildingDefinition,
  OwnedBuilding,
} from '@vanguard/shared';
import { AmountList, AssetIcon } from '../components/Assets';
import { useBuyingMissing } from '../dialogs/BuyMaterialsDialog';
import { reachOf } from '../game/abilities';
import { tileOf } from '../game/armies';
import type { GameBridge, MapTarget, Pointing, TileCoordinate } from '../game/bridge';
import { sideName } from '../game/battles';
import { buildingDefinition, definitions, gradeName, resourceName } from '../game/definitions';
import { formatDuration, minutesToMs } from '../game/format';
import { linkableStores } from '../game/links';
import { canBuyMissing } from '../game/materials';
import { giveOrder, goalOf, orderFor, previewOrder, type ArmyOrder } from '../game/orders';
import {
  depositKey,
  nextCost,
  placementChecker,
  PlacementSurvey,
  refusalOf,
} from '../game/placement';
import { placeName } from '../game/stores';
import { builderStatus } from '../game/projects';
import { useArmyRoutes } from '../state/useArmyRoutes';
import { useAct, useNow, usePlay } from '../state/play';
import { useUi, type Mode } from '../state/ui';
import { useKnownTile, useMapVersion } from '../state/useWorld';
import { Icon } from '../ui/Icon';
import { ArmyIcon } from '../components/links';

/**
 * While the player chooses something on the map, this is all that is left of the
 * interface: what a click will do, and the buttons to do it or not.
 */
export function ModeBanner({ bridge }: { bridge: GameBridge }) {
  const { mode } = useUi();
  const { game } = usePlay();
  useOrderEvents(bridge);
  useEffect(() => {
    // The others say what there is to choose from as well.
    if (!mode || mode.kind === 'order') bridge.emit('view.mode', mode);
  }, [bridge, mode]);

  if (!mode) return null;
  if (mode.kind === 'order') {
    const army = game.armies.find((a) => a.id === mode.armyId);
    return army?.units ? (
      <OrderBanner army={army} units={army.units} target={mode.target} bridge={bridge} />
    ) : null;
  }
  if (mode.kind === 'link') {
    const building = game.ownBuildings.find((b) => b.id === mode.buildingId);
    return building ? <LinkBanner building={building} link={mode.link} bridge={bridge} /> : null;
  }
  const definition = buildingDefinition(mode.buildingType);
  return (
    definition && (
      <PlaceBanner
        key={definition.id}
        definition={definition}
        tile={mode.tile}
        mode={mode}
        bridge={bridge}
      />
    )
  );
}

/** Orders by right-click and by dragging an army work without the mode as well. */
function useOrderEvents(bridge: GameBridge) {
  const { game } = usePlay();
  const { setMode } = useUi();
  const { act } = useAct();
  const onTargeted = useEffectEvent(
    ({ armyId, target, how }: { armyId: string; target: MapTarget; how: Pointing }) => {
      const army = game.armies.find((a) => a.id === armyId);
      if (!army?.units) return;
      const order = orderFor(army, target, game);
      const { futile } = previewOrder(army, army.units, target, order, 0, game.research);
      const clear = !futile && !(order.type === 'join' && !order.side);
      if (how === 'click' && clear) {
        setMode(null);
        void act(() => giveOrder(game, armyId, target, order));
      } else setMode({ kind: 'order', armyId, target });
    },
  );
  useEffect(() => bridge.on('order.targeted', (p) => onTargeted(p)), [bridge]);
}

/** Enter does the same as the button that finishes it. */
function useEnter(confirm: (() => void) | null) {
  const onEnter = useEffectEvent(() => confirm?.());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !(e.target as Element).closest('button, input, select')) onEnter();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function OrderBanner({
  army,
  units,
  target,
  bridge,
}: {
  army: Army;
  units: AssetBalances;
  target: MapTarget | null;
  bridge: GameBridge;
}) {
  const { game, playerId } = usePlay();
  const { setMode, compact } = useUi();
  const now = useNow();
  const { busy, act } = useAct();
  const [aim, setAim] = useState<MapTarget | null>(null);
  useEffect(() => bridge.on('order.aimed', setAim), [bridge]);

  // Chosen from far away, what stands there is not known yet.
  useKnownTile(target && tileOf(target));
  const at = target ?? aim;
  const order = at && orderFor(army, at, game);
  const ways = useArmyRoutes(at && order ? goalOf(at, order, now) : null);
  const preview =
    at && order && previewOrder(army, units, at, order, now, game.research, ways.get(army.id));
  const give = (to: MapTarget, what: ArmyOrder) =>
    void act(async () => {
      await giveOrder(game, army.id, to, what);
      setMode(null);
    });
  const sides: readonly BattleSide[] = order?.type === 'join' && !order.side ? [1, 2] : [];
  const ready = target && order && preview && !preview.futile && sides.length === 0;
  useEnter(ready && !busy ? () => give(target, order) : null);

  return (
    <section
      className={preview?.hostile ? 'mode-banner hostile' : 'mode-banner'}
      aria-label={`Orders for ${army.name}`}
      data-edge={compact ? 'bottom' : 'top'}
    >
      <ArmyIcon army={army} size={32} />
      <div className="mode-text" aria-live="polite">
        <strong>{preview?.title ?? `Where should ${army.name} go?`}</strong>
        <span className={preview?.futile ? 'warn' : 'muted'}>
          {preview?.detail ??
            'A place to march to, a garrison to enter, or an enemy, convoy or building to attack'}
        </span>
      </div>
      <div className="mode-actions">
        <button type="button" className="btn" onClick={() => setMode(null)}>
          Cancel
        </button>
        {target &&
          order?.type === 'join' &&
          sides.map((side) => (
            <button
              key={side}
              type="button"
              className="btn danger"
              disabled={busy}
              onClick={() => give(target, { ...order, side })}
            >
              With {sideName(order.battle, side, playerId)}
            </button>
          ))}
        {ready && (
          <button
            type="button"
            className={preview.hostile ? 'btn danger' : 'btn primary'}
            disabled={busy}
            onClick={() => give(target, order)}
          >
            {preview.verb}
          </button>
        )}
      </div>
    </section>
  );
}

/** Chooses the store that a building delivers to or draws from (spec 8.14). */
function LinkBanner({
  building,
  link,
  bridge,
}: {
  building: OwnedBuilding;
  link: StoreLink;
  bridge: GameBridge;
}) {
  const { game } = usePlay();
  const { setMode, compact } = useUi();
  const { busy, act } = useAct();
  const [missed, setMissed] = useState(false);
  const { ownBuildings } = game;
  const stores = useMemo(
    () => linkableStores(ownBuildings, building, link),
    [ownBuildings, building, link],
  );
  const range = definitions.config.storeLinkRange;
  const { x, y } = building;
  useEffect(() => {
    bridge.emit('view.mode', {
      kind: 'link',
      link,
      from: { x, y },
      range,
      stores: stores.map((s) => ({ x: s.x, y: s.y })),
    });
  }, [bridge, link, x, y, range, stores]);

  const choose = (id: string | null) =>
    void act(async () => {
      await game.setLinks(
        building.id,
        link === 'deliver' ? { deliverToId: id } : { drawFromId: id },
      );
      setMode(null);
    });
  const onChosen = useEffectEvent((tile: TileCoordinate) => {
    const store = stores.find((s) => s.x === tile.x && s.y === tile.y);
    setMissed(!store);
    if (store && !busy) choose(store.id);
  });
  useEffect(() => bridge.on('link.chosen', (t) => onChosen(t)), [bridge]);

  const delivers = link === 'deliver';
  const current = delivers ? building.deliverToId : building.drawFromId;
  return (
    <section
      className="mode-banner"
      aria-label={delivers ? 'Choose where it delivers to' : 'Choose where it draws from'}
      data-edge={compact ? 'bottom' : 'top'}
    >
      <AssetIcon id={building.buildingType} size={32} />
      <div className="mode-text" aria-live="polite">
        <strong>
          {delivers
            ? `Where should ${placeName(building)} deliver to?`
            : `Where should ${placeName(building)} draw from?`}
        </strong>
        <span className={missed ? 'warn' : 'muted'}>
          {missed
            ? 'That is not a store it can use. Choose one of the marked ones.'
            : `Choose one of the marked stores, up to ${range} tiles away`}
        </span>
      </div>
      <div className="mode-actions">
        <button type="button" className="btn" onClick={() => setMode(null)}>
          Cancel
        </button>
        {current !== null && (
          <button type="button" className="btn" disabled={busy} onClick={() => choose(null)}>
            Automatic
          </button>
        )}
      </div>
    </section>
  );
}

function PlaceBanner({
  definition,
  tile,
  mode,
  bridge,
}: {
  definition: BuildingDefinition;
  tile: TileCoordinate | null;
  mode: Extract<Mode, { kind: 'place' }>;
  bridge: GameBridge;
}) {
  const { game, world, playerId } = usePlay();
  const { setMode, showTile, compact } = useUi();
  const now = useNow();
  const { busy, act } = useAct();
  const { worldBuildings, land, ownBuildings } = game;
  const situation = useMemo(
    () => ({ world, worldBuildings, land, ownBuildings, playerId }),
    [world, worldBuildings, land, ownBuildings, playerId],
  );
  const survey = useMemo(() => new PlacementSurvey(definition, situation), [definition, situation]);
  const mapVersion = useMapVersion();
  const known = useKnownTile(tile);
  const check = useMemo(() => placementChecker(definition, situation), [definition, situation]);
  const [chosenKey, setChosenKey] = useState<string | null>(null);

  useEffect(() => {
    bridge.emit('view.mode', {
      kind: 'place',
      buildingType: definition.id,
      survey,
      resources: definition.placement.deposit?.resources ?? [],
      reach: reachOf(definition),
      tile,
    });
  }, [bridge, definition, survey, tile]);
  const onChosen = useEffectEvent((to: TileCoordinate) => setMode({ ...mode, tile: to }));
  useEffect(() => bridge.on('place.chosen', (t) => onChosen(t)), [bridge]);

  const free = game.freeConstructions.includes(definition.id);
  const { durationMinutes } = definition.construction;
  const cost = nextCost(definition, ownBuildings);
  const affordable = free || Object.entries(cost).every(([id, n]) => (game.purse[id] ?? 0) >= n);
  const buyable = !affordable && canBuyMissing(cost, game.purse, ownBuildings);
  const { attempt, dialog } = useBuyingMissing();
  const { wait } = builderStatus(ownBuildings, now);
  const place = tile && known && check(tile);
  const refusal = refusalOf(definition, game) ?? (place ? place.refusal : null);
  const deposits = place ? place.deposits : [];
  const deposit = deposits.find((d) => depositKey(d) === chosenKey) ?? deposits[0] ?? null;
  const profile = place && !refusal && productionProfile(definitions, definition, { deposit });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the survey sees more as the map arrives
  const nowhere = useMemo(() => !survey.hasPlace(), [survey, mapVersion]);
  const newLand = place && !refusal ? survey.newLand(tile) : null;
  const possible = tile && known && !refusal && (affordable || buyable);
  const build = () => {
    if (!tile) return;
    void act(() =>
      attempt(async (buy) => {
        await game.build({
          buildingType: definition.id,
          ...tile,
          ...(deposit && {
            deposit: { x: deposit.x, y: deposit.y, resourceId: deposit.resourceId },
          }),
          ...(buy && { buy }),
        });
        setMode(null);
        showTile(tile);
      }),
    );
  };
  useEnter(possible && !busy && !dialog ? build : null);

  return (
    <section
      className="mode-banner"
      aria-label={`Place: ${definition.name}`}
      data-edge={compact ? 'bottom' : 'top'}
    >
      <AssetIcon id={definition.id} size={32} />
      <div className="mode-text" aria-live="polite">
        <strong>
          {definition.name}
          {tile && ` at (${tile.x}, ${tile.y})`}
        </strong>
        <span className="mode-facts">
          {free ? (
            <span className="gain">Your first is free</span>
          ) : (
            <AmountList amounts={cost} balances={game.purse} compact />
          )}
          <span className="with-icon muted">
            <Icon name="clock" size={14} />
            {free ? 'At once' : formatDuration(minutesToMs(durationMinutes))}
            {!free && wait > 0 && `, after ${formatDuration(wait)} of waiting for a builder`}
          </span>
          {newLand && <span className="gain">{newLand.length} more tiles of land</span>}
          {profile && (
            <span className="gain">
              {profile.ratePerHour} {resourceName(profile.assetId).toLowerCase()} an hour
            </span>
          )}
        </span>
        {refusal ? (
          <span className="warn">{refusal}</span>
        ) : tile && !known ? (
          <span className="muted">Loading this part of the map…</span>
        ) : nowhere ? (
          <span className="warn">
            There is no place for it around here. Move the map to look elsewhere.
          </span>
        ) : !tile ? (
          <span className="muted">Choose one of the bright tiles.</span>
        ) : !affordable ? (
          <span className="warn">
            You do not have enough for it.{buyable && ' The market may have the rest.'}
          </span>
        ) : (
          definition.territory &&
          !newLand && (
            <span className="warn">It is not connected to your land, so it will hold none.</span>
          )
        )}
      </div>
      {deposits.length > 1 && deposit && (
        <label className="mode-choice">
          Works
          <select value={depositKey(deposit)} onChange={(e) => setChosenKey(e.target.value)}>
            {deposits.map((d) => (
              <option key={depositKey(d)} value={depositKey(d)}>
                {resourceName(d.resourceId)}, {gradeName(d.abundanceGradeId).toLowerCase()} ({d.x},{' '}
                {d.y})
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="mode-actions">
        <button type="button" className="btn" onClick={() => setMode(null)}>
          Cancel
        </button>
        <button type="button" className="btn primary" disabled={busy || !possible} onClick={build}>
          {free ? 'Found' : 'Build'}
        </button>
      </div>
      {dialog}
    </section>
  );
}
