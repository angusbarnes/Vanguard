# Plan: interface overhaul (2027-01-01)

A redesign of the React and Phaser client. No server, engine or API changes. The result is described in spec 17.18.

## What each feature is for, and what stood in its way

| Feature       | The question it answers                                | What was wrong                                                                                      | Now                                                                                        |
| ------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Map           | What is happening, and where do I act?                 | Panels covered it while the player had to click it. One tap on a phone sent an army without a check | Choosing a place hides every panel. A touch shows the order first, and a button gives it   |
| Building      | What can I build, and where?                           | Tile first, then a list of what is not possible there                                               | Building first, then the tile, with possible tiles lit up. Tile first still works          |
| Stores        | What do I have, where is it, and how do I move it?     | A table; moving goods meant finding a building, a fold-out and a column of number fields            | An inventory of slots by store. Goods are dragged or tapped from one store to another      |
| Army          | What are my forces doing, and what should they do now? | A long panel of text and forms                                                                      | Orders as buttons at the top, units as slots, one window for deploy, split, merge, station |
| Buildings     | What needs me?                                         | One tab among five, in the order of the definitions                                                 | A section of its own, what needs attention first, with the action in the row               |
| Research      | What should I aim for?                                 | A flat list of 30                                                                                   | A tree (a grouped list on phones)                                                          |
| Trade, market | What do I give and what do I get?                      | Two menus, forms with fold-outs                                                                     | One section: market, offers, and a barter table with two sides                             |

## Principles

1. **The map stays usable.** Anything that needs the map takes the panels away and leaves one bar that says what a click will do.
2. **One anatomy.** Everything selected has the same card: picture, name, status, a row of actions, then details. Every menu is the same window with the same tabs.
3. **Things are slots.** Goods, units and trophies always look like the same square with a number, and act alike: tap to choose an amount, drag to move all.
4. **Act where you look.** A list offers the obvious action in the row.
5. **Rules on request.** Explanations move behind an "i"; numbers that matter to the decision stay.
6. **Drag is never the only way.** Everything that can be dragged can be tapped, and works with a keyboard.

## Layouts

- **Desktop (from 1024 px):** rail on the left, windows beside it, the selected thing on the right. With nothing selected, the right side has an overview of alerts, armies and whatever is under way.
- **Compact (phones and tablets):** the map fills the screen, sections are a bar at the thumb, windows cover the screen, and the selected thing is a sheet that starts small, with name and actions, and is pulled up for details.
- **A phone on its side** uses the desktop arrangement with narrow bars.

## Look

Ink-blue slate with brass, so that the interface stands apart from the green and sand of the map. DIN-like system fonts for headings and numbers, buttons with a lip, slots that look pressed in, and pixel art at whole multiples of its size. No new dependencies.

## Steps

1. Theme, primitives (window, sheet, dialog, slot, quantity, tabs, hints, dragging) and shell.
2. Map: order and placement modes, pending targets, overlay, insets, starting view.
3. Army: card, orders, troop window, army choice.
4. Stores: goods, shipping, convoys, trophies, history.
5. Buildings, building card, build menu, research, trade, market, battle.
6. Check at 375, 768, 1024 and 1440 px; typecheck, lint, tests; spec, guide and backlog.

## Not included

Tailwind (backlog U11), new art (U8), and anything that needs the server, such as cancelling construction (G3).
