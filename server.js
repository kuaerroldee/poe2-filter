import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { initializeApp as initAdminApp, getApps } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { DEFAULT_CONFIG } from './shared/catalog.js';
import { evaluateMarket } from './shared/evaluator.js';
import { generatePs5Filter } from './shared/filterGenerator.js';
import { validatePs5Filter } from './shared/filterValidator.js';
import { computeMarketDiff } from './shared/marketDiff.js';
import { fetchActiveLeagues, getOrRefreshMarketSnapshot } from './server/marketFetcher.js';
import {
  buildAuthorizeUrl,
  createPkcePair,
  exchangeAuthorizationCode,
  listPoe2Filters,
  pushFilterToGgg,
  runAutoSyncForUser,
  sanitizeOAuthStatus,
} from './server/oauthService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));

const adminApp =
  getApps().length > 0
    ? getApps()[0]
    : initAdminApp({ projectId: firebaseConfig.projectId });

const db = getAdminFirestore(adminApp, firebaseConfig.firestoreDatabaseId);
const adminAuth = getAdminAuth(adminApp);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

async function verifyBearerToken(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Sign in required.' });
  }
  const idToken = header.slice('Bearer '.length).trim();
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    req.user = decoded;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired sign-in token.' });
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'poe2-profit-filter', time: new Date().toISOString() });
});

app.get('/api/leagues', async (_req, res) => {
  try {
    const leagues = await fetchActiveLeagues();
    res.json({ leagues });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.get('/api/market/latest', async (req, res) => {
  try {
    const league = String(req.query.league || DEFAULT_CONFIG.league).slice(0, 80);
    const force = req.query.force === 'true' || req.query.force === '1';
    const { current, previous, refreshed, staleError } = await getOrRefreshMarketSnapshot(db, league, force);
    const diff = computeMarketDiff(current, previous, { ...DEFAULT_CONFIG, league });
    res.json({
      snapshot: current,
      diff,
      refreshed,
      staleError: staleError || null,
    });
  } catch (err) {
    res.status(502).json({ error: `Failed to fetch live PoE 2 market data: ${err.message}` });
  }
});

app.post('/api/filter/compile', async (req, res) => {
  try {
    const config = { ...DEFAULT_CONFIG, ...(req.body?.config || {}) };
    const { current } = await getOrRefreshMarketSnapshot(db, config.league, false);
    const evaluation = evaluateMarket(current, config);
    const filterText = generatePs5Filter(evaluation, config);
    const validation = validatePs5Filter(filterText);
    res.json({ filterText, validation, shownCount: evaluation.shownCount, hiddenCount: evaluation.hiddenCount });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---- Authenticated GGG OAuth 2.1 Routes ----

app.get('/api/oauth/status', verifyBearerToken, async (req, res) => {
  try {
    const snap = await db.collection('oauthConnections').doc(req.user.uid).get();
    res.json(sanitizeOAuthStatus(snap.exists ? snap.data() : null));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/oauth/config', verifyBearerToken, async (req, res) => {
  try {
    const clientId = String(req.body?.clientId || '').trim().slice(0, 200);
    const clientSecretRaw = String(req.body?.clientSecret || '').trim().slice(0, 400);
    const poeFilterName = String(req.body?.poeFilterName || 'Wraeclast Profit Ledger (PS5)').trim().slice(0, 80);
    const poeFilterId = String(req.body?.poeFilterId || '').trim().slice(0, 128);
    const autoSyncEnabled = Boolean(req.body?.autoSyncEnabled);
    const activeConfigSnapshot = req.body?.activeConfigSnapshot && typeof req.body.activeConfigSnapshot === 'object'
      ? req.body.activeConfigSnapshot
      : null;

    if (!clientId) {
      return res.status(400).json({ error: 'Client ID is required.' });
    }

    const docRef = db.collection('oauthConnections').doc(req.user.uid);
    const existingSnap = await docRef.get();
    const existing = existingSnap.exists ? existingSnap.data() : {};
    const clientSecret = clientSecretRaw || existing.clientSecret || '';
    if (!clientSecret) {
      return res.status(400).json({ error: 'Client Secret is required for first-time setup.' });
    }

    const origin = `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers['x-forwarded-host'] || req.get('host')}`;
    const redirectUri = `${origin}/api/oauth/callback`;

    const patch = {
      userId: req.user.uid,
      clientId,
      clientSecret,
      redirectUri,
      poeFilterName,
      poeFilterId,
      autoSyncEnabled,
      updatedAt: new Date().toISOString(),
      ...(activeConfigSnapshot ? { activeConfigSnapshot } : {}),
    };
    await docRef.set(patch, { merge: true });
    res.json(sanitizeOAuthStatus({ ...existing, ...patch }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/oauth/config', verifyBearerToken, async (req, res) => {
  try {
    await db.collection('oauthConnections').doc(req.user.uid).delete();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/oauth/start', verifyBearerToken, async (req, res) => {
  try {
    const docRef = db.collection('oauthConnections').doc(req.user.uid);
    const snap = await docRef.get();
    if (!snap.exists || !snap.data()?.clientId || !snap.data()?.clientSecret) {
      return res.status(400).json({ error: 'Save your GGG OAuth Client ID and Secret first.' });
    }
    const conn = snap.data();
    const { verifier, challenge, state } = createPkcePair();
    const origin = `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers['x-forwarded-host'] || req.get('host')}`;
    const redirectUri = conn.redirectUri || `${origin}/api/oauth/callback`;

    await docRef.set(
      {
        oauthState: state,
        oauthVerifier: verifier,
        redirectUri,
        oauthStateCreatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    const authorizeUrl = buildAuthorizeUrl({
      clientId: conn.clientId,
      redirectUri,
      state,
      challenge,
    });
    res.json({ authorizeUrl, redirectUri });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/oauth/callback', async (req, res) => {
  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  const error = String(req.query.error || '');

  if (error) {
    return res.redirect(`/?oauth=error&reason=${encodeURIComponent(error)}#sync`);
  }
  if (!code || !state) {
    return res.redirect('/?oauth=error&reason=missing_code#sync');
  }

  try {
    const matches = await db.collection('oauthConnections').where('oauthState', '==', state).limit(1).get();
    if (matches.empty) {
      return res.redirect('/?oauth=error&reason=invalid_state#sync');
    }
    const docSnap = matches.docs[0];
    const conn = docSnap.data();
    const createdAt = Date.parse(conn.oauthStateCreatedAt || '');
    if (!createdAt || Date.now() - createdAt > 15 * 60 * 1000) {
      return res.redirect('/?oauth=error&reason=expired_state#sync');
    }

    const tokenData = await exchangeAuthorizationCode({
      clientId: conn.clientId,
      clientSecret: conn.clientSecret,
      code,
      redirectUri: conn.redirectUri,
      codeVerifier: conn.oauthVerifier,
    });

    const expiresAt = new Date(Date.now() + (Number(tokenData.expires_in) || 3600) * 1000).toISOString();
    await docSnap.ref.set(
      {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token || '',
        expiresAt,
        poeUsername: String(tokenData.username || ''),
        oauthState: '',
        oauthVerifier: '',
        lastSyncStatus: 'Connected to Path of Exile account',
      },
      { merge: true }
    );

    return res.redirect('/?oauth=connected#sync');
  } catch (err) {
    console.error('OAuth callback error:', err.message);
    return res.redirect(`/?oauth=error&reason=${encodeURIComponent(err.message)}#sync`);
  }
});

app.get('/api/oauth/filters', verifyBearerToken, async (req, res) => {
  try {
    const docRef = db.collection('oauthConnections').doc(req.user.uid);
    const snap = await docRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'No GGG OAuth connection configured.' });
    }
    const filters = await listPoe2Filters(docRef, snap.data());
    res.json({ filters });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

app.post('/api/oauth/sync', verifyBearerToken, async (req, res) => {
  try {
    const docRef = db.collection('oauthConnections').doc(req.user.uid);
    const snap = await docRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Connect your GGG OAuth credentials first.' });
    }
    const conn = snap.data();
    const config = { ...DEFAULT_CONFIG, ...(req.body?.config || conn.activeConfigSnapshot || {}) };
    const { current } = await getOrRefreshMarketSnapshot(db, config.league, false);
    const evaluation = evaluateMarket(current, config);
    const filterText = typeof req.body?.filterText === 'string' && req.body.filterText.length > 0
      ? req.body.filterText
      : generatePs5Filter(evaluation, config);
    const validation = validatePs5Filter(filterText);

    const syncRes = await pushFilterToGgg({
      db,
      docRef,
      conn,
      filterText,
      filterName: req.body?.filterName || conn.poeFilterName || config.name,
      targetFilterId: req.body?.poeFilterId || conn.poeFilterId,
      validation,
    });

    await docRef.set({ activeConfigSnapshot: config }, { merge: true });

    await db.collection('filterHistory').add({
      ownerId: req.user.uid,
      configId: String(config.id || 'manual'),
      league: String(config.league || current.league),
      thresholdLabel: evaluation.thresholdLabel,
      shownCount: evaluation.shownCount,
      hiddenCount: evaluation.hiddenCount,
      syncMethod: 'oauth',
      poeFilterId: syncRes.filterId,
      validationPassed: validation.valid,
      createdAt: syncRes.syncedAt,
    });

    res.json({ ok: true, ...syncRes, validation });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// ---- Scheduled Hourly Refresh + Auto-Sync ----

app.post('/api/cron/refresh', async (req, res) => {
  const cronSecret = process.env.CRON_SECRET || '';
  const provided = String(req.headers['x-cron-secret'] || '');
  let authorizedByCron = false;
  let authorizedByOwner = false;

  if (cronSecret && provided) {
    const a = Buffer.from(cronSecret);
    const b = Buffer.from(provided);
    authorizedByCron = a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  if (!authorizedByCron) {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) {
      try {
        const decoded = await adminAuth.verifyIdToken(header.slice('Bearer '.length).trim());
        if (decoded.email === 'erroldee2002@gmail.com' && decoded.email_verified === true) {
          authorizedByOwner = true;
        }
      } catch {
        authorizedByOwner = false;
      }
    }
  }

  if (!authorizedByCron && !authorizedByOwner) {
    return res.status(401).json({ error: 'Unauthorized refresh request.' });
  }

  try {
    const leagues = await fetchActiveLeagues();
    const activeLeague = leagues[0]?.id || DEFAULT_CONFIG.league;
    const { current } = await getOrRefreshMarketSnapshot(db, activeLeague, true);

    const syncedUsers = [];
    const autoSnap = await db.collection('oauthConnections').where('autoSyncEnabled', '==', true).limit(20).get();
    for (const doc of autoSnap.docs) {
      const conn = doc.data();
      const cfg = { ...DEFAULT_CONFIG, ...(conn.activeConfigSnapshot || {}), league: conn.activeConfigSnapshot?.league || activeLeague };
      try {
        const snapForUser = cfg.league === activeLeague
          ? current
          : (await getOrRefreshMarketSnapshot(db, cfg.league, false)).current;
        const result = await runAutoSyncForUser(db, doc.id, snapForUser, cfg);
        if (result) syncedUsers.push({ userId: doc.id, ok: true, filterId: result.filterId });
      } catch (syncErr) {
        syncedUsers.push({ userId: doc.id, ok: false, error: syncErr.message });
      }
    }

    res.json({
      ok: true,
      league: activeLeague,
      fetchedAt: current.fetchedAt,
      syncedCount: syncedUsers.length,
      syncedUsers,
    });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// ---- Static Frontend (SPA) ----
const distDir = path.join(__dirname, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { maxAge: '1h' }));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(port, host, () => {
  console.log(`Server listening on http://localhost:${port}`);
});
