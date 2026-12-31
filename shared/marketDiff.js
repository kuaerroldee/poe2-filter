import { evaluateMarket } from './evaluator.js';

export function computeMarketDiff(currentSnapshot, previousSnapshot, config) {
  if (!currentSnapshot || !previousSnapshot) {
    return {
      hasBaseline: false,
      previousFetchedAt: null,
      currentFetchedAt: currentSnapshot?.fetchedAt || null,
      promoted: [],
      demoted: [],
      topGainers: [],
      topLosers: [],
    };
  }

  const curEval = evaluateMarket(currentSnapshot, config);
  const prevEval = evaluateMarket(previousSnapshot, config);

  const curMap = new Map(curEval.playbookItems.map((i) => [i.id, i]));
  const prevMap = new Map(prevEval.playbookItems.map((i) => [i.id, i]));

  const promoted = [];
  const demoted = [];
  const movers = [];

  for (const [id, cur] of curMap.entries()) {
    const prev = prevMap.get(id);
    if (!prev || cur.category === 'Mapping' || cur.category === 'Exceptional' || cur.category === 'Vaal Play') {
      continue;
    }

    const prevShown = prev.shown;
    const curShown = cur.shown;
    const prevEx = prev.exaltedValue || 0;
    const curEx = cur.exaltedValue || 0;
    const pctChange = prevEx > 0.05 ? ((curEx - prevEx) / prevEx) * 100 : 0;

    if (!prevShown && curShown) {
      promoted.push({
        id,
        name: cur.name,
        category: cur.category,
        actionGroup: cur.actionGroup,
        prevEx,
        curEx,
        pctChange,
      });
    } else if (prevShown && !curShown) {
      demoted.push({
        id,
        name: cur.name,
        category: cur.category,
        actionGroup: cur.actionGroup,
        prevEx,
        curEx,
        pctChange,
      });
    }

    if (Math.abs(pctChange) >= 5 && Math.max(curEx, prevEx) >= curEval.cutoffExalted * 0.5 && !cur.lowConfidence) {
      movers.push({
        id,
        name: cur.name,
        category: cur.category,
        prevEx,
        curEx,
        pctChange,
        shown: curShown,
      });
    }
  }

  promoted.sort((a, b) => b.curEx - a.curEx);
  demoted.sort((a, b) => b.prevEx - a.prevEx);

  const topGainers = movers
    .filter((m) => m.pctChange > 0)
    .sort((a, b) => b.pctChange - a.pctChange)
    .slice(0, 12);

  const topLosers = movers
    .filter((m) => m.pctChange < 0)
    .sort((a, b) => a.pctChange - b.pctChange)
    .slice(0, 12);

  return {
    hasBaseline: true,
    previousFetchedAt: previousSnapshot.fetchedAt || null,
    currentFetchedAt: currentSnapshot.fetchedAt || null,
    promoted: promoted.slice(0, 25),
    demoted: demoted.slice(0, 25),
    topGainers,
    topLosers,
  };
}

/**
 * Deterministic 32-bit FNV-1a hash of the active rule lines in a .filter file,
 * ignoring comments (like the Generated timestamp and live rate header) so
 * identical rule sets always hash identically.
 */
export function hashFilterRules(filterText) {
  const normalized = String(filterText || '')
    .split(/\r?\n/)
    .map((line) => {
      const idx = line.indexOf('#');
      return (idx >= 0 ? line.slice(0, idx) : line).trim();
    })
    .filter(Boolean)
    .join('\n');

  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

const IGNORED_SYNC_CATEGORIES = new Set(['Mapping', 'Exceptional', 'Vaal Play']);

export function createSyncBaseline(evaluation, filterText, method = 'copy') {
  const items = {};
  for (const item of evaluation?.playbookItems || []) {
    if (!item?.id || IGNORED_SYNC_CATEGORIES.has(item.category)) continue;
    items[item.id] = {
      name: item.name,
      shown: Boolean(item.shown),
      tier: item.tier,
      ex: Number(item.exaltedValue) || 0,
      category: item.category,
      actionGroup: item.actionGroup,
    };
  }
  return {
    syncedAt: new Date().toISOString(),
    method,
    league: evaluation?.league || '',
    thresholdLabel: evaluation?.thresholdLabel || '',
    cutoffExalted: Number(evaluation?.cutoffExalted) || 0,
    filterHash: hashFilterRules(filterText),
    shownCount: Number(evaluation?.shownCount) || 0,
    hiddenCount: Number(evaluation?.hiddenCount) || 0,
    items,
  };
}

export function computeSyncStatus(evaluation, filterText, baseline) {
  if (!baseline || !baseline.syncedAt) {
    return {
      state: 'never_synced',
      headline: 'Not synced to PS5 yet',
      summary: 'Copy your filter and paste it on pathofexile.com once — we will track price drift from that exact snapshot.',
      rulesChanged: true,
      leagueChanged: false,
      cutoffChanged: false,
      syncedAt: null,
      lastThresholdLabel: null,
      lastLeague: null,
      entered: [],
      exited: [],
      tierShifted: [],
    };
  }

  const currentHash = hashFilterRules(filterText);
  const rulesChanged = currentHash !== baseline.filterHash;
  const leagueChanged = Boolean(baseline.league && evaluation?.league && baseline.league !== evaluation.league);
  const cutoffChanged = Boolean(
    baseline.thresholdLabel && evaluation?.thresholdLabel && baseline.thresholdLabel !== evaluation.thresholdLabel
  );

  const prevItems = baseline.items || {};
  const entered = [];
  const exited = [];
  const tierShifted = [];

  for (const cur of evaluation?.playbookItems || []) {
    if (!cur?.id || IGNORED_SYNC_CATEGORIES.has(cur.category)) continue;
    const prev = prevItems[cur.id];
    const curEx = Number(cur.exaltedValue) || 0;
    const prevEx = prev ? Number(prev.ex) || 0 : 0;
    const pctChange = prevEx > 0.05 ? ((curEx - prevEx) / prevEx) * 100 : 0;

    if (cur.shown && (!prev || !prev.shown)) {
      entered.push({
        id: cur.id,
        name: cur.name,
        category: cur.category,
        actionGroup: cur.actionGroup,
        prevEx,
        curEx,
        pctChange,
      });
    } else if (!cur.shown && prev?.shown) {
      exited.push({
        id: cur.id,
        name: cur.name,
        category: cur.category,
        actionGroup: cur.actionGroup,
        prevEx,
        curEx,
        pctChange,
      });
    } else if (cur.shown && prev?.shown && cur.tier !== prev.tier) {
      tierShifted.push({
        id: cur.id,
        name: cur.name,
        category: cur.category,
        prevTier: prev.tier,
        curTier: cur.tier,
        prevEx,
        curEx,
        pctChange,
      });
    }
  }

  entered.sort((a, b) => b.curEx - a.curEx);
  exited.sort((a, b) => b.prevEx - a.prevEx);
  tierShifted.sort((a, b) => b.curEx - a.curEx);

  let state = 'up_to_date';
  let headline = 'PS5 filter is up to date';
  let summary = 'No items crossed your cutoff since your last sync — no need to re-paste right now.';

  if (leagueChanged) {
    state = 'update_recommended';
    headline = `League switched to ${evaluation.league}`;
    summary = `Your last PS5 copy was for ${baseline.league}. Copy and paste to switch leagues.`;
  } else if (!rulesChanged && entered.length === 0 && exited.length === 0) {
    state = 'up_to_date';
  } else if (cutoffChanged || entered.length > 0 || exited.length >= 3) {
    state = 'update_recommended';
    const parts = [];
    if (entered.length > 0) parts.push(`${entered.length} entered`);
    if (exited.length > 0) parts.push(`${exited.length} dropped below cutoff`);
    if (cutoffChanged) parts.push(`cutoff changed to ${evaluation.thresholdLabel}`);
    if (parts.length === 0) parts.push('filter rules updated');
    headline = 'Sync recommended for PS5';
    summary = `${parts.join(' · ')} since your last sync.`;
  } else {
    state = 'minor_shift';
    const parts = [];
    if (exited.length > 0) parts.push(`${exited.length} dropped below cutoff`);
    if (tierShifted.length > 0) parts.push(`${tierShifted.length} shifted tier color`);
    if (parts.length === 0) parts.push('minor rule update (e.g. Waystone/safety tweak)');
    headline = 'Minor update available';
    summary = `${parts.join(' · ')} since your last sync.`;
  }

  return {
    state,
    headline,
    summary,
    rulesChanged,
    leagueChanged,
    cutoffChanged,
    syncedAt: baseline.syncedAt,
    lastThresholdLabel: baseline.thresholdLabel || null,
    lastLeague: baseline.league || null,
    entered: entered.slice(0, 30),
    exited: exited.slice(0, 30),
    tierShifted: tierShifted.slice(0, 20),
  };
}

const DEFAULT_POE_FILTERS_URL = 'https://www.pathofexile.com/account/view-profile/item-filters';

export function normalizePoeFilterEditUrl(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return {
      url: DEFAULT_POE_FILTERS_URL,
      isDirectEdit: false,
      valid: true,
      filterCode: '',
    };
  }

  // Accept bare PoE filter ID/code (e.g. "82AA3yTE")
  if (/^[A-Za-z0-9_-]{4,32}$/.test(trimmed)) {
    return {
      url: `https://www.pathofexile.com/item-filter/${trimmed}/edit`,
      isDirectEdit: true,
      valid: true,
      filterCode: trimmed,
    };
  }

  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProto);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'pathofexile.com' && host !== 'www.pathofexile.com') {
      return { url: DEFAULT_POE_FILTERS_URL, isDirectEdit: false, valid: false, filterCode: '' };
    }
    const viewMatch = /^\/item-filter\/([A-Za-z0-9_-]+)\/?$/i.exec(parsed.pathname);
    if (viewMatch && viewMatch[1].toLowerCase() !== 'create' && viewMatch[1].toLowerCase() !== 'ladder') {
      return {
        url: `https://www.pathofexile.com/item-filter/${viewMatch[1]}/edit`,
        isDirectEdit: true,
        valid: true,
        filterCode: viewMatch[1],
      };
    }
    const editMatch = /^\/item-filter\/([A-Za-z0-9_-]+)\/edit\/?$/i.exec(parsed.pathname);
    if (editMatch) {
      return {
        url: `https://www.pathofexile.com/item-filter/${editMatch[1]}/edit`,
        isDirectEdit: true,
        valid: true,
        filterCode: editMatch[1],
      };
    }
    return {
      url: `https://www.pathofexile.com${parsed.pathname}${parsed.search}`,
      isDirectEdit: false,
      valid: true,
      filterCode: '',
    };
  } catch {
    return { url: DEFAULT_POE_FILTERS_URL, isDirectEdit: false, valid: false, filterCode: '' };
  }
}
