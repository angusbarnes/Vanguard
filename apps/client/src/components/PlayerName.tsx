import { cssColour, playerColour } from '../game/colours';

/** A small square in a player's colour. Decorative: name the player nearby. */
export function PlayerMark({ colour }: { colour: number }) {
  return (
    <span
      className="player-mark"
      aria-hidden
      style={{ background: cssColour(playerColour(colour)) }}
    />
  );
}

/** "Owned by you" or "Owned by Bob", with the colour that is on the map. */
export function OwnedBy({
  item,
  own,
}: {
  item: { ownerName: string; ownerColour: number };
  own: boolean;
}) {
  return (
    <>
      Owned by <PlayerMark colour={item.ownerColour} />
      {own ? 'you' : item.ownerName}
    </>
  );
}
