import { ownArmies } from '../game/armies';
import { usePlay } from '../state/play';
import { useUi, type Section } from '../state/ui';
import { Window } from '../ui/Window';
import { ArmiesTab, BattlesTab, UnitsTab } from './ArmyWindow';
import { BankTab } from './BankTab';
import { BuildTab } from './BuildWindow';
import { BuildingsTab, CollectAllButton } from './BuildingsWindow';
import { ConvoysTab } from './ConvoysTab';
import { GoodsTab } from './GoodsTab';
import { HistoryTab } from './HistoryTab';
import { MarketTab } from './MarketTab';
import { ResearchTab } from './ResearchWindow';
import { ShipTab } from './ShipTab';
import { NewOfferTab } from './NewOfferTab';
import { OffersTab, PastOffersTab } from './OffersTab';
import { TrophiesTab } from './TrophiesTab';

/** The window of the section that is open. */
export function SectionWindow({ section }: { section: Section }) {
  const { game, playerId } = usePlay();
  const { tab, open, closeSection } = useUi();
  const common = { tab, onClose: closeSection };
  switch (section) {
    case 'build':
      return (
        <Window title="Build" icon="build" {...common}>
          <BuildTab />
        </Window>
      );
    case 'buildings':
      return (
        <Window title="Buildings" icon="buildings" aside={<CollectAllButton />} {...common}>
          <BuildingsTab />
        </Window>
      );
    case 'stores': {
      const convoys = game.convoys.filter((c) => c.ownerId === playerId).length;
      return (
        <Window
          title="Stores"
          icon="stores"
          wide
          tabs={[
            { id: 'goods', label: 'Goods' },
            { id: 'ship', label: 'Ship' },
            { id: 'convoys', label: 'Convoys', count: convoys },
            { id: 'trophies', label: 'Trophies' },
            { id: 'history', label: 'History' },
          ]}
          onTab={(id) => open('stores', id as 'goods')}
          {...common}
        >
          {tab === 'goods' && <GoodsTab />}
          {tab === 'ship' && <ShipTab />}
          {tab === 'convoys' && <ConvoysTab />}
          {tab === 'trophies' && <TrophiesTab />}
          {tab === 'history' && <HistoryTab />}
        </Window>
      );
    }
    case 'army': {
      const fighting = game.battles.filter((b) => !b.completedAt).length;
      return (
        <Window
          title="Army"
          icon="army"
          tabs={[
            { id: 'armies', label: 'Armies', count: ownArmies(game.armies).length },
            { id: 'units', label: 'Units' },
            { id: 'battles', label: 'Battles', count: fighting },
          ]}
          onTab={(id) => open('army', id as 'armies')}
          {...common}
        >
          {tab === 'armies' && <ArmiesTab />}
          {tab === 'units' && <UnitsTab />}
          {tab === 'battles' && <BattlesTab />}
        </Window>
      );
    }
    case 'research':
      return (
        <Window title="Research" icon="research" wide {...common}>
          <ResearchTab />
        </Window>
      );
    case 'trade': {
      const offers = game.trades.filter(
        (t) => t.status === 'open' && t.recipient?.id === playerId,
      ).length;
      return (
        <Window
          title="Trade"
          icon="trade"
          wide
          tabs={[
            { id: 'market', label: 'Market' },
            { id: 'bank', label: 'Bank' },
            { id: 'offers', label: 'Offers', count: offers },
            { id: 'new', label: 'New offer' },
            { id: 'past', label: 'Past' },
          ]}
          onTab={(id) => open('trade', id as 'market')}
          {...common}
        >
          {tab === 'market' && <MarketTab />}
          {tab === 'bank' && <BankTab />}
          {tab === 'offers' && <OffersTab />}
          {tab === 'new' && <NewOfferTab />}
          {tab === 'past' && <PastOffersTab />}
        </Window>
      );
    }
  }
}
