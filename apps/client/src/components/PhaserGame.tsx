import { useEffect, useRef } from 'react';
import * as Phaser from 'phaser';
import type { GameBridge } from '../game/bridge';
import type { WorldMapData } from '../game/map/WorldMapData';
import { BootScene } from '../game/scenes/BootScene';
import { REGISTRY_BRIDGE, REGISTRY_WORLD, WorldScene } from '../game/scenes/WorldScene';

interface PhaserGameProps {
  world: WorldMapData;
  bridge: GameBridge;
}

/**
 * Mounts a Phaser game inside a React-managed div. React owns the page layout
 * and UI chrome; Phaser owns everything drawn inside this canvas. They talk
 * only through the GameBridge.
 */
export function PhaserGame({ world, bridge }: PhaserGameProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;

    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent,
      backgroundColor: '#0f1511',
      pixelArt: true,
      scale: { mode: Phaser.Scale.RESIZE, width: parent.clientWidth, height: parent.clientHeight },
      // Right-click on the map is reserved for future map commands (e.g. move orders).
      disableContextMenu: true,
      scene: [BootScene, WorldScene],
      callbacks: {
        preBoot: (g) => {
          g.registry.set(REGISTRY_WORLD, world);
          g.registry.set(REGISTRY_BRIDGE, bridge);
        },
      },
    });

    return () => {
      game.destroy(true);
    };
  }, [world, bridge]);

  return <div ref={containerRef} className="phaser-container" />;
}
