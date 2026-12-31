import * as Phaser from 'phaser';
import type { Insets } from '../bridge';
import {
  centreIn,
  clamp,
  clampToWorld,
  fitZoom,
  freeArea,
  isInArea,
  pinch,
  screenToWorld,
  stepZoom,
  zoomAt,
  type CameraState,
  type FreeArea,
  type Point,
} from './cameraMath';

export const ZOOM_LEVELS = [0.08, 0.12, 0.18, 0.25, 0.35, 0.5, 0.75, 1, 1.5, 2, 3] as const;
/** Zooming out ends here, or where the whole map fits if that is further out. */
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
/** Pointer travel (screen px) before a press becomes a drag instead of a click. */
const DRAG_THRESHOLD = 5;
const WHEEL_ZOOM_FACTOR = 1.0015;
const KEY_PAN_SPEED = 700; // screen px per second
/** Dragging something this close to an edge (screen px) moves the map. */
const EDGE = 48;
const EDGE_PAN_SPEED = 420; // screen px per second
const GLIDE_MS = 260;

/** Something on the map that is dragged instead of the map itself. */
export interface Grab {
  move: (world: Point) => void;
  drop: (world: Point) => void;
  cancel: () => void;
}

export interface CameraControllerOptions {
  worldWidth: number;
  worldHeight: number;
  /** Called with a world position when the player clicks without dragging. */
  onClick: (world: Point, pointer: Phaser.Input.Pointer) => void;
  /** Called on a press. Returns what is dragged from there, or null to move the map. */
  grab: (world: Point, pointer: Phaser.Input.Pointer) => Grab | null;
  onZoomChanged: (zoom: number) => void;
}

/**
 * Map camera controls (spec 17.2): drag to pan, two fingers zoom and pan, mouse
 * wheel zooms towards the cursor, WASD/arrow keys pan, +/- step through zoom levels. The view centre is
 * kept inside the world. What the scene lets the player grab is dragged instead of the map.
 */
export class CameraController {
  private dragStart: Point | null = null;
  private dragging = false;
  /** Where two fingers were when last seen, while both are down. */
  private fingers: [Point, Point] | null = null;
  private grabbed: Grab | null = null;
  private pressed: Phaser.Input.Pointer | null = null;
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private glide: { from: Point; to: Point; elapsed: number } | null = null;
  private keys: Record<string, Phaser.Input.Keyboard.Key> = {};

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly options: CameraControllerOptions,
  ) {
    const input = scene.input;
    input.addPointer(1); // Phaser follows one finger by default.
    input.on(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    input.on(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
    input.on(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
    input.on(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onPointerUpOutside, this);
    input.on(Phaser.Input.Events.POINTER_WHEEL, this.onWheel, this);

    if (input.keyboard) {
      // enableCapture=false: never swallow keys typed into React inputs.
      this.keys = input.keyboard.addKeys(
        'W,A,S,D,UP,DOWN,LEFT,RIGHT,PLUS,MINUS,NUMPAD_ADD,NUMPAD_SUBTRACT',
        false,
      ) as Record<string, Phaser.Input.Keyboard.Key>;
      for (const name of ['PLUS', 'NUMPAD_ADD'])
        this.keys[name]?.on('down', () => this.zoomStep(1));
      for (const name of ['MINUS', 'NUMPAD_SUBTRACT'])
        this.keys[name]?.on('down', () => this.zoomStep(-1));
    }
  }

  private get camera(): Phaser.Cameras.Scene2D.Camera {
    return this.scene.cameras.main;
  }

  private state(): CameraState {
    const c = this.camera;
    return {
      scrollX: c.scrollX,
      scrollY: c.scrollY,
      zoom: c.zoom,
      width: c.width,
      height: c.height,
    };
  }

  private apply(next: CameraState): void {
    const clamped = clampToWorld(next, this.options.worldWidth, this.options.worldHeight);
    const zoomChanged = clamped.zoom !== this.camera.zoom;
    this.camera.setZoom(clamped.zoom);
    this.camera.setScroll(clamped.scrollX, clamped.scrollY);
    if (zoomChanged) this.options.onZoomChanged(clamped.zoom);
  }

  /** What panels cover. Whatever is centred goes in the middle of the rest. */
  setInsets(insets: Insets): void {
    this.insets = insets;
  }

  private area(): FreeArea {
    return freeArea(this.state(), this.insets);
  }

  /** Centres the free part of the view on a world position, optionally at a new zoom. */
  centreOn(world: Point, zoom = this.camera.zoom): void {
    this.glide = null;
    this.apply(centreIn({ ...this.state(), zoom }, world, this.area()));
  }

  /** Slides over to a world position, unless it can be seen already. */
  reveal(world: Point): void {
    const s = this.state();
    if (isInArea(s, world, this.area(), 32)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.centreOn(world);
      return;
    }
    const to = centreIn(s, world, this.area());
    this.glide = {
      from: { x: s.scrollX, y: s.scrollY },
      to: { x: to.scrollX, y: to.scrollY },
      elapsed: 0,
    };
  }

  /** Shows the whole map. */
  reset(): void {
    const z = Math.min(this.wholeMapZoom(), MAX_ZOOM);
    this.centreOn({ x: this.options.worldWidth / 2, y: this.options.worldHeight / 2 }, z);
  }

  private wholeMapZoom(): number {
    const { left, right, top, bottom } = this.area();
    const free = { ...this.state(), width: right - left, height: bottom - top };
    return fitZoom(free, this.options.worldWidth, this.options.worldHeight);
  }

  private minZoom(): number {
    return Math.min(MIN_ZOOM, this.wholeMapZoom());
  }

  zoomStep(direction: 1 | -1): void {
    const s = this.state();
    const next = Math.max(this.minZoom(), stepZoom(s.zoom, direction, ZOOM_LEVELS));
    this.apply(zoomAt(s, { x: s.width / 2, y: s.height / 2 }, next));
  }

  /** World position under a pointer. */
  pointerToWorld(pointer: Phaser.Input.Pointer): Point {
    return screenToWorld(this.state(), { x: pointer.x, y: pointer.y });
  }

  /** Re-applies clamping after a viewport resize. */
  onResize(): void {
    this.apply(this.state());
  }

  update(deltaMs: number): void {
    this.stepGlide(deltaMs);
    this.panAtEdge(deltaMs);
    const k = this.keys;
    const dx = Number(k.D?.isDown || k.RIGHT?.isDown) - Number(k.A?.isDown || k.LEFT?.isDown);
    const dy = Number(k.S?.isDown || k.DOWN?.isDown) - Number(k.W?.isDown || k.UP?.isDown);
    if (dx === 0 && dy === 0) return;
    // Ignore keys while the player is typing in a form field.
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return;
    this.glide = null;
    const s = this.state();
    const step = (KEY_PAN_SPEED * deltaMs) / 1000 / s.zoom;
    this.apply({ ...s, scrollX: s.scrollX + dx * step, scrollY: s.scrollY + dy * step });
  }

  private stepGlide(deltaMs: number): void {
    if (!this.glide) return;
    const { from, to } = this.glide;
    this.glide.elapsed += deltaMs;
    const t = Math.min(1, this.glide.elapsed / GLIDE_MS);
    const eased = 1 - (1 - t) ** 3;
    if (t === 1) this.glide = null;
    this.apply({
      ...this.state(),
      scrollX: from.x + (to.x - from.x) * eased,
      scrollY: from.y + (to.y - from.y) * eased,
    });
  }

  /** Lets the player drag something further than the screen shows. */
  private panAtEdge(deltaMs: number): void {
    if (!this.grabbed || !this.dragging || !this.pressed) return;
    const { x, y } = this.pressed;
    const { left, right, top, bottom } = this.area();
    const dx = Number(x > right - EDGE) - Number(x < left + EDGE);
    const dy = Number(y > bottom - EDGE) - Number(y < top + EDGE);
    if (dx === 0 && dy === 0) return;
    const s = this.state();
    const step = (EDGE_PAN_SPEED * deltaMs) / 1000 / s.zoom;
    this.apply({ ...s, scrollX: s.scrollX + dx * step, scrollY: s.scrollY + dy * step });
    this.grabbed.move(this.pointerToWorld(this.pressed));
  }

  destroy(): void {
    this.scene.input.off(Phaser.Input.Events.POINTER_DOWN, this.onPointerDown, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_MOVE, this.onPointerMove, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_UP, this.onPointerUp, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_UP_OUTSIDE, this.onPointerUpOutside, this);
    this.scene.input.off(Phaser.Input.Events.POINTER_WHEEL, this.onWheel, this);
  }

  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    this.fingers = this.twoFingers();
    if (this.fingers) {
      this.cancelDrag(); // Neither finger is a click any more.
      return;
    }
    if (!pointer.leftButtonDown() && !pointer.middleButtonDown()) return;
    this.glide = null;
    this.dragStart = { x: pointer.x, y: pointer.y };
    this.dragging = false;
    this.pressed = pointer;
    this.grabbed = pointer.leftButtonDown()
      ? this.options.grab(this.pointerToWorld(pointer), pointer)
      : null;
  }

  private onPointerMove(pointer: Phaser.Input.Pointer): void {
    const fingers = this.twoFingers();
    if (this.fingers && fingers) {
      const limits = { min: this.minZoom(), max: MAX_ZOOM };
      this.apply(pinch(this.state(), this.fingers, fingers, limits));
      this.fingers = fingers;
      return;
    }
    if (!this.dragStart || !pointer.isDown) return;
    if (
      !this.dragging &&
      Math.hypot(pointer.x - this.dragStart.x, pointer.y - this.dragStart.y) < DRAG_THRESHOLD
    )
      return;
    this.dragging = true;
    if (this.grabbed) {
      this.grabbed.move(this.pointerToWorld(pointer));
      return;
    }
    const s = this.state();
    this.apply({
      ...s,
      scrollX: s.scrollX - (pointer.x - pointer.prevPosition.x) / s.zoom,
      scrollY: s.scrollY - (pointer.y - pointer.prevPosition.y) / s.zoom,
    });
  }

  private twoFingers(): [Point, Point] | null {
    const { pointer1: a, pointer2: b } = this.scene.input;
    if (!a?.isDown || !b?.isDown) return null;
    return [
      { x: a.x, y: a.y },
      { x: b.x, y: b.y },
    ];
  }

  private onPointerUp(pointer: Phaser.Input.Pointer): void {
    if (this.fingers) {
      this.endPinch();
      return;
    }
    const wasClick = this.dragStart && !this.dragging && pointer.leftButtonReleased();
    const dropped = this.dragging ? this.grabbed : null;
    if (dropped) this.grabbed = null; // It is dropped, not cancelled.
    this.cancelDrag();
    dropped?.drop(this.pointerToWorld(pointer));
    if (wasClick) this.options.onClick(this.pointerToWorld(pointer), pointer);
  }

  /** The finger that stays down goes on dragging the map, without becoming a click. */
  private endPinch(): void {
    this.fingers = null;
    const { pointer1, pointer2 } = this.scene.input;
    const left = [pointer1, pointer2].find((p) => p?.isDown);
    if (!left) return;
    this.dragStart = { x: left.x, y: left.y };
    this.dragging = true;
  }

  private cancelDrag(): void {
    if (this.dragging) this.grabbed?.cancel();
    this.grabbed = null;
    this.pressed = null;
    this.dragStart = null;
    this.dragging = false;
  }

  private onPointerUpOutside(): void {
    if (this.fingers) this.endPinch();
    else this.cancelDrag();
  }

  private onWheel(pointer: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number): void {
    this.glide = null;
    const s = this.state();
    const next = clamp(s.zoom * WHEEL_ZOOM_FACTOR ** -dy, this.minZoom(), MAX_ZOOM);
    this.apply(zoomAt(s, { x: pointer.x, y: pointer.y }, next));
  }
}
