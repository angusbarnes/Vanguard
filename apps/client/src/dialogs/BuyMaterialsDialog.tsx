import { useState } from 'react';
import { materialsOfferSchema, type BuyMaterials, type MaterialsOffer } from '@vanguard/shared';
import { ApiRequestError } from '../api/http';
import { AmountList, AssetIcon } from '../components/Assets';
import { COINS } from '../game/bank';
import { usePlay } from '../state/play';
import { useCommand } from '../state/useCommand';
import { Failure } from '../ui/controls';
import { Dialog } from '../ui/Window';

/** An order that can be made with or without agreeing to buy what is missing. */
type Order = (buy?: BuyMaterials) => Promise<void>;

interface Pending {
  offer: MaterialsOffer;
  order: Order;
}

const offerIn = (error: unknown): MaterialsOffer | null =>
  error instanceof ApiRequestError && error.code === 'CAN_BUY_MATERIALS'
    ? materialsOfferSchema.parse(error.details)
    : null;

/**
 * Asks whether to buy the missing materials of an order from the market (spec
 * 8.8). Give orders through `attempt`, and show `dialog` while it is there.
 */
export function useBuyingMissing() {
  const [pending, setPending] = useState<Pending | null>(null);
  const attempt = async (order: Order) => {
    try {
      await order();
    } catch (error) {
      const offer = offerIn(error);
      if (!offer) throw error;
      setPending({ offer, order });
    }
  };
  const dialog = pending && (
    <Confirm
      pending={pending}
      onOffer={(offer) => setPending({ ...pending, offer })}
      onClose={() => setPending(null)}
    />
  );
  return { attempt, dialog };
}

function Confirm({
  pending: { offer, order },
  onOffer,
  onClose,
}: {
  pending: Pending;
  onOffer: (offer: MaterialsOffer) => void;
  onClose: () => void;
}) {
  const { game } = usePlay();
  const { busy, error, run } = useCommand();
  const confirm = () =>
    run(async () => {
      try {
        await order({ maxCoins: offer.coins });
        onClose();
      } catch (e) {
        // The price moved: show the new one, and let them decide again.
        const next = offerIn(e);
        if (next) onOffer(next);
        throw e;
      }
    });
  return (
    <Dialog
      title="Buy what is missing?"
      onClose={onClose}
      footer={
        <>
          <div className="dialog-summary">
            <Failure message={error} />
          </div>
          <button type="button" className="btn" onClick={onClose}>
            Not now
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={confirm}>
            Buy and go ahead
          </button>
        </>
      }
    >
      <p>The market has what you lack:</p>
      <AmountList amounts={offer.goods} />
      <p className="between order-total">
        <span>You pay</span>
        <span className="with-icon number">
          <AssetIcon id={COINS} />
          {offer.coins.toLocaleString()}
        </span>
      </p>
      {offer.tax > 0 && <p className="muted">With {offer.tax.toLocaleString()} market tax</p>}
      <p className="muted">
        You have {game.coins.toLocaleString()} coins to spend. The goods go straight into what you
        are ordering.
      </p>
    </Dialog>
  );
}
