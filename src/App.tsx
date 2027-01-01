import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import {
  Compass,
  Sliders,
  TrendingUp,
  UploadCloud,
  RefreshCw,
  LogIn,
  LogOut,
} from 'lucide-react';
import {
  CHANCE_BASE_CATALOG,
  CRAFTING_BASE_CATALOG,
  DEFAULT_CONFIG,
  QUICK_PIN_SUGGESTIONS,
} from '../shared/catalog.js';
import { evaluateMarket } from '../shared/evaluator.js';
import { generatePs5Filter } from '../shared/filterGenerator.js';
import { validatePs5Filter } from '../shared/filterValidator.js';
import { computeSyncStatus, createSyncBaseline } from '../shared/marketDiff.js';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  isEmbeddedPreview,
  signInWithGoogle,
  standaloneUrl,
} from './firebase';
import type {
  FilterConfig,
  FilterHistoryEntry,
  LeagueInfo,
  MarketDiff,
  MarketSnapshot,
  OAuthStatus,
  SyncBaseline,
  SyncStatus,
} from './types';
import { PlaybookTab } from './components/PlaybookTab';
import { SimulatorTab } from './components/SimulatorTab';
import { ChangesTab } from './components/ChangesTab';
import { SyncTab } from './components/SyncTab';

type TabId = 'playbook' | 'simulator' | 'changes' | 'sync';

const SYNC_BASELINE_STORAGE_KEY = 'poe2_ps5_sync_baseline_v1';
const POE_EDIT_URL_STORAGE_KEY = 'poe2_poe_filter_url_v1';
const CUSTOM_OVERRIDES_STORAGE_KEY = 'poe2_custom_overrides_v1';

async function copyTextReliably(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fallback below for restrictive mobile browsers/webviews
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-9999px';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  const ok = document.execCommand('copy');
  document.body.removeChild(ta);
  if (!ok) {
    throw new Error('Clipboard access was blocked — use Download .filter instead.');
  }
}

function loadStoredBaseline(): SyncBaseline | null {
  try {
    const raw = window.localStorage.getItem(SYNC_BASELINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && parsed.syncedAt ? (parsed as SyncBaseline) : null;
  } catch {
    return null;
  }
}

function loadStoredPoeUrl(): string {
  try {
    return window.localStorage.getItem(POE_EDIT_URL_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function loadStoredOverrides(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(CUSTOM_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (typeof k === 'string' && k.length > 0 && Number.isFinite(n) && n >= 0) {
        out[k] = n;
      }
    }
    return out;
  } catch {
    return {};
  }
}

const TABS: { id: TabId; label: string; icon: typeof Compass }[] = [
  { id: 'playbook', label: 'What Dropped?', icon: Compass },
  { id: 'simulator', label: 'Threshold & Simulator', icon: Sliders },
  { id: 'changes', label: 'What Changed', icon: TrendingUp },
  { id: 'sync', label: 'PS5 Sync & Export', icon: UploadCloud },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const h = window.location.hash.replace('#', '');
    return h === 'simulator' || h === 'changes' || h === 'sync' ? h : 'playbook';
  });
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showBrowserSignInLink, setShowBrowserSignInLink] = useState(isEmbeddedPreview);

  const [leagues, setLeagues] = useState<LeagueInfo[]>([
    { id: 'Conquerors of Wraeclast', name: 'Conquerors of Wraeclast' },
    { id: 'HC Conquerors of Wraeclast', name: 'HC Conquerors of Wraeclast' },
    { id: 'Standard', name: 'Standard' },
    { id: 'Hardcore', name: 'Hardcore' },
  ]);
  const [config, setConfig] = useState<FilterConfig>(() => ({
    ...(DEFAULT_CONFIG as FilterConfig),
    customBaseOverrides: loadStoredOverrides(),
  }));
  const [snapshot, setSnapshot] = useState<MarketSnapshot | null>(null);
  const [diff, setDiff] = useState<MarketDiff | null>(null);
  const [loadingMarket, setLoadingMarket] = useState(true);
  const [marketError, setMarketError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error' | 'warn'; text: string } | null>(null);

  const [savedConfigs, setSavedConfigs] = useState<FilterConfig[]>([]);
  const [history, setHistory] = useState<FilterHistoryEntry[]>([]);
  const [saving, setSaving] = useState(false);

  const [syncBaseline, setSyncBaseline] = useState<SyncBaseline | null>(loadStoredBaseline);
  const [poeEditUrlInput, setPoeEditUrlInput] = useState<string>(loadStoredPoeUrl);

  const [oauthStatus, setOauthStatus] = useState<OAuthStatus | null>(null);
  const [poeFilters, setPoeFilters] = useState<{ id: string; filter_name: string; version?: string }[]>([]);
  const [syncBusy, setSyncBusy] = useState(false);

  // Check OAuth callback query params once
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthRes = params.get('oauth');
    if (oauthRes === 'connected') {
      setNotice({ kind: 'success', text: 'Connected your Path of Exile account successfully!' });
      setActiveTab('sync');
      window.history.replaceState({}, '', `${window.location.pathname}#sync`);
    } else if (oauthRes === 'error') {
      setNotice({ kind: 'error', text: `PoE account authorization failed: ${params.get('reason') || 'unknown error'}` });
      setActiveTab('sync');
      window.history.replaceState({}, '', `${window.location.pathname}#sync`);
    }
  }, []);

  // Auth listener & strictly gated Firestore subscriptions
  useEffect(() => {
    let unsubConfigs: (() => void) | null = null;
    let unsubHistory: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (u) => {
      unsubConfigs?.();
      unsubHistory?.();
      unsubConfigs = null;
      unsubHistory = null;
      setUser(u);

      if (!u) {
        setSavedConfigs([]);
        setHistory([]);
        setOauthStatus(null);
        setPoeFilters([]);
        return;
      }

      const cfgQuery = query(
        collection(db, 'filterConfigs'),
        where('ownerId', '==', u.uid),
        limit(20)
      );
      unsubConfigs = onSnapshot(
        cfgQuery,
        (snap) => {
          const rows: FilterConfig[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<FilterConfig, 'id'>),
          }));
          rows.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
          setSavedConfigs(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'filterConfigs')
      );

      const histQuery = query(
        collection(db, 'filterHistory'),
        where('ownerId', '==', u.uid),
        orderBy('createdAt', 'desc'),
        limit(20)
      );
      unsubHistory = onSnapshot(
        histQuery,
        (snap) => {
          const rows: FilterHistoryEntry[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<FilterHistoryEntry, 'id'>),
          }));
          setHistory(rows);
        },
        () => {
          const fallbackQuery = query(
            collection(db, 'filterHistory'),
            where('ownerId', '==', u.uid),
            limit(20)
          );
          unsubHistory = onSnapshot(
            fallbackQuery,
            (s2) => {
              const rows: FilterHistoryEntry[] = s2.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<FilterHistoryEntry, 'id'>),
              }));
              rows.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
              setHistory(rows);
            },
            (err2) => handleFirestoreError(err2, OperationType.LIST, 'filterHistory')
          );
        }
      );
    });

    return () => {
      unsubAuth();
      unsubConfigs?.();
      unsubHistory?.();
    };
  }, []);

  const authHeaders = useCallback(async (extra: Record<string, string> = {}) => {
    const u = auth.currentUser;
    if (!u) throw new Error('Sign in required.');
    const token = await u.getIdToken();
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...extra,
    };
  }, []);

  const loadOAuthStatus = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/oauth/status', { headers });
      if (res.ok) {
        setOauthStatus(await res.json());
      }
    } catch {
      // ignore transient status load failure
    }
  }, [authHeaders]);

  useEffect(() => {
    if (user) loadOAuthStatus();
  }, [user, loadOAuthStatus]);

  // Fetch active leagues once
  useEffect(() => {
    fetch('/api/leagues')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.leagues) && d.leagues.length > 0) {
          setLeagues(d.leagues);
        }
      })
      .catch(() => {});
  }, []);

  // Fetch live market snapshot whenever league changes
  const fetchMarket = useCallback(async (targetLeague: string, force = false) => {
    setLoadingMarket(true);
    setMarketError(null);
    try {
      const url = `/api/market/latest?league=${encodeURIComponent(targetLeague)}${force ? '&force=true' : ''}`;
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setSnapshot(data.snapshot);
      setDiff(data.diff);
      if (data.staleError) {
        setNotice({ kind: 'warn', text: `Using cached prices — live feed note: ${data.staleError}` });
      } else if (force) {
        setNotice({ kind: 'success', text: `Refreshed live prices for ${targetLeague} (${data.snapshot?.source}).` });
      }
    } catch (err) {
      setMarketError(err instanceof Error ? err.message : 'Unable to fetch live market data.');
    } finally {
      setLoadingMarket(false);
    }
  }, []);

  useEffect(() => {
    fetchMarket(config.league, false);
  }, [config.league, fetchMarket]);

  // Persist custom overrides & pinned items locally so phone/browser reloads keep them
  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_OVERRIDES_STORAGE_KEY, JSON.stringify(config.customBaseOverrides || {}));
    } catch {
      // ignore storage quota errors
    }
  }, [config.customBaseOverrides]);

  // Build searchable catalog of PoE 2 BaseTypes + live Exchange prices for quick pinning
  const knownItemCatalog = useMemo(() => {
    const byLower = new Map<string, { name: string; exaltedValue: number; category: string }>();
    for (const item of snapshot?.exchangeItems || []) {
      if (!item?.name || /^Uncut (Skill|Spirit|Support) Gem \(Level \d+\)$/i.test(item.name)) continue;
      byLower.set(item.name.toLowerCase(), {
        name: item.name,
        exaltedValue: Number(item.exaltedValue) || 0,
        category: item.category || 'Exchange',
      });
    }
    for (const t of snapshot?.tabletItems || []) {
      const n = t?.baseType || t?.name;
      if (n && !byLower.has(n.toLowerCase())) {
        byLower.set(n.toLowerCase(), { name: n, exaltedValue: Number(t.exaltedValue) || 0, category: 'Tablet' });
      }
    }
    for (const u of snapshot?.uniqueItems || []) {
      if (u?.baseType && !byLower.has(u.baseType.toLowerCase())) {
        byLower.set(u.baseType.toLowerCase(), { name: u.baseType, exaltedValue: 0, category: 'Unique Base' });
      }
    }
    for (const cb of CHANCE_BASE_CATALOG) {
      if (!byLower.has(cb.baseType.toLowerCase())) {
        byLower.set(cb.baseType.toLowerCase(), { name: cb.baseType, exaltedValue: cb.rawBaseExaltFallback, category: 'Chance Base' });
      }
    }
    for (const cr of CRAFTING_BASE_CATALOG) {
      if (!byLower.has(cr.baseType.toLowerCase())) {
        byLower.set(cr.baseType.toLowerCase(), { name: cr.baseType, exaltedValue: cr.defaultExalt, category: 'Crafting Base' });
      }
    }
    for (const q of QUICK_PIN_SUGGESTIONS) {
      if (!byLower.has(q.toLowerCase())) {
        byLower.set(q.toLowerCase(), { name: q, exaltedValue: 0, category: 'Popular' });
      }
    }
    return [...byLower.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [snapshot]);

  const handleTogglePin = useCallback((rawBaseType: string, minStack?: number) => {
    const cleaned = String(rawBaseType || '').replace(/"/g, '').trim();
    if (!cleaned) return;
    setConfig((prev) => {
      const next = { ...(prev.customBaseOverrides || {}) };
      const existingKey = Object.keys(next).find(
        (k) => k.startsWith('pin:') && k.slice(4).toLowerCase() === cleaned.toLowerCase()
      );
      if (existingKey && minStack === undefined) {
        delete next[existingKey];
        setNotice({ kind: 'success', text: `Removed "${existingKey.slice(4)}" from Always-Show pinned items.` });
      } else {
        const pinCount = Object.keys(next).filter((k) => k.startsWith('pin:')).length;
        if (!existingKey && pinCount >= 60) {
          setNotice({ kind: 'warn', text: 'You can pin up to 60 custom Always-Show items per preset.' });
          return prev;
        }
        const stackVal = Math.max(1, Math.min(100, Math.floor(Number(minStack ?? 1) || 1)));
        if (existingKey && existingKey !== `pin:${cleaned}`) {
          delete next[existingKey];
        }
        next[`pin:${cleaned}`] = stackVal;
        setNotice({
          kind: 'success',
          text: stackVal > 1
            ? `Pinned "${cleaned}" (Stack ${stackVal}+) to always show on your PS5 filter.`
            : `Pinned "${cleaned}" to always show on your PS5 filter.`,
        });
      }
      return { ...prev, customBaseOverrides: next };
    });
  }, []);

  // Evaluate filter & generate PS5-safe .filter text
  const evaluation = useMemo(() => evaluateMarket(snapshot, config), [snapshot, config]);
  const filterText = useMemo(() => generatePs5Filter(evaluation, config), [evaluation, config]);
  const validation = useMemo(() => validatePs5Filter(filterText), [filterText]);
  const syncStatus = useMemo(
    () => computeSyncStatus(evaluation, filterText, syncBaseline) as SyncStatus,
    [evaluation, filterText, syncBaseline]
  );

  const persistBaseline = useCallback(
    (method: 'copy' | 'download' | 'manual') => {
      if (!snapshot) return;
      const next = createSyncBaseline(evaluation, filterText, method) as SyncBaseline;
      setSyncBaseline(next);
      try {
        window.localStorage.setItem(SYNC_BASELINE_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota failures
      }
    },
    [evaluation, filterText, snapshot]
  );

  const handlePoeEditUrlChange = useCallback((val: string) => {
    setPoeEditUrlInput(val);
    try {
      window.localStorage.setItem(POE_EDIT_URL_STORAGE_KEY, val);
    } catch {
      // ignore storage quota failures
    }
  }, []);

  const handleMarkSynced = useCallback(() => {
    persistBaseline('manual');
    setNotice({ kind: 'success', text: 'Marked current PS5 filter as synced. Future price shifts will compare against now.' });
  }, [persistBaseline]);

  const handleSignIn = async (): Promise<User | null> => {
    setAuthError(null);
    try {
      const cred = await signInWithGoogle();
      setShowBrowserSignInLink(false);
      return cred.user;
    } catch (err: any) {
      const code = err?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        setShowBrowserSignInLink(true);
      }
      setAuthError(err?.message || 'Sign-in failed. Try opening this page in a standalone browser tab.');
      return null;
    }
  };

  const ensureUser = async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    return handleSignIn();
  };

  const handleSavePreset = async () => {
    const activeUser = await ensureUser();
    if (!activeUser) return;
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const docPayload = {
        ownerId: activeUser.uid,
        name: String(config.name || 'Endgame Profit (PS5)').slice(0, 80),
        league: String(config.league).slice(0, 80),
        thresholdUnit: config.thresholdUnit,
        thresholdValue: Number(config.thresholdValue),
        stackMathEnabled: Boolean(config.stackMathEnabled),
        maxStackThreshold: Number(config.maxStackThreshold),
        minListingCount: Number(config.minListingCount),
        chancePolicy: config.chancePolicy,
        sharedUniquePolicy: config.sharedUniquePolicy,
        safetyOverrides: config.safetyOverrides,
        customBaseOverrides: config.customBaseOverrides,
        autoSyncEnabled: Boolean(config.autoSyncEnabled),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await addDoc(collection(db, 'filterConfigs'), docPayload);
      setNotice({ kind: 'success', text: `Saved preset "${docPayload.name}" to your account.` });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'filterConfigs');
    } finally {
      setSaving(false);
    }
  };

  const logHistory = async (syncMethod: 'copy' | 'download' | 'oauth', poeFilterId = '') => {
    const activeUser = auth.currentUser;
    if (!activeUser) return;
    try {
      await addDoc(collection(db, 'filterHistory'), {
        ownerId: activeUser.uid,
        configId: String(config.id || 'unsaved').slice(0, 128),
        league: String(config.league).slice(0, 80),
        thresholdLabel: evaluation.thresholdLabel.slice(0, 48),
        shownCount: evaluation.shownCount,
        hiddenCount: evaluation.hiddenCount,
        syncMethod,
        poeFilterId: String(poeFilterId || '').slice(0, 128),
        validationPassed: validation.valid,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'filterHistory');
    }
  };

  const handleCopy = async () => {
    try {
      await copyTextReliably(filterText);
      persistBaseline('copy');
      setNotice({ kind: 'success', text: 'Copied chunked PS5 .filter and saved your sync baseline! Paste on pathofexile.com and hit Refresh on PS5.' });
      if (auth.currentUser) {
        await logHistory('copy');
      }
    } catch (err) {
      setNotice({ kind: 'error', text: err instanceof Error ? err.message : 'Unable to copy to clipboard.' });
    }
  };

  const handleDownload = async () => {
    const blob = new Blob([filterText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `poe2-profit-${config.thresholdValue}${config.thresholdUnit.slice(0, 2)}-ps5.filter`;
    a.click();
    URL.revokeObjectURL(url);
    persistBaseline('download');
    if (auth.currentUser) {
      await logHistory('download');
    }
  };

  const handleSaveOAuthConfig = async (payload: {
    clientId: string;
    clientSecret: string;
    poeFilterName: string;
    poeFilterId: string;
    autoSyncEnabled: boolean;
  }) => {
    if (!(await ensureUser())) return;
    setSyncBusy(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/oauth/config', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...payload, activeConfigSnapshot: config }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save OAuth settings.');
      setOauthStatus(data);
      setNotice({ kind: 'success', text: 'Saved GGG OAuth settings securely.' });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message });
    } finally {
      setSyncBusy(false);
    }
  };

  const handleStartOAuth = async () => {
    if (!(await ensureUser())) return;
    setSyncBusy(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/oauth/start', { method: 'POST', headers });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start OAuth.');
      window.location.href = data.authorizeUrl;
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message });
      setSyncBusy(false);
    }
  };

  const handleListFilters = async () => {
    setSyncBusy(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/oauth/filters', { headers });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load PoE 2 filters.');
      setPoeFilters(data.filters || []);
      setNotice({ kind: 'success', text: `Loaded ${(data.filters || []).length} PoE 2 filter(s) from your account.` });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message });
    } finally {
      setSyncBusy(false);
    }
  };

  const handlePushFilter = async (targetFilterId?: string) => {
    setSyncBusy(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/oauth/sync', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          config,
          filterText,
          poeFilterId: targetFilterId,
          filterName: oauthStatus?.poeFilterName || config.name,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to sync filter.');
      setNotice({ kind: 'success', text: `Synced filter "${data.filterName}" directly to your PoE 2 account!` });
      await loadOAuthStatus();
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message });
    } finally {
      setSyncBusy(false);
    }
  };

  const handleDisconnectOAuth = async () => {
    setSyncBusy(true);
    try {
      const headers = await authHeaders();
      await fetch('/api/oauth/config', { method: 'DELETE', headers });
      setOauthStatus(null);
      setPoeFilters([]);
      setNotice({ kind: 'success', text: 'Disconnected GGG OAuth settings.' });
    } catch (err: any) {
      setNotice({ kind: 'error', text: err.message });
    } finally {
      setSyncBusy(false);
    }
  };

  const selectTab = (id: TabId) => {
    setActiveTab(id);
    window.history.replaceState({}, '', `${window.location.pathname}#${id}`);
  };

  const onTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      selectTab(TABS[(idx + 1) % TABS.length].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      selectTab(TABS[(idx - 1 + TABS.length) % TABS.length].id);
    }
  };

  const rates = snapshot?.rates || { exaltedPerDivine: 300, exaltedPerChaos: 15 };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-block">
          <h1 className="brand-title">Wraeclast Profit Ledger</h1>
          <p className="brand-subtitle">Live PoE 2 Loot Filter &amp; PS5 Value Playbook</p>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => fetchMarket(config.league, true)}
            disabled={loadingMarket}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {loadingMarket ? 'Refreshing…' : 'Refresh Prices'}
          </button>

          {user ? (
            <button type="button" className="btn btn-sm" onClick={() => signOut(auth)}>
              <LogOut size={14} aria-hidden="true" /> Sign Out
            </button>
          ) : (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => handleSignIn()}>
              <LogIn size={14} aria-hidden="true" /> Sign in with Google
            </button>
          )}
        </div>
      </header>

      <div className="rate-strip" aria-live="polite">
        <div className="rate-metrics">
          <span><strong>{config.league}</strong></span>
          <span>1 Div ≈ <strong>{rates.exaltedPerDivine.toFixed(0)} ex</strong></span>
          <span>1 Chaos ≈ <strong>{rates.exaltedPerChaos.toFixed(1)} ex</strong></span>
          <span>Cutoff: <strong>{evaluation.thresholdLabel}</strong></span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem' }}>
          {snapshot ? (
            <button
              type="button"
              className={`sync-pill ${
                syncStatus.state === 'up_to_date'
                  ? 'sync-pill-ok'
                  : syncStatus.state === 'update_recommended'
                    ? 'sync-pill-warn'
                    : ''
              }`}
              onClick={() => selectTab('sync')}
              title={syncStatus.summary}
            >
              {syncStatus.state === 'up_to_date'
                ? 'PS5 Up to Date'
                : syncStatus.state === 'update_recommended'
                  ? `PS5 Sync Needed${syncStatus.entered.length + syncStatus.exited.length > 0 ? ` (${syncStatus.entered.length + syncStatus.exited.length})` : ''}`
                  : syncStatus.state === 'minor_shift'
                    ? 'Minor PS5 Update'
                    : 'Not Synced Yet'}
            </button>
          ) : null}
          <span>
            {snapshot
              ? `Updated ${new Date(snapshot.fetchedAt).toLocaleTimeString()} · ${snapshot.source}`
              : loadingMarket
                ? 'Loading live prices…'
                : 'No snapshot loaded'}
          </span>
        </div>
      </div>

      {authError ? (
        <div className="banner banner-error" role="alert">
          <span>{authError}</span>
          {showBrowserSignInLink ? (
            <a href={standaloneUrl.toString()} target="_blank" rel="noopener noreferrer" className="btn btn-sm">
              Open in Browser to Sign In
            </a>
          ) : null}
        </div>
      ) : showBrowserSignInLink && !user ? (
        <div className="banner">
          <span>Signing in inside an embedded preview may be blocked by popups.</span>
          <a href={standaloneUrl.toString()} target="_blank" rel="noopener noreferrer" className="btn btn-sm">
            Open in Browser to Sign In
          </a>
        </div>
      ) : null}

      {marketError ? (
        <div className="banner banner-error" role="alert">
          <span>{marketError}</span>
          <button type="button" className="btn btn-sm" onClick={() => fetchMarket(config.league, true)}>
            Retry
          </button>
        </div>
      ) : null}

      {notice ? (
        <div
          className={`banner ${notice.kind === 'error' ? 'banner-error' : notice.kind === 'warn' ? 'banner-warn' : 'banner-success'}`}
          role="status"
        >
          <span>{notice.text}</span>
          <button type="button" className="btn btn-sm" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="tablist" role="tablist" aria-label="PoE 2 profit filter views">
        {TABS.map((t, idx) => {
          const Icon = t.icon;
          const showAlertDot = t.id === 'sync' && Boolean(snapshot) && syncStatus.state === 'update_recommended';
          return (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              tabIndex={activeTab === t.id ? 0 : -1}
              className="tab-btn"
              onClick={() => selectTab(t.id)}
              onKeyDown={(e) => onTabKeyDown(e, idx)}
            >
              <Icon size={16} aria-hidden="true" />
              {t.label}
              {showAlertDot ? <span className="tab-dot" aria-label="Update recommended" /> : null}
            </button>
          );
        })}
      </div>

      <main>
        <div role="tabpanel" aria-labelledby="tab-playbook" hidden={activeTab !== 'playbook'}>
          <PlaybookTab
            items={evaluation.playbookItems as any}
            byActionGroup={evaluation.byActionGroup as Record<string, number>}
            rates={rates}
            customBaseOverrides={config.customBaseOverrides}
            onTogglePin={handleTogglePin}
          />
        </div>

        <div role="tabpanel" aria-labelledby="tab-simulator" hidden={activeTab !== 'simulator'}>
          <SimulatorTab
            config={config}
            leagues={leagues}
            shownCount={evaluation.shownCount}
            hiddenCount={evaluation.hiddenCount}
            cutoffExalted={evaluation.cutoffExalted}
            byActionGroup={evaluation.byActionGroup as Record<string, number>}
            knownItems={knownItemCatalog}
            rates={rates}
            savedConfigs={savedConfigs}
            saving={saving}
            onChange={setConfig}
            onTogglePin={handleTogglePin}
            onSavePreset={handleSavePreset}
            onLoadPreset={(preset) => {
              setConfig({ ...(DEFAULT_CONFIG as FilterConfig), ...preset });
              setNotice({ kind: 'success', text: `Loaded preset "${preset.name}".` });
            }}
          />
        </div>

        <div role="tabpanel" aria-labelledby="tab-changes" hidden={activeTab !== 'changes'}>
          <ChangesTab
            diff={diff}
            history={history}
            rates={rates}
            signedIn={Boolean(user)}
          />
        </div>

        <div role="tabpanel" aria-labelledby="tab-sync" hidden={activeTab !== 'sync'}>
          <SyncTab
            filterText={filterText}
            validation={validation}
            syncStatus={syncStatus}
            hasSnapshot={Boolean(snapshot)}
            rates={rates}
            poeEditUrlInput={poeEditUrlInput}
            onPoeEditUrlChange={handlePoeEditUrlChange}
            onMarkSynced={handleMarkSynced}
            oauthStatus={oauthStatus}
            signedIn={Boolean(user)}
            poeFilters={poeFilters}
            syncBusy={syncBusy}
            onCopy={handleCopy}
            onDownload={handleDownload}
            onSaveOAuthConfig={handleSaveOAuthConfig}
            onStartOAuth={handleStartOAuth}
            onListFilters={handleListFilters}
            onPushFilter={handlePushFilter}
            onDisconnectOAuth={handleDisconnectOAuth}
          />
        </div>
      </main>
    </div>
  );
}
