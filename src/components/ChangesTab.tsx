import { ArrowDownRight, ArrowUpRight, Clock } from 'lucide-react';
import { formatPriceCompact } from '../../shared/evaluator.js';
import type { FilterHistoryEntry, MarketDiff } from '../types';

interface Props {
  diff: MarketDiff | null;
  history: FilterHistoryEntry[];
  rates: { exaltedPerDivine: number; exaltedPerChaos: number };
  signedIn: boolean;
}

export function ChangesTab({ diff, history, rates, signedIn }: Props) {
  return (
    <div className="panel-inner">
      <section className="surface">
        <h2 className="surface-title">Hourly Market Changes</h2>
        <p className="surface-desc">
          {diff?.hasBaseline
            ? `Comparing latest snapshot against ${new Date(diff.previousFetchedAt || '').toLocaleString()}.`
            : 'No previous hourly baseline recorded yet. Once a second hourly refresh completes, items entering or leaving your filter will appear here.'}
        </p>

        <div className="split-two">
          <div>
            <h3 style={{ fontSize: '0.9rem', margin: '0 0 0.5rem', display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--success)' }}>
              <ArrowUpRight size={16} aria-hidden="true" /> Entered Your Filter ({diff?.promoted.length || 0})
            </h3>
            {diff && diff.promoted.length > 0 ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Now</th>
                      <th>Delta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diff.promoted.map((m) => (
                      <tr key={m.id}>
                        <td>{m.name}</td>
                        <td className="mono">{formatPriceCompact(m.curEx, rates)}</td>
                        <td className="mono trend-up">+{m.pctChange.toFixed(0)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="muted" style={{ fontSize: '0.84rem' }}>No newly promoted items yet.</div>
            )}
          </div>

          <div>
            <h3 style={{ fontSize: '0.9rem', margin: '0 0 0.5rem', display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--danger)' }}>
              <ArrowDownRight size={16} aria-hidden="true" /> Dropped Below Cutoff ({diff?.demoted.length || 0})
            </h3>
            {diff && diff.demoted.length > 0 ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Now</th>
                      <th>Delta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diff.demoted.map((m) => (
                      <tr key={m.id}>
                        <td>{m.name}</td>
                        <td className="mono">{formatPriceCompact(m.curEx, rates)}</td>
                        <td className="mono trend-down">{m.pctChange.toFixed(0)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="muted" style={{ fontSize: '0.84rem' }}>No demoted items yet.</div>
            )}
          </div>
        </div>
      </section>

      {diff && (diff.topGainers.length > 0 || diff.topLosers.length > 0) ? (
        <section className="surface">
          <h2 className="surface-title">Top Movers (Last Snapshot Pair)</h2>
          <div className="split-two">
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Top Gainer</th><th>Price</th><th>Change</th></tr>
                </thead>
                <tbody>
                  {diff.topGainers.map((m) => (
                    <tr key={m.id}>
                      <td>{m.name}</td>
                      <td className="mono">{formatPriceCompact(m.curEx, rates)}</td>
                      <td className="mono trend-up">+{m.pctChange.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>Top Loser</th><th>Price</th><th>Change</th></tr>
                </thead>
                <tbody>
                  {diff.topLosers.map((m) => (
                    <tr key={m.id}>
                      <td>{m.name}</td>
                      <td className="mono">{formatPriceCompact(m.curEx, rates)}</td>
                      <td className="mono trend-down">{m.pctChange.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}

      <section className="surface">
        <h2 className="surface-title">
          <Clock size={17} aria-hidden="true" /> Your Export &amp; Sync History
        </h2>
        {!signedIn ? (
          <p className="surface-desc" style={{ marginBottom: 0 }}>
            Sign in with Google to view your saved filter exports and PS5 sync history across devices.
          </p>
        ) : history.length === 0 ? (
          <p className="surface-desc" style={{ marginBottom: 0 }}>
            No exports logged yet. Copy, download, or sync a filter from the PS5 Sync tab to start tracking.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Method</th>
                  <th>League</th>
                  <th>Cutoff</th>
                  <th>Shown / Hidden</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td className="mono">{new Date(h.createdAt).toLocaleString()}</td>
                    <td style={{ textTransform: 'uppercase' }}>{h.syncMethod}</td>
                    <td>{h.league}</td>
                    <td className="mono">{h.thresholdLabel}</td>
                    <td className="mono">{h.shownCount} / {h.hiddenCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
