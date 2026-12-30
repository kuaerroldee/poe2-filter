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
