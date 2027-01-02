# What clients are told

Clients send **commands over HTTP** and hear of **changes over Socket.IO**. The only thing they send over the socket is which part of the map they look at.

## Events wait for the commit

`publishToPlayer`, `publishToWorld`, `publishChange` and the rest put a message into the outbox of the running transaction. It is sent after the commit, and
dropped if the turn fails. So nobody is told what did not happen. Publishing outside a turn or `transact` is an error, since nobody would hear it.

Rooms are chosen by the server from the session: `player`, `world` and `session`. A client can't ask for the events of somebody else.

## Two kinds of news

| Kind                    | Examples                                                                                      | Content                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| To a player or everyone | `player.assets.changed`, `world.clock.changed`, `world.market.changed`, `player.notification` | Small. Often just "look again", and the client fetches what it shows |
| About the map           | `area.changed`                                                                                | What is new, different or gone in the area this client looks at      |

All names and contents are typed in [apps/shared/src/types](../../apps/shared/src/types), for both sides.

## The map, by area

The world is divided into chunks of 32×32 tiles.

1. The client sends `area.watch` with the chunks in view, whether it is zoomed far out, and which things it follows (such as a selected army).
2. `AreaFeed` in `visibility/feed.ts` answers with what is there, and **remembers what it has told this client**.
3. When a turn has called `publishChange` for something, the feed works out for each client whether it should see it now and whether it knew of it. So the
   client gets "new", "changed" or "gone", also if an army just walked out of view.
4. Besides its area, a client is always told about its own things, armies that approach its buildings, and targets of its armies.
5. Far out, it gets settlements per block of 4×4 tiles instead of buildings. Land is sent in runs of tiles, with a version.

It all happens inside turns, so that a change never arrives before the picture it belongs to. After a reconnect the client asks for everything again.

**If you change a building, army, convoy or battle, call `publishChange` or `publishBattle`.** Never decide yourself who is told. If part of the interface needs the
whole world (such as all offers), give it a request of its own.

## What a player may know

`visibility/knowledge.ts` is the one place that decides it, in four levels:

| Level        | Who                                                                      | What they see                                                        |
| ------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `everything` | The owner                                                                | All of it                                                            |
| `inside`     | Somebody with a radio tower in reach; for a battle, whoever fought in it | The public view, and garrison, composition or cargo                  |
| `outside`    | Everybody else                                                           | What it is, where, whose, and how large. Decoys as what they imitate |
| `nothing`    | Nobody at present                                                        | Kept for fog of war                                                  |

Answers to HTTP requests and live events both use it. A view that leaves something out must leave it out on the **server**: what is sent is known.

## Presence

A player is present while a socket is open. When the last one closes, the real time is noted in `player_absences`, from which the 12 hours of
[collection](../gameplay/README.md#when-you-are-away) count. At the start of a server everybody is absent.
