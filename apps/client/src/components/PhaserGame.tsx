import { useEffect, useRef } from 'react';
import * as Phaser from 'phaser';
import { WorldPreviewScene } from '../game/scenes/WorldPreviewScene';

/**
 * Mounts a Phaser game inside a React-managed div. React owns the page layout
 * and UI chrome; Phaser owns everything drawn inside this canvas.
 */
export function PhaserGame() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;

    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent,
      backgroundColor: '#18211b',
      scale: { mode: Phaser.Scale.RESIZE, width: parent.clientWidth, height: parent.clientHeight },
      scene: [WorldPreviewScene],
    });

    return () => {
      game.destroy(true);
    };
  }, []);

  return <div ref={containerRef} className="phaser-container" />;
}
