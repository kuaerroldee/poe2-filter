import crypto from 'node:crypto';
import { evaluateMarket } from '../shared/evaluator.js';
import { generatePs5Filter } from '../shared/filterGenerator.js';
import { validatePs5Filter } from '../shared/filterValidator.js';

const GGG_AUTH_URL = 'https://www.pathofexile.com/oauth/authorize';
const GGG_TOKEN_URL = 'https://www.pathofexile.com/oauth/token';
const GGG_API_BASE = 'https://api.pathofexile.com';
const USER_AGENT = 'OAuth WraeclastProfitLedger/1.0 (contact: erroldee2002@gmail.com)';

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function createPkcePair() {
  const verifier = base64url(crypto.randomBytes(32));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  const state = base64url(crypto.randomBytes(18));
  return { verifier, challenge, state };
}

export function sanitizeOAuthStatus(doc) {
  if (!doc) {
    return {
      configured: false,
      connected: false,
      clientId: '',
      redirectUri: '',
      poeFilterId: '',
      poeFilterName: 'Wraeclast Profit Ledger (PS5)',
      poeUsername: '',
      autoSyncEnabled: false,
      lastSyncAt: null,
      lastSyncStatus: null,
      expiresAt: null,
    };
  }
  return {
    configured: Boolean(doc.clientId && doc.clientSecret),
    connected: Boolean(doc.accessToken || doc.refreshToken),
    clientId: doc.clientId || '',
    hasClientSecret: Boolean(doc.clientSecret),
    redirectUri: doc.redirectUri || '',
    poeFilterId: doc.poeFilterId || '',
    poeFilterName: doc.poeFilterName || 'Wraeclast Profit Ledger (PS5)',
    poeUsername: doc.poeUsername || '',
    autoSyncEnabled: Boolean(doc.autoSyncEnabled),
    lastSyncAt: doc.lastSyncAt || null,
    lastSyncStatus: doc.lastSyncStatus || null,
    expiresAt: doc.expiresAt || null,
  };
}

export function buildAuthorizeUrl({ clientId, redirectUri, state, challenge }) {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    scope: 'account:profile account:item_filter',
    state,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return `${GGG_AUTH_URL}?${params.toString()}`;
}

export async function exchangeAuthorizationCode({ clientId, clientSecret, code, redirectUri, codeVerifier }) {
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    scope: 'account:profile account:item_filter',
    code_verifier: codeVerifier,
  });

  const res = await fetch(GGG_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': USER_AGENT,
    },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error_description || data.error || `Token exchange failed (HTTP ${res.status})`);
  }
  return data;
}

export async function refreshGggAccessToken(docRef, conn) {
  if (!conn.refreshToken) {
    throw new Error('GGG OAuth refresh token missing — please reconnect your account.');
  }
  const body = new URLSearchParams({
    client_id: conn.clientId,
    client_secret: conn.clientSecret,
    grant_type: 'refresh_token',
    refresh_token: conn.refreshToken,
  });
  const res = await fetch(GGG_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': USER_AGENT,
    },
    body,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error_description || data.error || `Token refresh failed (HTTP ${res.status})`);
  }
  const expiresAt = new Date(Date.now() + (Number(data.expires_in) || 3600) * 1000).toISOString();
  const patch = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || conn.refreshToken,
    expiresAt,
  };
  await docRef.set(patch, { merge: true });
  return { ...conn, ...patch };
}

async function getValidAccessToken(docRef, conn) {
  if (!conn.accessToken && !conn.refreshToken) {
    throw new Error('Path of Exile account is not connected yet.');
  }
  const expMs = conn.expiresAt ? Date.parse(conn.expiresAt) : 0;
  if (!conn.accessToken || (expMs && Date.now() > expMs - 60_000)) {
    const updated = await refreshGggAccessToken(docRef, conn);
    return updated.accessToken;
  }
  return conn.accessToken;
}

export async function listPoe2Filters(docRef, conn) {
  const token = await getValidAccessToken(docRef, conn);
  const res = await fetch(`${GGG_API_BASE}/item-filter`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'User-Agent': USER_AGENT,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error?.message || `Failed to list filters (HTTP ${res.status})`);
  }
  return (data.filters || []).filter((f) => String(f.realm || '').toLowerCase() === 'poe2');
}

export async function pushFilterToGgg({ db, docRef, conn, filterText, filterName, targetFilterId, validation }) {
  if (!validation.valid) {
    throw new Error(`PS5 validation failed (${validation.errors.length} error(s)): ${validation.errors[0]?.message}`);
  }
  const token = await getValidAccessToken(docRef, conn);
  const filterId = targetFilterId || conn.poeFilterId || '';
  const url = filterId
    ? `${GGG_API_BASE}/item-filter/${encodeURIComponent(filterId)}?validate=true`
    : `${GGG_API_BASE}/item-filter?validate=true`;

  const payload = {
    filter_name: String(filterName || conn.poeFilterName || 'Wraeclast Profit Ledger (PS5)').slice(0, 60),
    realm: 'poe2',
    description: 'Auto-synced live economy profit filter for PoE 2 (PS5 Console-Safe).',
    version: '1.0.1',
    type: 'Normal',
    filter: filterText,
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': USER_AGENT,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.error?.message || data.message || `GGG API sync failed (HTTP ${res.status})`;
    await docRef.set({ lastSyncAt: new Date().toISOString(), lastSyncStatus: `Error: ${msg}`.slice(0, 240) }, { merge: true });
    throw new Error(msg);
  }

  const savedFilter = data.filter || data;
  const savedId = String(savedFilter.id || filterId || '');
  const nowIso = new Date().toISOString();
  await docRef.set(
    {
      poeFilterId: savedId,
      poeFilterName: savedFilter.filter_name || payload.filter_name,
      lastSyncAt: nowIso,
      lastSyncStatus: 'Synced successfully to PoE 2 account',
    },
    { merge: true }
  );
  return { filterId: savedId, filterName: savedFilter.filter_name || payload.filter_name, syncedAt: nowIso, validation: savedFilter.validation || null };
}

export async function runAutoSyncForUser(db, userId, snapshot, config) {
  const docRef = db.collection('oauthConnections').doc(userId);
  const snap = await docRef.get();
  if (!snap.exists) return null;
  const conn = snap.data();
  if (!conn.autoSyncEnabled || (!conn.accessToken && !conn.refreshToken)) return null;

  const evalResult = evaluateMarket(snapshot, config);
  const filterText = generatePs5Filter(evalResult, config);
  const validation = validatePs5Filter(filterText);
  const syncRes = await pushFilterToGgg({
    db,
    docRef,
    conn,
    filterText,
    filterName: conn.poeFilterName || config.name,
    targetFilterId: conn.poeFilterId,
    validation,
  });

  await db.collection('filterHistory').add({
    ownerId: userId,
    configId: String(config.id || 'auto'),
    league: String(config.league || snapshot.league),
    thresholdLabel: evalResult.thresholdLabel,
    shownCount: evalResult.shownCount,
    hiddenCount: evalResult.hiddenCount,
    syncMethod: 'oauth',
    poeFilterId: syncRes.filterId,
    validationPassed: validation.valid,
    createdAt: syncRes.syncedAt,
  });

  return syncRes;
}
