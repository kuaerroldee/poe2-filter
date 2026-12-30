import { useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  AlertTriangle,
  RefreshCw,
  ShieldCheck,
  Trash2,
  BookOpen,
} from 'lucide-react';
import type { OAuthStatus, ValidationResult } from '../types';
import { OAuthSetupDialog } from './OAuthSetupDialog';

interface Props {
  filterText: string;
  validation: ValidationResult;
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

export function SyncTab({
  filterText,
  validation,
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

  const handleCopy = async () => {
    await onCopy();
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="panel-inner">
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
            {validation.stats.showBlocks} Show · {validation.stats.hideBlocks} Hide · {validation.stats.lineCount} lines · {(validation.stats.byteSize / 1024).toFixed(1)} KB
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
            Zero console-incompatible directives detected (no <code>Import</code>, no <code>CustomAlertSound</code>, built-in alert IDs 1–16 only, valid RGBA and font sizes, unconditional catch-all <code>Hide</code> present).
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
        <h2 className="surface-title">Day-1 PS5 Workflow (Works Immediately)</h2>
        <p className="surface-desc">
          Paste this single self-contained filter directly into your Path of Exile account — it syncs straight to your PS5 when you hit Refresh in-game.
        </p>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginBlockEnd: '1rem' }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!validation.valid}
            onClick={handleCopy}
          >
            {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            {copied ? 'Copied PS5 Filter!' : 'Copy .filter'}
          </button>

          <button
            type="button"
            className="btn"
            disabled={!validation.valid}
            onClick={onDownload}
          >
            <Download size={15} aria-hidden="true" /> Download .filter
          </button>

          <a
            href="https://www.pathofexile.com/account/view-profile/item-filters"
            target="_blank"
            rel="noopener noreferrer"
            className="btn"
          >
            Open pathofexile.com Filters <ExternalLink size={14} aria-hidden="true" />
          </a>
        </div>

        <ol className="steps-list">
          <li>Click <strong>Copy .filter</strong> above.</li>
          <li>Open <strong>pathofexile.com</strong> Item Filters, choose <strong>Game: PoE 2</strong>, and create or edit your private filter.</li>
          <li>Paste the contents and click <strong>Submit</strong>.</li>
          <li>On PS5: press <strong>Options → Game → Item Filter</strong>, select your filter, and click <strong>Refresh</strong>.</li>
        </ol>
      </section>

      <section className="surface">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBlockEnd: '0.4rem' }}>
          <h2 className="surface-title" style={{ margin: 0 }}>Official PoE 2 Account Auto-Sync (OAuth 2.1)</h2>
          <button type="button" className="btn btn-sm" onClick={() => dialogRef.current?.showModal()}>
            <BookOpen size={14} aria-hidden="true" /> Setup Guide
          </button>
        </div>
        <p className="surface-desc">
          Once GGG approves your OAuth client, enter your credentials below to push hourly updates straight to your PS5 online filter list. Credentials stay strictly server-side and are never returned to the browser.
        </p>

        {!signedIn ? (
          <div className="banner">
            <span>Sign in with Google using the button in the top bar to connect your PoE account and enable hourly auto-sync.</span>
          </div>
        ) : (
          <>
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
          </>
        )}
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

      <OAuthSetupDialog dialogRef={dialogRef} redirectUri={redirectUri} />
    </div>
  );
}
