import { useEffect, useState } from 'react';
import type { EconomyResponse, WorldSettings, WorldSettingsResponse } from '@vanguard/shared';
import { fetchEconomy, fetchWorldSettings, updateWorldSettings } from '../api/bank';
import { usePlay } from '../state/play';
import { useUi } from '../state/ui';
import { useCommand } from '../state/useCommand';
import { Failure, Group } from '../ui/controls';
import { Dialog } from '../ui/Window';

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
      {economy && <Report economy={economy} />}
      {!economy && !error && <p className="muted">Loading…</p>}
    </Dialog>
  );
}

const toText = (s: WorldSettings) => ({
  tariff: String(s.serverTariffPercent),
  // Without the tail that binary fractions have.
  spread: String(Number((s.marketSpread * 100).toFixed(6))),
});

function Settings({
  known,
  onSaved,
}: {
  known: WorldSettingsResponse;
  onSaved: (settings: WorldSettingsResponse) => void;
}) {
  const { game } = usePlay();
  const { busy, error, run } = useCommand();
  const [draft, setDraft] = useState(() => toText(known.settings));
  const [reason, setReason] = useState('');
  const before = toText(known.settings);
  const defaults = toText(known.defaults);
  const changes: Partial<WorldSettings> = {
    ...(draft.tariff !== before.tariff && { serverTariffPercent: Number(draft.tariff) }),
    ...(draft.spread !== before.spread && { marketSpread: Number(draft.spread) / 100 }),
  };
  const field = (key: 'tariff' | 'spread', label: string) => (
    <label className="field">
      {label}
      <input
        type="number"
        min={0}
        max={100}
        step="any"
        required
        value={draft[key]}
        onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
      />
      <small>Normally {defaults[key]}%</small>
    </label>
  );
  return (
    <Group
      title="Settings"
      hint="The tariff takes this part of all the coins of every player, once per real day at midnight UTC. The spread is how much more the market asks for something than it pays for it."
    >
      <form
        className="tile-card"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            const saved = await updateWorldSettings({ changes, reason });
            onSaved(saved);
            setDraft(toText(saved.settings));
            setReason('');
            game.notify('The settings are changed.');
          });
        }}
      >
        <div className="fields">
          {field('tariff', 'Daily tariff, %')}
          {field('spread', 'Market spread, %')}
          <label className="field">
            Reason
            <input
              type="text"
              required
              minLength={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <small>Kept with the change</small>
          </label>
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
  const { supply, players, priceIndex, days } = economy;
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
        title="By day"
        hint="Real days, in UTC. Coins are created when the market or a building pays them out, and destroyed when they are spent, taxed or lost. The index of a day is what goods really went for."
      >
        <table className="data-table">
          <thead>
            <tr>
              <th>Day</th>
              <th className="numeric">Created</th>
              <th className="numeric">Destroyed</th>
              <th className="numeric">Of that, tariff</th>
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
                <td className="numeric">{(d.created - d.destroyed).toLocaleString()}</td>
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
