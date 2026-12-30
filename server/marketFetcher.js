import { EXCHANGE_CATEGORIES, STASH_CATEGORIES } from '../shared/catalog.js';

const USER_AGENT = 'WraeclastProfitLedger/1.0 (https://github.com/kuaerroldee/poe2-filter)';
const NINJA_BASE = 'https://poe.ninja/poe2/api/economy';
const SCOUT_BASE = 'https://api.poe2scout.com/poe2';
const MAX_AGE_MS = 55 * 60 * 1000;

export function leagueToSlug(league) {
  return String(league || 'conquerors-of-wraeclast')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

async function fetchJson(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await fn(items[current], current);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export function extractNinjaRates(core) {
  const primary = String(core?.primary || 'divine').toLowerCase();
  const rates = core?.rates || {};
  let exaltedPerDivine = 300;
  let exaltedPerChaos = 15;

  if (primary === 'divine') {
    const exRate = Number(rates.exalted);
    const chRate = Number(rates.chaos);
    if (exRate > 0) exaltedPerDivine = exRate;
    if (exRate > 0 && chRate > 0) exaltedPerChaos = exRate / chRate;
  } else if (primary === 'exalted') {
    const divRate = Number(rates.divine);
    const chRate = Number(rates.chaos);
    if (divRate > 0) exaltedPerDivine = 1 / divRate;
    if (chRate > 0) exaltedPerChaos = 1 / chRate;
  } else if (primary === 'chaos') {
    const exRate = Number(rates.exalted);
    const divRate = Number(rates.divine);
    if (exRate > 0 && divRate > 0) exaltedPerDivine = exRate / divRate;
    if (exRate > 0) exaltedPerChaos = exRate;
  }

  return {
    primary,
    exaltedPerDivine: Number(exaltedPerDivine.toFixed(2)),
    exaltedPerChaos: Number(exaltedPerChaos.toFixed(2)),
  };
}

export function primaryToExalted(primaryValue, rates) {
  const v = Number(primaryValue) || 0;
  if (rates.primary === 'exalted') return v;
  if (rates.primary === 'chaos') return v * rates.exaltedPerChaos;
  return v * rates.exaltedPerDivine;
}

function compactSparkline(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const totalChange = Number(raw.totalChange);
  return Number.isFinite(totalChange) ? Number(totalChange.toFixed(2)) : null;
}

export async function fetchActiveLeagues() {
  try {
    const data = await fetchJson(`${NINJA_BASE}/leagues`);
    if (Array.isArray(data) && data.length > 0) {
      return data
        .filter((l) => l && l.id)
        .map((l) => ({ id: String(l.id), name: String(l.name || l.id) }));
    }
  } catch (err) {
    console.warn('poe.ninja leagues failed, falling back to poe2scout:', err.message);
  }
  try {
    const scout = await fetchJson(`${SCOUT_BASE}/Leagues`);
    if (Array.isArray(scout) && scout.length > 0) {
      return scout
        .filter((l) => l && l.Value)
        .map((l) => ({ id: String(l.Value), name: String(l.Value) }));
    }
  } catch (err) {
    console.warn('poe2scout leagues failed:', err.message);
  }
  return [
    { id: 'Conquerors of Wraeclast', name: 'Conquerors of Wraeclast' },
    { id: 'HC Conquerors of Wraeclast', name: 'HC Conquerors of Wraeclast' },
    { id: 'Standard', name: 'Standard' },
    { id: 'Hardcore', name: 'Hardcore' },
  ];
}

async function fetchFromNinja(league) {
  const encodedLeague = encodeURIComponent(league);
  let rates = { primary: 'divine', exaltedPerDivine: 300, exaltedPerChaos: 15 };
  let gotCurrency = false;

  const exchangeItems = [];
  const exchangeResults = await mapWithConcurrency(EXCHANGE_CATEGORIES, 4, async (type) => {
    try {
      const data = await fetchJson(`${NINJA_BASE}/exchange/current/overview?league=${encodedLeague}&type=${type}`);
      return { type, data };
    } catch (err) {
      console.warn(`poe.ninja exchange ${type} failed:`, err.message);
      return { type, data: null };
    }
  });

  for (const { type, data } of exchangeResults) {
    if (!data) continue;
    if (type === 'Currency' && data.core) {
      rates = extractNinjaRates(data.core);
      gotCurrency = true;
    }
  }

  for (const { type, data } of exchangeResults) {
    if (!data) continue;
    const itemMetaMap = new Map();
    for (const meta of [...(data.core?.items || []), ...(data.items || [])]) {
      if (meta?.id) itemMetaMap.set(meta.id, meta);
    }
    const localRates = data.core ? extractNinjaRates(data.core) : rates;
    for (const line of data.lines || []) {
      const meta = itemMetaMap.get(line.id) || {};
      const name = String(meta.name || line.id || '');
      if (!name) continue;
      const exVal = primaryToExalted(line.primaryValue, localRates);
      const volEx = primaryToExalted(line.volumePrimaryValue, localRates);
      exchangeItems.push({
        id: String(line.id),
        name,
        category: type,
        exaltedValue: Number(exVal.toFixed(4)),
        volumeExalted: Number(volEx.toFixed(2)),
        sparkline: compactSparkline(line.sparkline),
        icon: meta.image ? String(meta.image) : null,
      });
    }
  }

  // Always include core reference currencies explicitly if missing
  if (!exchangeItems.some((i) => i.name === 'Divine Orb')) {
    exchangeItems.push({
      id: 'divine',
      name: 'Divine Orb',
      category: 'Currency',
      exaltedValue: rates.exaltedPerDivine,
      volumeExalted: 99999,
      sparkline: null,
      icon: null,
    });
  }
  if (!exchangeItems.some((i) => i.name === 'Chaos Orb')) {
    exchangeItems.push({
      id: 'chaos',
      name: 'Chaos Orb',
      category: 'Currency',
      exaltedValue: rates.exaltedPerChaos,
      volumeExalted: 99999,
      sparkline: null,
      icon: null,
    });
  }
  if (!exchangeItems.some((i) => i.name === 'Exalted Orb')) {
    exchangeItems.push({
      id: 'exalted',
      name: 'Exalted Orb',
      category: 'Currency',
      exaltedValue: 1,
      volumeExalted: 99999,
      sparkline: null,
      icon: null,
    });
  }

  const stashResults = await mapWithConcurrency(STASH_CATEGORIES, 4, async (type) => {
    try {
      const data = await fetchJson(`${NINJA_BASE}/stash/current/item/overview?league=${encodedLeague}&type=${type}`);
      return { type, data };
    } catch (err) {
      console.warn(`poe.ninja stash ${type} failed:`, err.message);
      return { type, data: null };
    }
  });

  const uniqueItems = [];
  const tabletItems = [];
  for (const { type, data } of stashResults) {
    if (!data?.lines) continue;
    const localRates = data.core ? extractNinjaRates(data.core) : rates;
    for (const line of data.lines) {
      const exVal = primaryToExalted(line.primaryValue, localRates);
      const compact = {
        name: String(line.name || ''),
        baseType: String(line.baseType || line.name || ''),
        category: String(line.category || type),
        exaltedValue: Number(exVal.toFixed(3)),
        listingCount: Number(line.listingCount) || 0,
        corrupted: Boolean(line.corrupted),
        sparkline: compactSparkline(line.sparkLine),
        icon: line.icon ? String(line.icon) : null,
      };
      if (!compact.name) continue;
      if (type === 'PrecursorTablets') {
        tabletItems.push(compact);
      } else {
        uniqueItems.push(compact);
      }
    }
  }

  if (!gotCurrency && exchangeItems.length <= 3 && uniqueItems.length === 0) {
    throw new Error(`No data returned from poe.ninja for league "${league}".`);
  }

  return {
    league,
    source: 'poe.ninja',
    fetchedAt: new Date().toISOString(),
    rates: {
      exaltedPerDivine: rates.exaltedPerDivine,
      exaltedPerChaos: rates.exaltedPerChaos,
    },
    exchangeItems,
    uniqueItems,
    tabletItems,
  };
}

async function fetchFromScoutFallback(league) {
  const encodedLeague = encodeURIComponent(league);
  const leagues = await fetchJson(`${SCOUT_BASE}/Leagues`);
  const leagueInfo = (Array.isArray(leagues) ? leagues : []).find(
    (l) => String(l.Value).toLowerCase() === league.toLowerCase()
  );
  const exaltedPerDivine = Number(leagueInfo?.DivinePrice) || 300;
  const chaosDivinePrice = Number(leagueInfo?.ChaosDivinePrice) || 18;
  const exaltedPerChaos = chaosDivinePrice > 0 ? exaltedPerDivine / chaosDivinePrice : 15;

  const curCats = ['currency', 'fragments', 'essences', 'omens', 'runes', 'soulcores', 'delirium', 'catalyst', 'expedition', 'abyss', 'idols', 'uncutgems', 'lineagegems'];
  const exchangeItems = [];
  const curResults = await mapWithConcurrency(curCats, 4, async (cat) => {
    try {
      const data = await fetchJson(`${SCOUT_BASE}/Leagues/${encodedLeague}/Currencies/ByCategory?category=${cat}&page=1&perPage=100`);
      return { cat, data };
    } catch {
      return { cat, data: null };
    }
  });

  for (const { cat, data } of curResults) {
    const items = data?.Items || [];
    for (const item of items) {
      const exVal = Number(item.CurrentPrice ?? item.RelativePrice ?? item.PriceLogs?.[0]?.Price ?? 0);
      if (!item.Text || !Number.isFinite(exVal)) continue;
      exchangeItems.push({
        id: String(item.ApiId || item.Text),
        name: String(item.Text),
        category: cat,
        exaltedValue: Number(exVal.toFixed(4)),
        volumeExalted: Number(item.PriceLogs?.[0]?.Quantity || 0),
        sparkline: null,
        icon: item.IconUrl ? String(item.IconUrl) : null,
      });
    }
  }

  const uniqCats = ['accessory', 'armour', 'flask', 'jewel', 'weapon', 'charm', 'relic', 'tablet'];
  const uniqueItems = [];
  const uniqResults = await mapWithConcurrency(uniqCats, 4, async (cat) => {
    try {
      const data = await fetchJson(`${SCOUT_BASE}/Leagues/${encodedLeague}/Uniques/ByCategory?category=${cat}&page=1&perPage=100`);
      return { cat, data };
    } catch {
      return { cat, data: null };
    }
  });

  for (const { cat, data } of uniqResults) {
    for (const item of data?.Items || []) {
      const exVal = Number(item.CurrentPrice ?? item.PriceLogs?.[0]?.Price ?? 0);
      if (!item.Name && !item.Text) continue;
      uniqueItems.push({
        name: String(item.Name || item.Text),
        baseType: String(item.Type || item.BaseType || item.Name || item.Text),
        category: cat,
        exaltedValue: Number(exVal.toFixed(3)),
        listingCount: Number(item.ListingCount || 10),
        corrupted: false,
        sparkline: null,
        icon: item.IconUrl ? String(item.IconUrl) : null,
      });
    }
  }

  return {
    league,
    source: 'poe2scout',
    fetchedAt: new Date().toISOString(),
    rates: {
      exaltedPerDivine: Number(exaltedPerDivine.toFixed(2)),
      exaltedPerChaos: Number(exaltedPerChaos.toFixed(2)),
    },
    exchangeItems,
    uniqueItems,
    tabletItems: [],
  };
}

export async function fetchLiveMarketSnapshot(league) {
  try {
    return await fetchFromNinja(league);
  } catch (ninjaErr) {
    console.warn(`Primary poe.ninja failed for "${league}", trying poe2scout:`, ninjaErr.message);
    return await fetchFromScoutFallback(league);
  }
}

export async function getOrRefreshMarketSnapshot(db, league, force = false) {
  const slug = leagueToSlug(league);
  const curRef = db.collection('marketSnapshots').doc(slug);
  const prevRef = db.collection('marketSnapshots').doc(`${slug}__prev`);

  let cached = null;
  let previous = null;
  try {
    const [curSnap, prevSnap] = await Promise.all([curRef.get(), prevRef.get()]);
    if (curSnap.exists) cached = curSnap.data();
    if (prevSnap.exists) previous = prevSnap.data();
  } catch (err) {
    console.warn('Firestore snapshot read warning:', err.message);
  }

  const ageMs = cached?.fetchedAt ? Date.now() - Date.parse(cached.fetchedAt) : Infinity;
  const needsRefresh = force || !cached || ageMs > MAX_AGE_MS;

  if (!needsRefresh) {
    return { current: cached, previous, refreshed: false };
  }

  try {
    const fresh = await fetchLiveMarketSnapshot(league);
    // Keep existing previous if cached was very fresh (< 50 min on manual refresh), else rotate cached -> prev
    let nextPrev = previous;
    if (cached && (!previous || ageMs >= 50 * 60 * 1000)) {
      nextPrev = cached;
      await prevRef.set(cached);
    }
    await curRef.set(fresh);
    return { current: fresh, previous: nextPrev, refreshed: true };
  } catch (err) {
    if (cached) {
      console.warn('Live fetch failed, returning cached snapshot:', err.message);
      return { current: cached, previous, refreshed: false, staleError: err.message };
    }
    throw err;
  }
}
