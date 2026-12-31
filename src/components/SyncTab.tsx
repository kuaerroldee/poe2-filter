import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Link2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { formatPriceCompact } from '../../shared/evaluator.js';
import { normalizePoeFilterEditUrl } from '../../shared/marketDiff.js';
import type { OAuthStatus, SyncStatus, ValidationResult } from '../types';
import { OAuthSetupDialog } from './OAuthSetupDialog';

interface Props {
  filterText: string;
  validation: ValidationResult;
  syncStatus: SyncStatus;
  hasSnapshot: boolean;
  rates: { exaltedPerDivine: number; exaltedPerChaos: number };
  poeEditUrlInput: string;
  onPoeEditUrlChange: (val: string) => void;
  onMarkSynced: () => void;
  oauthStatus: OAuthStatus | null;
  signedIn: boolean;
  poeFilters: { id: string; filter_name: string; version?: string }[];
  syncBusy: boolean;
  onCopy: () => Promise<void>;
  onDownload: () => Promise<void>;
  onSaveOAuthConfig: (payload: {
    clientId: string;
    clientSecret: string;
    poeFilterName: string;
    poeFilterId: string;
    autoSyncEnabled: boolean;
  }) => Promise<void>;
  onStartOAuth: () => Promise<void>;
  onListFilters: () => Promise<void>;
  onPushFilter: (filterId?: string) => Promise<void>;
  onDisconnectOAuth: () => Promise<void>;
}

function formatRelativeAge(iso: string | null): string {
  if (!iso) return '';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'just now';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function SyncTab({
  filterText,
  validation,
  syncStatus,
  hasSnapshot,
  rates,
  poeEditUrlInput,
  onPoeEditUrlChange,
  onMarkSynced,
  oauthStatus,
  signedIn,
  poeFilters,
  syncBusy,
  onCopy,
  onDownload,
  onSaveOAuthConfig,
  onStartOAuth,
  onListFilters,
  onPushFilter,
  onDisconnectOAuth,
}: Props) {
  const [copied, setCopied] = useState(false);
  const [clientId, setClientId] = useState(oauthStatus?.clientId || '');
  const [clientSecret, setClientSecret] = useState('');
  const [poeFilterName, setPoeFilterName] = useState(oauthStatus?.poeFilterName || 'Wraeclast Profit Ledger (PS5)');
  const [poeFilterId, setPoeFilterId] = useState(oauthStatus?.poeFilterId || '');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(Boolean(oauthStatus?.autoSyncEnabled));
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const redirectUri = `${window.location.origin}/api/oauth/callback`;
  const poeTarget = useMemo(() => normalizePoeFilterEditUrl(poeEditUrlInput), [poeEditUrlInput]);

  const handleCopy = async () => {
    await onCopy();
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  const bannerClass =
    syncStatus.state === 'up_to_date'
      ? 'banner banner-success'
      : syncStatus.state === 'update_recommended'
        ? 'banner banner-warn'
        : 'banner';

  const hasDriftItems = syncStatus.entered.length > 0 || syncStatus.exited.length > 0;

  return (
    <div className="panel-inner">
      <section className="surface">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBlockEnd: '0.5rem' }}>
          <h2 className="surface-title" style={{ margin: 0 }}>PS5 Quick-Sync Workflow</h2>
          {syncStatus.syncedAt ? (
            <span className="muted mono" style={{ fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <Clock size={13} aria-hidden="true" />
              Last synced {formatRelativeAge(syncStatus.syncedAt)} ({new Date(syncStatus.syncedAt).toLocaleString()})
            </span>
          ) : null}
        </div>

        {hasSnapshot ? (
          <div className={bannerClass} style={{ marginBlockEnd: '0.9rem' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                {syncStatus.state === 'up_to_date' ? (
                  <CheckCircle2 size={16} aria-hidden="true" />
                ) : syncStatus.state === 'update_recommended' ? (
                  <AlertTriangle size={16} aria-hidden="true" />
                ) : (
                  <Clock size={16} aria-hidden="true" />
                )}
                {syncStatus.headline}
              </strong>
              <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                {syncStatus.summary}
              </span>
            </div>
            {syncStatus.state !== 'up_to_date' ? (
              <button type="button" className="btn btn-sm" onClick={onMarkSynced}>
                <Check size={13} aria-hidden="true" /> Mark Synced
              </button>
            ) : null}
          </div>
        ) : null}

        {hasSnapshot && hasDriftItems ? (
          <details open={syncStatus.state === 'update_recommended'} style={{ marginBlockEnd: '1rem' }}>
            <summary style={{ cursor: 'pointer', fontSize: '0.84rem', fontWeight: 600 }}>
              View changes since your last PS5 sync (+{syncStatus.entered.length} entered / -{syncStatus.exited.length} dropped)
            </summary>
            <div className="sync-drift-grid">
              {syncStatus.entered.length > 0 ? (
                <div className="sync-drift-box">
                  <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--success)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                    <ArrowUpRight size={14} aria-hidden="true" /> Newly Above Cutoff ({syncStatus.entered.length})
                  </div>
                  <ul className="sync-drift-list">
                    {syncStatus.entered.slice(0, 8).map((item) => (
                      <li key={item.id}>
                        <span>{item.name}</span>
                        <span className="mono trend-up">{formatPriceCompact(item.curEx, rates)}</span>
                      </li>
                    ))}
                    {syncStatus.entered.length > 8 ? (
                      <li className="muted">+{syncStatus.entered.length - 8} more items</li>
                    ) : null}
                  </ul>
                </div>
              ) : null}
              {syncStatus.exited.length > 0 ? (
                <div className="sync-drift-box">
                  <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                    <ArrowDownRight size={14} aria-hidden="true" /> Dropped Below Cutoff ({syncStatus.exited.length})
                  </div>
                  <ul className="sync-drift-list">
                    {syncStatus.exited.slice(0, 8).map((item) => (
                      <li key={item.id}>
                        <span>{item.name}</span>
                        <span className="mono trend-down">{formatPriceCompact(item.curEx, rates)}</span>
                      </li>
                    ))}
                    {syncStatus.exited.length > 8 ? (
                      <li className="muted">+{syncStatus.exited.length - 8} more items</li>
                    ) : null}
                  </ul>
                </div>
              ) : null}
            </div>
          </details>
        ) : null}

        <div className="field" style={{ marginBlockEnd: '0.9rem' }}>
          <label htmlFor="poe-direct-url" className="field-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <Link2 size={14} aria-hidden="true" />
            Direct pathofexile.com Filter URL or Code (Saved on this Device)
          </label>
          <input
            id="poe-direct-url"
            type="text"
            className="text-input mono"
            placeholder="e.g. https://www.pathofexile.com/item-filter/AbCd1234/edit or AbCd1234"
            value={poeEditUrlInput}
            onChange={(e) => onPoeEditUrlChange(e.target.value)}
          />
          {!poeTarget.valid ? (
            <span style={{ fontSize: '0.78rem', color: 'var(--danger)' }}>
              Enter a pathofexile.com item filter URL or short filter code (e.g. <code>AbCd1234</code>).
            </span>
          ) : poeTarget.isDirectEdit ? (
            <span style={{ fontSize: '0.78rem', color: 'var(--success)' }}>
              Direct 1-tap edit link ready: <code className="mono">{poeTarget.url.replace('https://www.', '')}</code>
            </span>
          ) : (
            <span className="muted" style={{ fontSize: '0.78rem' }}>
              Paste your PoE 2 filter link once so Step 2 opens your exact edit box. Need a new filter?{' '}
              <a href="https://www.pathofexile.com/item-filter/create" target="_blank" rel="noopener noreferrer">
                Create one on pathofexile.com
              </a>
              .
            </span>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginBlockEnd: '1rem' }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!validation.valid}
            onClick={handleCopy}
          >
            {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            {copied ? 'Copied & Sync Baseline Saved!' : '1. Copy .filter'}
          </button>

          <a
            href={poeTarget.url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn"
          >
            {poeTarget.isDirectEdit ? '2. Open My Filter Editor' : '2. Open pathofexile.com Filters'}{' '}
            <ExternalLink size={14} aria-hidden="true" />
          </a>

          <button
            type="button"
            className="btn"
            disabled={!validation.valid}
            onClick={onDownload}
          >
            <Download size={15} aria-hidden="true" /> Download .filter
          </button>
        </div>

        <ol className="steps-list">
          <li>Tap <strong>1. Copy .filter</strong> above — every long list is chunked under 860 characters so mobile &amp; desktop paste never glitches.</li>
          <li>Tap <strong>2. {poeTarget.isDirectEdit ? 'Open My Filter Editor' : 'Open pathofexile.com Filters'}</strong>, select all in the filter box, paste, and click <strong>Submit</strong> (ensure Game is set to <strong>PoE 2</strong>).</li>
          <li>On PS5: press <strong>Options → Game → Item Filter</strong> and click <strong>Refresh</strong>.</li>
          <li>Next session, hit <strong>Refresh Prices</strong> up top — the badge will tell you if anything crossed your cutoff before you bother re-pasting.</li>
        </ol>
      </section>

      <section className="surface">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem' }}>
          <h2 className="surface-title" style={{ margin: 0 }}>
            {validation.valid ? (
              <ShieldCheck size={18} style={{ color: 'var(--success)' }} aria-hidden="true" />
            ) : (
              <AlertTriangle size={18} style={{ color: 'var(--danger)' }} aria-hidden="true" />
            )}
            PS5 Filter Validator: {validation.valid ? 'Ready for Console' : `${validation.errors.length} Error(s)`}
          </h2>
          <span className="mono muted" style={{ fontSize: '0.8rem' }}>
            {validation.stats.showBlocks} Show · {validation.stats.hideBlocks} Hide · {validation.stats.lineCount} lines · max {validation.stats.maxLineLength ?? 0} chars/line · {(validation.stats.byteSize / 1024).toFixed(1)} KB
          </span>
        </div>

        {validation.errors.length > 0 ? (
          <ul style={{ color: 'var(--danger)', fontSize: '0.84rem', marginTop: '0.65rem' }}>
            {validation.errors.map((e, i) => (
              <li key={i}>Line {e.line}: {e.message}</li>
            ))}
          </ul>
        ) : (
          <p className="surface-desc" style={{ marginTop: '0.5rem', marginBottom: 0 }}>
            Zero console-incompatible directives detected (chunked copy-paste-safe lines, no <code>Import</code>, no <code>CustomAlertSound</code>, built-in alert IDs 1–16 only, valid RGBA and font sizes, unconditional catch-all <code>Hide</code> present).
          </p>
        )}

        {validation.warnings.length > 0 ? (
          <ul style={{ color: 'var(--warning)', fontSize: '0.82rem', marginTop: '0.5rem', marginBottom: 0 }}>
            {validation.warnings.map((w, i) => (
              <li key={i}>Line {w.line}: {w.message}</li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="surface">
        <details>
          <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: '0.95rem' }}>
            Inspect Generated .filter Source ({validation.stats.lineCount} lines)
          </summary>
          <pre className="filter-code" style={{ marginTop: '0.75rem' }}>
            {filterText}
          </pre>
        </details>
      </section>

      <section className="surface">
        <details>
          <summary className="oauth-collapsed-summary">
            <span>Official GGG OAuth Auto-Sync (Paused — GGG Registrations Closed)</span>
            <span className="sync-pill">Ready when GGG reopens</span>
          </summary>

          <div style={{ marginTop: '0.85rem' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBlockEnd: '0.45rem' }}>
              <p className="surface-desc" style={{ margin: 0 }}>
                GGG currently has new OAuth application registrations closed. Our full OAuth 2.1 integration stays ready here whenever GGG reopens registrations — no setup needed right now.
              </p>
              <button type="button" className="btn btn-sm" onClick={() => dialogRef.current?.showModal()}>
                <BookOpen size={14} aria-hidden="true" /> Setup Guide
              </button>
            </div>

            {!signedIn ? (
              <div className="banner" style={{ marginTop: '0.65rem', marginBottom: 0 }}>
                <span>Sign in with Google using the button in the top bar if you already have an approved GGG OAuth client.</span>
              </div>
            ) : (
              <div style={{ marginTop: '0.75rem' }}>
                {oauthStatus?.connected ? (
                  <div className="banner banner-success">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                      <CheckCircle2 size={16} aria-hidden="true" />
                      Connected{oauthStatus.poeUsername ? ` as ${oauthStatus.poeUsername}` : ''}
                      {oauthStatus.lastSyncAt ? ` · Last sync ${new Date(oauthStatus.lastSyncAt).toLocaleString()}` : ''}
                    </span>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                      <button type="button" className="btn btn-sm" onClick={onListFilters} disabled={syncBusy}>
                        <RefreshCw size={13} aria-hidden="true" /> Load Filters
                      </button>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => onPushFilter(poeFilterId || undefined)} disabled={syncBusy || !validation.valid}>
                        Sync to PoE 2 Now
                      </button>
                    </div>
                  </div>
                ) : null}

                {poeFilters.length > 0 ? (
                  <div className="field" style={{ marginBlockEnd: '0.85rem' }}>
                    <label htmlFor="select-poe-filter" className="field-label">Target Online PoE 2 Filter</label>
                    <select
                      id="select-poe-filter"
                      className="select-input"
                      value={poeFilterId}
                      onChange={(e) => setPoeFilterId(e.target.value)}
                    >
                      <option value="">Create new PoE 2 filter</option>
                      {poeFilters.map((f) => (
                        <option key={f.id} value={f.id}>{f.filter_name} ({f.id})</option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <div className="controls-grid" style={{ marginBlockEnd: '0.85rem' }}>
                  <div className="field">
                    <label htmlFor="oauth-client-id" className="field-label">GGG Client ID</label>
                    <input
                      id="oauth-client-id"
                      type="text"
                      className="text-input"
                      placeholder="your-approved-client-id"
                      value={clientId || oauthStatus?.clientId || ''}
                      onChange={(e) => setClientId(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="oauth-client-secret" className="field-label">
                      GGG Client Secret {oauthStatus?.hasClientSecret ? '(saved — leave blank to keep)' : ''}
                    </label>
                    <input
                      id="oauth-client-secret"
                      type="password"
                      className="text-input"
                      placeholder={oauthStatus?.hasClientSecret ? '••••••••••••' : 'Paste secret'}
                      value={clientSecret}
                      onChange={(e) => setClientSecret(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="oauth-filter-name" className="field-label">Online Filter Name</label>
                    <input
                      id="oauth-filter-name"
                      type="text"
                      maxLength={60}
                      className="text-input"
                      value={poeFilterName}
                      onChange={(e) => setPoeFilterName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="oauth-filter-id" className="field-label">Existing Filter ID (optional)</label>
                    <input
                      id="oauth-filter-id"
                      type="text"
                      className="text-input mono"
                      placeholder="Leave blank to create"
                      value={poeFilterId || oauthStatus?.poeFilterId || ''}
                      onChange={(e) => setPoeFilterId(e.target.value)}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem' }}>
                  <label className="toggle-label">
                    <input
                      type="checkbox"
                      checked={autoSyncEnabled}
                      onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                    />
                    Enable automatic hourly sync
                  </label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <button
                      type="button"
                      className="btn"
                      disabled={syncBusy}
                      onClick={() =>
                        onSaveOAuthConfig({
                          clientId: clientId || oauthStatus?.clientId || '',
                          clientSecret,
                          poeFilterName,
                          poeFilterId: poeFilterId || oauthStatus?.poeFilterId || '',
                          autoSyncEnabled,
                        })
                      }
                    >
                      Save OAuth Settings
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={syncBusy || !oauthStatus?.configured}
                      onClick={onStartOAuth}
                    >
                      Authorize PoE Account
                    </button>
                    {oauthStatus?.configured ? (
                      <button type="button" className="btn btn-danger" disabled={syncBusy} onClick={onDisconnectOAuth}>
                        <Trash2 size={14} aria-hidden="true" /> Disconnect
                      </button>
                    ) : null}
                  </div>
                </div>
                {oauthStatus?.lastSyncStatus ? (
                  <p className="muted" style={{ fontSize: '0.8rem', marginTop: '0.65rem', marginBottom: 0 }}>
                    Status: {oauthStatus.lastSyncStatus}
                  </p>
                ) : null}
              </div>
            )}
          </div>
        </details>
      </section>

      <OAuthSetupDialog dialogRef={dialogRef} redirectUri={redirectUri} />
    </div>
  );
}
