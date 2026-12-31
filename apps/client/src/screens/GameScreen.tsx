import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useState } from 'react';
import type { MapPoint } from '@vanguard/game-engine';
import type { CurrentPlayer } from '@vanguard/shared';
import { ArmyPanel } from '../components/ArmyPanel';
import { ResourceBar } from '../components/Assets';
import { BattlePanel } from '../components/BattlePanel';
import { ConvoyPanel } from '../components/ConvoyPanel';
import { GameClockDisplay } from '../components/GameClockDisplay';
import { InventoryPanel, type InventoryTab } from '../components/InventoryPanel';
import { LogisticsPanel } from '../components/LogisticsPanel';
import { MapStatusBar } from '../components/MapStatusBar';
import { MarketPanel } from '../components/MarketPanel';
import { MilitaryPanel } from '../components/MilitaryPanel';
import { PlayerMark } from '../components/PlayerName';
import { ResearchPanel } from '../components/ResearchPanel';
import { SideNav, type NavSection } from '../components/SideNav';
import { TilePanel } from '../components/TilePanel';
import { TradePanel } from '../components/TradePanel';
import { reachOf } from '../game/abilities';
import { legOf } from '../game/armies';
import { forceOf, sideColour } from '../game/battles';
import { GameBridge, type TileCoordinate } from '../game/bridge';
import { playerColour } from '../game/colours';
import { fullAt, healthOf } from '../game/contents';
import { buildingDefinition } from '../game/definitions';
import type { WorldMapData } from '../game/map/WorldMapData';
import { orderFor } from '../game/orders';
import type { ConnectionStatus } from '../sockets/useRealtime';
import { useAuth } from '../state/auth';
import { useGame, type GameState } from '../state/useGame';
import { useBattle } from '../state/useBattle';
import { useIsNarrow } from '../state/useIsNarrow';
import { useWorld } from '../state/useWorld';

// Phaser is large (~1 MB); load it only once the player is logged in.
const PhaserGame = lazy(() =>
  import('../components/PhaserGame').then((m) => ({ default: m.PhaserGame })),
);

const STATUS_LABEL: Record<ConnectionStatus, string> = {
  connecting: 'Connecting…',
  connected: 'Connected',
  disconnected: 'Disconnected',
};

export function GameScreen() {
  const { player } = useAuth();
  // Keyed so that switching accounts never shows the previous player's state.
  return player && <GameShell key={player.id} player={player} />;
}

/**
 * Main application shell for a logged-in player (spec 17.1): player bar on
 * top, main menu on the left, world map in the centre with floating panels,
 * and a status bar underneath.
 */
function GameShell({ player }: { player: CurrentPlayer }) {
  const { logout, retry } = useAuth();
  const world = useWorld();
  const game = useGame(player.id, retry);
  const [section, setSection] = useState<NavSection>('map');
  const [inventoryTab, setInventoryTab] = useState<InventoryTab>('resources');
  const [loggingOut, setLoggingOut] = useState(false);

  const onLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="game-screen">
      <header className="hud">
        <span className="brand small">Vanguard</span>
        {world.status === 'ready' && <span className="world-name">{world.world.summary.name}</span>}
        <ResourceBar
          balances={game.balances}
          pins={game.pinned.pins}
          onViewAll={() => {
            setInventoryTab('resources');
            setSection('inventory');
          }}
        />
        <span className="hud-spacer" />
        {game.clock && (
          <GameClockDisplay
            clock={game.clock}
            timeline={game.timeline}
            isAdmin={player.role === 'admin'}
          />
        )}
        <span
          className={`connection ${game.connection}`}
          title="Real-time connection to the server"
        >
          <span className="dot" />
          {STATUS_LABEL[game.connection]}
        </span>
        <span className="player-name">
          <PlayerMark colour={player.colour} />
          {player.displayName}
          {player.role === 'admin' && <span className="badge">Admin</span>}
        </span>
        <button type="button" onClick={onLogout} disabled={loggingOut}>
          Log out
        </button>
      </header>

      <div className="game-body">
        <SideNav
          active={section}
          offers={
            game.trades.filter((t) => t.status === 'open' && t.recipient?.id === player.id).length
          }
          onSelect={setSection}
        />
        {world.status === 'loading' && <div className="map-area splash">Loading world…</div>}
        {world.status === 'error' && (
          <div className="map-area splash">
            <p>{world.message}</p>
            <button type="button" onClick={world.reload}>
              Try again
            </button>
          </div>
        )}
        {world.status === 'ready' && (
          <WorldView
            world={world.world}
            game={game}
            playerId={player.id}
            section={section}
            inventoryTab={inventoryTab}
            onSelectInventoryTab={setInventoryTab}
            onClosePanel={() => setSection('map')}
          />
        )}
      </div>

      <div className="toasts" role="status">
        {game.toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}

interface WorldViewProps {
  world: WorldMapData;
  game: GameState;
  playerId: string;
  section: NavSection;
  inventoryTab: InventoryTab;
  onSelectInventoryTab: (tab: InventoryTab) => void;
  onClosePanel: () => void;
}

/** What the inspector shows. */
type Selection =
  | { tile: TileCoordinate }
  | { armyId: string }
  | { convoyId: string }
  | { battleId: string }
  | null;

/** Map, panels and status bar, wired together through the GameBridge. */
function WorldView(props: WorldViewProps) {
  const { world, game, playerId, section, onClosePanel } = props;
  const bridge = useMemo(() => new GameBridge(), []);
  const [hovered, setHovered] = useState<TileCoordinate | null>(null);
  const [selection, setSelection] = useState<Selection>(null);
  const [targeting, setTargeting] = useState(false);
  const [aim, setAim] = useState<MapPoint | null>(null);
  const [zoom, setZoom] = useState(1);
  const [showResources, setShowResources] = useState(true);
  const { worldBuildings, ownBuildings, armies, convoys, battles, clock, notify, isHonored } = game;
  const selectedArmyId = selection && 'armyId' in selection ? selection.armyId : null;
  const selectedArmy = armies.find((a) => a.id === selectedArmyId);
  const selectedConvoy =
    selection && 'convoyId' in selection
      ? convoys.find((c) => c.id === selection.convoyId)
      : undefined;
  const selectedBattleId = selection && 'battleId' in selection ? selection.battleId : null;
  const selectedBattle = useBattle(battles, selectedBattleId);
  // There is room for one panel at a time on a phone: opening a menu hides the
  // inspector, and selecting something closes the menu.
  const narrow = useIsNarrow();
  const inspecting = !narrow || section === 'map';
  const select = (next: Selection) => {
    setSelection(next);
    setTargeting(false);
    if (narrow) onClosePanel();
  };
  const onMapSelection = useEffectEvent(select);

  useEffect(() => {
    const offs = [
      bridge.on('tile.hovered', setHovered),
      bridge.on('tile.selected', (tile) => onMapSelection(tile && { tile })),
      bridge.on('army.selected', (armyId) => onMapSelection({ armyId })),
      bridge.on('convoy.selected', (convoyId) => onMapSelection({ convoyId })),
      bridge.on('battle.selected', (battleId) => onMapSelection({ battleId })),
      bridge.on('army.aimed', setAim),
      bridge.on('camera.zoomed', setZoom),
    ];
    return () => offs.forEach((off) => off());
  }, [bridge]);

  useEffect(() => {
    bridge.emit('view.showResources', showResources);
  }, [bridge, showResources]);

  useEffect(() => {
    const own = new Map(ownBuildings.map((b) => [b.id, b]));
    const privateView = (id: string) => {
      const b = own.get(id);
      const garrison = b?.defensive && buildingDefinition(b.buildingType)?.garrison;
      return {
        fullAt: b ? fullAt(b) : null,
        defensiveRadius: garrison ? garrison.defensiveRadius : null,
      };
    };
    bridge.emit(
      'view.buildings',
      worldBuildings.map((b) => ({
        id: b.id,
        buildingType: b.buildingType,
        name: b.name,
        x: b.x,
        y: b.y,
        ownerId: b.ownerId,
        colour: playerColour(b.ownerColour),
        underConstruction: b.status === 'under_construction',
        construction: {
          startsAt: Date.parse(b.constructionStartedAt),
          completesAt: Date.parse(b.constructionCompletesAt),
        },
        repair:
          b.repairStartedAt && b.repairCompletesAt
            ? {
                startsAt: Date.parse(b.repairStartedAt),
                completesAt: Date.parse(b.repairCompletesAt),
              }
            : null,
        radius:
          (b.status === 'active' &&
            buildingDefinition(b.buildingType)?.effects?.protectionRadius) ||
          null,
        reach: b.status === 'active' ? reachOf(buildingDefinition(b.buildingType)) : null,
        health: healthOf(b),
        ...privateView(b.id),
      })),
    );
  }, [bridge, worldBuildings, ownBuildings]);

  useEffect(() => {
    if (clock) bridge.emit('view.clock', clock);
  }, [bridge, clock]);

  useEffect(() => {
    bridge.emit(
      'view.armies',
      armies.map((a) => ({
        id: a.id,
        own: a.ownerId === playerId,
        colour: playerColour(a.ownerColour),
        size: a.size,
        leg: legOf(a),
        inBattle: a.battleId !== null,
      })),
    );
  }, [bridge, armies, playerId]);

  useEffect(() => {
    bridge.emit(
      'view.convoys',
      convoys.map((c) => ({
        id: c.id,
        own: c.ownerId === playerId,
        colour: playerColour(c.ownerColour),
        leg: legOf(c),
      })),
    );
  }, [bridge, convoys, playerId]);

  useEffect(() => {
    bridge.emit(
      'view.battles',
      battles
        .filter((b) => !b.completedAt)
        .map((b) => {
          const force = (side: 1 | 2) => ({
            size: forceOf(b, side),
            colour: sideColour(b, side, playerId),
          });
          return { id: b.id, location: b.location, forces: [force(1), force(2)] as const };
        }),
    );
  }, [bridge, battles, playerId]);

  useEffect(() => {
    bridge.emit(
      'view.graves',
      battles
        .filter((b) => b.completedAt && !isHonored(b))
        .map(({ id, location }) => ({ id, location })),
    );
  }, [bridge, battles, isHonored]);

  // Choosing a destination: the next click on the map, unless Escape comes first.
  useEffect(() => {
    bridge.emit('view.targeting', targeting);
    if (!targeting) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setTargeting(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bridge, targeting]);

  const onDestination = useEffectEvent((destination: MapPoint) => {
    setTargeting(false);
    if (!selectedArmy) return;
    const { id } = selectedArmy;
    const order = orderFor(selectedArmy, destination, worldBuildings);
    const sent =
      order.type === 'move'
        ? game.moveArmy(id, destination)
        : order.type === 'station'
          ? game.stationArmy(id, order.building.id)
          : game.attackBuilding(id, order.building.id);
    sent.catch((e: unknown) => notify(e instanceof Error ? e.message : 'The order failed.'));
  });
  useEffect(() => bridge.on('army.targeted', (p) => onDestination(p)), [bridge]);

  const selectTile = (tile: TileCoordinate | null) => {
    select(tile && { tile });
    bridge.emit('view.select', tile);
  };
  const selectArmy = (armyId: string) => {
    select({ armyId });
    bridge.emit('view.selectArmy', armyId);
  };
  const selectConvoy = (convoyId: string) => {
    select({ convoyId });
    bridge.emit('view.selectConvoy', convoyId);
  };
  const selectBattle = (battleId: string) => {
    select({ battleId });
    const location =
      battles.find((b) => b.id === battleId)?.location ??
      game.trophies.find((t) => t.battleId === battleId)?.location;
    if (location) bridge.emit('view.selectBattle', { id: battleId, location });
  };

  return (
    <div className="world-view">
      <div className="map-column">
        <Suspense fallback={<div className="phaser-container splash">Loading map…</div>}>
          <PhaserGame world={world} bridge={bridge} />
        </Suspense>
        <MapStatusBar
          world={world}
          hovered={hovered}
          zoom={zoom}
          showResources={showResources}
          onToggleResources={() => setShowResources((s) => !s)}
          onZoomStep={(d) => bridge.emit('view.zoomStep', d)}
          onReset={() => bridge.emit('view.reset', undefined)}
        />
      </div>
      {section === 'inventory' && (
        <InventoryPanel
          game={game}
          tab={props.inventoryTab}
          onSelectTab={props.onSelectInventoryTab}
          onShowTile={selectTile}
          onShowArmy={selectArmy}
          onShowBattle={selectBattle}
          onClose={onClosePanel}
        />
      )}
      {section === 'research' && <ResearchPanel game={game} onClose={onClosePanel} />}
      {section === 'trade' && (
        <TradePanel
          game={game}
          playerId={playerId}
          onShowTile={selectTile}
          onClose={onClosePanel}
        />
      )}
      {section === 'market' && <MarketPanel game={game} onClose={onClosePanel} />}
      {section === 'logistics' && (
        <LogisticsPanel
          game={game}
          playerId={playerId}
          onShowTile={selectTile}
          onShowConvoy={selectConvoy}
          onClose={onClosePanel}
        />
      )}
      {section === 'military' && (
        <MilitaryPanel
          game={game}
          playerId={playerId}
          onShowArmy={selectArmy}
          onShowBattle={selectBattle}
          onClose={onClosePanel}
        />
      )}
      {inspecting && selectedArmy && clock && (
        <ArmyPanel
          key={selectedArmy.id}
          army={selectedArmy}
          game={game}
          clock={clock}
          playerId={playerId}
          targeting={targeting}
          onTargeting={setTargeting}
          aim={aim}
          onShowArmy={selectArmy}
          onShowBattle={selectBattle}
          onClose={() => selectTile(null)}
        />
      )}
      {inspecting && selectedConvoy && clock && (
        <ConvoyPanel
          key={selectedConvoy.id}
          convoy={selectedConvoy}
          game={game}
          clock={clock}
          playerId={playerId}
          onClose={() => selectTile(null)}
        />
      )}
      {inspecting && selectedBattle && clock && (
        <BattlePanel
          key={selectedBattle.id}
          battle={selectedBattle}
          game={game}
          clock={clock}
          playerId={playerId}
          hasGrave={selectedBattle.completedAt !== null && !isHonored(selectedBattle)}
          onHonor={() => game.honorGrave(selectedBattle.id)}
          onShowPlace={() => {
            const { id, location } = selectedBattle;
            bridge.emit('view.selectBattle', { id, location });
          }}
          onShowArmy={selectArmy}
          onClose={() => selectTile(null)}
        />
      )}
      {inspecting && selection && 'tile' in selection && (
        <TilePanel
          key={`${selection.tile.x},${selection.tile.y}`}
          tile={selection.tile}
          world={world}
          game={game}
          playerId={playerId}
          onShowArmy={selectArmy}
          onClose={() => selectTile(null)}
        />
      )}
    </div>
  );
}
