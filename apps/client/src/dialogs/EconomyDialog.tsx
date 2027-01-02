import { useEffect, useState } from 'react';
import type { EconomyResponse, WorldSettings, WorldSettingsResponse } from '@vanguard/shared';
import { fetchEconomy, fetchWorldSettings, updateWorldSettings } from '../api/bank';
import { usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';
import { Failure, Group, Switch } from '../ui/controls';
import { Dialog } from '../ui/Window';
import { MarketControls, ReasonField } from './MarketControls';

const index = (n: number | null) => (n === null ? '–' : n.toFixed(1));

/** For administrators on a large screen: how much money there is, and what steers it (spec 22.6). */
export function EconomyDialog() {
  const { setDialog } = useUi();
  const [economy, setEconomy] = useState<EconomyResponse | null>(null);
  const [settings, setSettings] = useState<WorldSettingsResponse | null>(null);
  const { error, run } = useCommand();
  useEffect(() => {
    let cancelled = false;
    void run(async () => {
      const [e, s] = await Promise.all([fetchEconomy(), fetchWorldSettings()]);
      if (cancelled) return;
      setEconomy(e);
      setSettings(s);
    });
    return () => {
      cancelled = true;
    };
  }, [run]);
  return (
    <Dialog title="Economy" wide onClose={() => setDialog(null)}>
      <Failure message={error} />
      {settings && <Settings known={settings} onSaved={setSettings} />}
      <MarketControls />
      {economy && <Report economy={economy} />}
      {!economy && !error && <p className="muted">Loading…</p>}
    </Dialog>
  );
}

function Settings({
  known,
  onSaved,
}: {
  known: WorldSettingsResponse;
  onSaved: (settings: WorldSettingsResponse) => void;
}) {
  const { game } = usePlay();
  const { busy, error, run } = useCommand();
  const { serverTariffPercent, marketTaxPercent, marketDrift } = known.settings;
  const [tariff, setTariff] = useState(String(serverTariffPercent));
  const [tax, setTax] = useState(String(marketTaxPercent));
  const [drift, setDrift] = useState(marketDrift);
  const [reason, setReason] = useState('');
  const changes: Partial<WorldSettings> = {
    ...(tariff !== String(serverTariffPercent) && { serverTariffPercent: Number(tariff) }),
    ...(tax !== String(marketTaxPercent) && { marketTaxPercent: Number(tax) }),
    ...(drift !== marketDrift && { marketDrift: drift }),
  };
  return (
    <Group
      title="Settings"
      hint="The tariff takes this part of all the coins of every player, once per real day at midnight UTC. The market tax is taken from the coins of every order on the market. Both go to the server's account. Without random movement, every market price goes to its normal level, or to its target."
    >
      <form
        className="tile-card"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const saved = await updateWorldSettings({ changes, reason });
            onSaved(saved);
            setTariff(String(saved.settings.serverTariffPercent));
            setTax(String(saved.settings.marketTaxPercent));
            setDrift(saved.settings.marketDrift);
            setReason('');
            game.notify('The settings are changed.');
          });
        }}
      >
        <Switch label="Market prices move at random" checked={drift} onChange={setDrift} />
        <div className="fields">
          <label className="field">
            Daily tariff, %
            <input
              type="number"
              min={0}
              max={100}
              step="any"
              required
              value={tariff}
              onChange={(e) => setTariff(e.target.value)}
            />
            <small>Normally {known.defaults.serverTariffPercent}%</small>
          </label>
          <label className="field">
            Market tax, %
            <input
              type="number"
              min={0}
              max={100}
              step="any"
              required
              value={tax}
              onChange={(e) => setTax(e.target.value)}
            />
            <small>Normally {known.defaults.marketTaxPercent}%</small>
          </label>
          <ReasonField value={reason} onChange={setReason} />
        </div>
        <Failure message={error} />
        <div className="row end">
          <button
            type="submit"
            className="btn primary"
            disabled={busy || Object.keys(changes).length === 0}
          >
            Change
          </button>
        </div>
      </form>
    </Group>
  );
}

function Report({ economy }: { economy: EconomyResponse }) {
  const { supply, players, priceIndex, days, treasury } = economy;
  return (
    <>
      <Group
        title="Money"
        hint="The price index is what the market pays now for a commodity compared to its base price, on average. 100 is the base price."
      >
        <ul className="facts">
          <li>
            <span>Coins in the world</span>
            <strong className="number">{supply.toLocaleString()}</strong>
          </li>
          <li>
            <span>Price index</span>
            <strong className="number">{index(priceIndex)}</strong>
          </li>
        </ul>
      </Group>
      <Group
        title="Server account"
        hint="What the server has taken from players. Nothing can be paid out of it yet."
      >
        <ul className="facts">
          <li>
            <span>Coins held</span>
            <strong className="number">{treasury.coins.toLocaleString()}</strong>
          </li>
          <li>
            <span>From tariffs</span>
            <strong className="number">{treasury.tariffs.toLocaleString()}</strong>
          </li>
          <li>
            <span>From market tax</span>
            <strong className="number">{treasury.marketTax.toLocaleString()}</strong>
          </li>
        </ul>
      </Group>
      <Group
        title="By day"
        hint="Real days, in UTC. Coins are created when the market or a building pays them out, and destroyed when they are spent or lost. What goes to the server is held, not destroyed. The index of a day is what goods really went for."
      >
        <table className="data-table">
          <thead>
            <tr>
              <th>Day</th>
              <th className="numeric">Created</th>
              <th className="numeric">Destroyed</th>
              <th className="numeric">Tariff</th>
              <th className="numeric">Market tax</th>
              <th className="numeric">Net</th>
              <th className="numeric">Price index</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}>
                <td>{d.date}</td>
                <td className="numeric">{d.created.toLocaleString()}</td>
                <td className="numeric">{d.destroyed.toLocaleString()}</td>
                <td className="numeric">{d.tariff.toLocaleString()}</td>
                <td className="numeric">{d.marketTax.toLocaleString()}</td>
                <td className="numeric">
                  {(d.created - d.destroyed - d.tariff - d.marketTax).toLocaleString()}
                </td>
                <td className="numeric">{index(d.priceIndex)}</td>
              </tr>
            ))}
          </tbody>
          {days.length === 0 && <caption>No coins came or went in the last two weeks.</caption>}
        </table>
      </Group>
      <Group title="By player">
        <table className="data-table">
          <thead>
            <tr>
              <th>Player</th>
              <th className="numeric">In accounts</th>
              <th className="numeric">In offers</th>
              <th className="numeric">Share</th>
            </tr>
          </thead>
          <tbody>
            {players.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td className="numeric">{p.accounts.toLocaleString()}</td>
                <td className="numeric">{p.inOffers.toLocaleString()}</td>
                <td className="numeric">
                  {supply > 0 ? ((100 * (p.accounts + p.inOffers)) / supply).toFixed(1) : '0.0'}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Group>
    </>
  );
}
