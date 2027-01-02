# The client

`apps/client` is a React application with a Phaser canvas for the map, built with Vite.

## Two halves and a bridge

| React                                       | Phaser                                           |
| ------------------------------------------- | ------------------------------------------------ |
| Windows, cards, dialogs, bars               | Terrain, buildings, armies, effects              |
| Talks to the server                         | Never does                                       |
| Tells Phaser what to draw and where to look | Tells React what was clicked and what is in view |

They never call each other. Everything goes through typed events in
[bridge.ts](../../apps/client/src/game/bridge.ts). Phaser is loaded separately, as it is most of the download.

| Folder in `src`                                 | What is in it                                                                                                   |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `api`                                           | One function per request                                                                                        |
| `sockets`                                       | The connection and its events                                                                                   |
| `state`                                         | Hooks that hold what is known: `useArea` (the map around the view), `ownBuildings`, `useGameTime`, `useCommand` |
| `game`                                          | Logic for display (previews, labels, abilities), and in `scenes`, `rendering`, `map` the Phaser part            |
| `ui`                                            | The pieces that everything is made of: cards, slots, windows, controls, drag and drop                           |
| `windows`, `cards`, `dialogs`, `hud`, `screens` | What the player sees                                                                                            |

## Calculating along

The client has the same definitions and engine as the server. Between events it works out by itself where an army is, how much a mine holds and what an order
would cost. So the server sends nothing while nothing happens. All of it is **for display**. If the server refuses, its message is shown.

Because of this, client and server have to be of the same version.

## Principles of the interface

- **Six sections** (Build, Buildings, Stores, Army, Research, Trade), with keys 1 to 6. Alt shows the detailed view of the map, M sends an army, Enter confirms,
  Escape goes back.
- **One anatomy for cards:** what it is, how it is, what it does, what you can do. Every building uses the same card, filled from its definition. A new building needs no
  interface code.
- **Show the consequence before the click:** cost, duration, range, way, and the reason if it is not possible.
- **Names of things come from the definitions**, labels for abilities from `game/abilities.ts`.
- **It works at 375 px.** Check every change at phone and desktop width. Up to 640 px it is compact; from 1360 px windows stand side by side.
- Use the pieces in `ui/` before you make new ones.
- Lines on the map: green delivers, red draws, blue is a schedule, faint is automatic.

## Map and pictures

- Terrain comes in chunks as they are looked at. An overview of the whole map is loaded at the start for the far view.
- Zoomed out, buildings are drawn as groups, then as settlements.
- `public/assets/manifest.json` maps ids to frames. A missing picture is replaced and breaks nothing. Tiles and buildings have 32×32 pixels, icons 16×16.
- Sprites of armies, convoys and builders are drawn in grey and tinted in the colour of their owner.
- All art is provisional. `pnpm assets:placeholder` makes what is missing. How something looks is a matter of the client, and never in the shared definitions.
