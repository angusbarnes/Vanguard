# Configuration and control

Everything a server owner can set, where it is, and what it takes for a change to come into force.

| Document                         | Read it for                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------ |
| [server.md](server.md)           | Environment variables, commands, admin settings while the game runs, maps and resets |
| [game-config.md](game-config.md) | Every world-wide rule in `GAME_CONFIG`, one by one                                   |
| [definitions.md](definitions.md) | How definition files work; terrain, tags, resources, items, units, recipes, research |
| [buildings.md](buildings.md)     | Every field of a building, and the abilities that can be combined                    |
| [modding.md](modding.md)         | Worked examples: adding goods, units, research, buildings and crops                  |

## Which lever do I need?

| I want to change…                                     | Lever                                               | Takes effect                      |
| ----------------------------------------------------- | --------------------------------------------------- | --------------------------------- |
| Port, database, save interval, password storage       | Environment ([server.md](server.md#environment))    | Restart of the server             |
| Game speed, pause                                     | Admin window in the game, or `/api/admin/clock`     | At once                           |
| Market tax, daily tariff, random price movement       | Admin window, or `/api/admin/settings`              | At once                           |
| The price, target, spread or stock of one commodity   | Admin window, or `/api/admin/market/:assetId`       | At once                           |
| Give or take goods and coins of a player              | `/api/admin/assets/adjust`                          | At once                           |
| Battle, convoy, market, population rules for everyone | `GAME_CONFIG` ([game-config.md](game-config.md))    | Restart; rebuild of the client    |
| What exists, and its costs and abilities              | Definition files ([definitions.md](definitions.md)) | Restart; rebuild of the client    |
| Terrain and deposits                                  | The map ([server.md](server.md#maps))               | Import into a world nobody played |

## The three layers

1. **Definitions and `GAME_CONFIG`** are TypeScript data in
   [apps/shared/src/definitions](../../apps/shared/src/definitions), versioned in git. The client has its own copy built
   in, so **server and client must come from the same version**.
2. **World settings** override a few values of `GAME_CONFIG` for one world. They are in the database, with who
   changed them, when and why.
3. **The environment** is about the process, never about the rules.

Nothing is read from a file while the server runs, so an edit to a definition never changes a running game.
