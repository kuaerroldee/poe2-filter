import {
  ACTION_GROUPS,
  CHANCE_BASE_CATALOG,
  CRAFTING_BASE_CATALOG,
  VAAL_SOCKETABLE_CLASSES,
  VISUAL_PRESETS,
  buildTrade2Url,
} from './catalog.js';

export function convertFromExalted(exaltVal, rates) {
  const exaltedPerDivine = Number(rates?.exaltedPerDivine) || 300;
  const exaltedPerChaos = Number(rates?.exaltedPerChaos) || 15;
  const e = Number(exaltVal) || 0;
  return {
    exaltedValue: e,
    chaosValue: exaltedPerChaos > 0 ? e / exaltedPerChaos : 0,
    divineValue: exaltedPerDivine > 0 ? e / exaltedPerDivine : 0,
  };
}

export function thresholdToExalted(unit, value, rates) {
  const v = Math.max(0, Number(value) || 0);
  const exaltedPerDivine = Number(rates?.exaltedPerDivine) || 300;
  const exaltedPerChaos = Number(rates?.exaltedPerChaos) || 15;
  if (unit === 'divine') return v * exaltedPerDivine;
  if (unit === 'chaos') return v * exaltedPerChaos;
  return v;
}

export function formatPriceCompact(exaltVal, rates) {
  const { exaltedValue, chaosValue, divineValue } = convertFromExalted(exaltVal, rates);
  if (divineValue >= 0.85) return `${divineValue.toFixed(divineValue >= 10 ? 1 : 2)} div`;
  if (chaosValue >= 1.5 && exaltedValue >= (rates?.exaltedPerChaos || 15) * 1.5) {
    return `${chaosValue.toFixed(chaosValue >= 10 ? 0 : 1)} c`;
  }
  return `${exaltedValue.toFixed(exaltedValue >= 10 ? 0 : exaltedValue >= 1 ? 1 : 2)} ex`;
}

function tierFromValue(exaltVal, cutoffEx) {
  if (exaltVal >= cutoffEx * 20 || exaltVal >= 250) return 'jackpot';
  if (exaltVal >= cutoffEx * 5) return 'high';
  if (exaltVal >= cutoffEx * 2) return 'mid';
  return 'cutoff';
}

function visualForTier(tier) {
  return VISUAL_PRESETS[tier] || VISUAL_PRESETS.cutoff;
}

function getCurrencyBeforeSell(item) {
  const name = item.name || '';
  if (name === 'Orb of Chance') {
    return [
      'Either liquidate in bulk on Currency Exchange or reserve for high-value Normal bases (Heavy Belt, Utility Belt, Stellar Amulet).',
      'Check the Chance Bases section in this Playbook to compare Self-Chance EV vs selling orbs raw.',
    ];
  }
  if (name === 'Vaal Orb') {
    return [
      'Price-check bulk stacks on Currency Exchange before burning them.',
      'Only Vaal targets where corrupted upside beats brick risk (see Vaal Plays tab filter).',
    ];
  }
  if (item.category === 'Ritual' || name.startsWith('Omen')) {
    return [
      'List directly on the Currency Exchange — Omens are fast, zero-gold-hassle liquid drops.',
      'Never consume high-tier crafting Omens randomly unless crafting an ilvl 82+ meta base.',
    ];
  }
  if (item.category === 'UncutGems') {
    return [
      'Sell uncut directly rather than engraving into a random skill — buyers pay full price for flexibility.',
      'Lv20 Uncut Skill/Spirit Gems are best sold uncut or only corrupted if you want to gamble for Lv21.',
    ];
  }
  if (item.category === 'LineageSupportGems') {
    return [
      'Check current demand before equipping; Lineage Support Gems trade rapidly on Exchange.',
    ];
  }
  if (item.category === 'Fragments' || item.category === 'Pinnacle Keys') {
    return [
      'Sell raw on Currency Exchange for guaranteed steady currency unless your build cleanly farms the boss.',
    ];
  }
  return [
    'Stash in your Currency / Fragment tab and liquidate in bulk on the Currency Exchange to save Gold fees.',
  ];
}

function getCategoryFilterClass(category) {
  if (category === 'Ritual') return 'Omen';
  if (category === 'UncutGems') return 'Skill Gems';
  if (category === 'LineageSupportGems') return 'Support Gems';
  if (category === 'Fragments') return 'Map Fragments';
  if (category === 'SoulCores' || category === 'Runes' || category === 'Idols') return 'Augment';
  return 'Stackable Currency';
}

export function evaluateMarket(snapshot, config) {
  const rates = snapshot?.rates || { exaltedPerDivine: 300, exaltedPerChaos: 15 };
  const league = config.league || snapshot?.league || 'Conquerors of Wraeclast';
  const cutoffEx = Math.max(0.01, thresholdToExalted(config.thresholdUnit, config.thresholdValue, rates));
  const minListingCount = Math.max(0, Number(config.minListingCount) || 0);
  const stackMathEnabled = Boolean(config.stackMathEnabled);
  const maxStackThreshold = Math.min(20, Math.max(2, Number(config.maxStackThreshold) || 20));
  const chancePolicy = config.chancePolicy || 'balanced';
  const sharedUniquePolicy = config.sharedUniquePolicy || 'any_chase';
  const safety = {
    showWaystones: true,
    minWaystoneTier: 15,
    showTablets: true,
    showGold: true,
    minGoldStack: 1000,
    showHighUncutGems: true,
    minUncutGemLevel: 19,
    showExceptional: true,
    minExceptionalQuality: 21,
    showVaalTargets: true,
    ...(config.safetyOverrides || {}),
  };
  const customBaseOverrides = config.customBaseOverrides || {};

  // Parse user-pinned Always-Show items stored as "pin:<BaseType>": minStack (1 = always show any drop)
  const pinnedItems = [];
  const pinnedMap = new Map();
  for (const [k, rawVal] of Object.entries(customBaseOverrides)) {
    if (!k.startsWith('pin:')) continue;
    const baseType = k.slice(4).trim();
    if (!baseType) continue;
    const minStack = Math.max(1, Math.min(100, Math.floor(Number(rawVal) || 1)));
    const entry = { baseType, minStack };
    pinnedItems.push(entry);
    pinnedMap.set(baseType.toLowerCase(), entry);
  }
  pinnedItems.sort((a, b) => a.baseType.localeCompare(b.baseType));
  const matchedPinnedKeys = new Set();

  const exchangeItems = Array.isArray(snapshot?.exchangeItems) ? snapshot.exchangeItems : [];
  const uniqueItems = Array.isArray(snapshot?.uniqueItems) ? snapshot.uniqueItems : [];
  const tabletItems = Array.isArray(snapshot?.tabletItems) ? snapshot.tabletItems : [];

  // Look up Orb of Chance live price for EV math
  const chanceOrb = exchangeItems.find((i) => i.name === 'Orb of Chance');
  const chanceOrbEx = chanceOrb?.exaltedValue > 0 ? chanceOrb.exaltedValue : Math.max(1, (rates.exaltedPerChaos || 15) * 0.5);

  const playbookItems = [];
  const filterBuckets = {
    rawExchangeByTier: { jackpot: [], high: [], mid: [], cutoff: [] },
    stackExchangeRules: [], // { name, minStack, tier, exaltedEach }
    uniqueSingleByTier: { jackpot: [], high: [], mid: [], cutoff: [] },
    uniqueMultiVerify: [], // { baseType, maxEx, names }
    vaalUniqueBases: [], // { baseType, name, spreadEx, corruptedEx, uncorruptedEx }
    chanceBases: [], // { baseType, tier, evEx, jackpotEx, rawEx }
    craftingBases: [], // { baseType, itemClass, minIlvl, exaltValue, tier }
    tabletByTier: { jackpot: [], high: [], mid: [], cutoff: [] },
    pinnedItems, // { baseType, minStack }
  };

  let shownCount = 0;
  let hiddenCount = 0;

  // 1. Evaluate Exchange Items (Currency, Omens, Essences, Runes, SoulCores, Catalysts, Delirium, Fragments, Uncut/Lineage Gems, Abyss, Idols, Expedition, Verisium, Forgemarks)
  for (const item of exchangeItems) {
    if (!item?.name) continue;
    const ex = Number(item.exaltedValue) || 0;
    const volumeEx = Number(item.volumeExalted) || 0;
    const lowConfidence = volumeEx > 0 && volumeEx < 15 && ex >= cutoffEx * 3;
    const vals = convertFromExalted(ex, rates);

    // Special handling for Uncut Skill/Spirit Gems (PoE 2 matches by GemLevel, not BaseType string with "(Level X)")
    const uncutMatch = /^Uncut (Skill|Spirit|Support) Gem \(Level (\d+)\)$/i.exec(item.name);
    if (uncutMatch) {
      const gemType = uncutMatch[1];
      const gemLevel = Number(uncutMatch[2]);
      const safetyKeep = safety.showHighUncutGems && gemLevel >= safety.minUncutGemLevel;
      const shown = (ex >= cutoffEx && !lowConfidence) || safetyKeep;
      if (shown) shownCount++;
      else hiddenCount++;

      const isLv20 = gemLevel >= 20;
      playbookItems.push({
        id: `ex-${item.id || item.name}`,
        name: item.name,
        baseType: `Uncut ${gemType} Gem`,
        category: item.category,
        actionGroup: isLv20 && safety.showVaalTargets ? 'vaal_play' : safetyKeep && ex < cutoffEx ? 'safety' : 'raw_sell',
        tier: ex >= cutoffEx ? tierFromValue(ex, cutoffEx) : 'safety',
        shown,
        icon: item.icon || null,
        ...vals,
        sparkline: item.sparkline || null,
        volumeExalted: volumeEx,
        lowConfidence,
        minStack: 1,
        whyValuable: isLv20
          ? `Max-level Uncut ${gemType} Gem — always high demand for endgame builds.`
          : `Level ${gemLevel} Uncut ${gemType} Gem${ex >= cutoffEx ? ' clearing your value cutoff' : ' kept by safety override'}.`,
        beforeYouSell: isLv20
          ? [
              'Sell uncut for instant guaranteed profit — buyers choose their own meta skill.',
              'Only engrave + Quality 20% + Vaal Orb (for Level 21) if you want high-variance gambling upside.',
            ]
          : getCurrencyBeforeSell(item),
        tradeUrl: buildTrade2Url(league, `Uncut ${gemType} Gem`),
        visual: isLv20 && ex >= cutoffEx ? visualForTier(tierFromValue(ex, cutoffEx)) : VISUAL_PRESETS.safety_gem,
      });
      continue;
    }

    const pinEntry = pinnedMap.get(item.name.toLowerCase()) || null;
    if (pinEntry) matchedPinnedKeys.add(item.name.toLowerCase());

    const meetsSingle = ex >= cutoffEx && !lowConfidence;
    let minStack = 1;
    let meetsStack = false;
    if (!meetsSingle && stackMathEnabled && ex > 0 && !lowConfidence) {
      const needed = Math.ceil(cutoffEx / ex);
      if (needed >= 2 && needed <= maxStackThreshold) {
        minStack = needed;
        meetsStack = true;
      }
    }

    const pinnedActive = Boolean(pinEntry);
    if (pinnedActive && !meetsSingle) {
      minStack = meetsStack ? Math.min(minStack, pinEntry.minStack) : pinEntry.minStack;
    }

    const shown = meetsSingle || meetsStack || pinnedActive;
    if (shown) shownCount++;
    else hiddenCount++;

    const tier = meetsSingle ? tierFromValue(ex, cutoffEx) : pinnedActive ? 'pinned' : 'cutoff';
    if (meetsSingle) {
      filterBuckets.rawExchangeByTier[tier].push(item.name);
    } else if (meetsStack && (!pinnedActive || pinEntry.minStack > minStack)) {
      filterBuckets.stackExchangeRules.push({
        name: item.name,
        baseClass: getCategoryFilterClass(item.category),
        minStack,
        exaltedEach: ex,
        stackExalted: ex * minStack,
      });
    }

    const beforeSell = getCurrencyBeforeSell(item);
    playbookItems.push({
      id: `ex-${item.id || item.name}`,
      name: item.name,
      baseType: item.name,
      category: item.category,
      actionGroup: !meetsSingle && pinnedActive ? 'safety' : 'raw_sell',
      tier: meetsSingle ? tier : pinnedActive ? 'pinned' : meetsStack ? 'stack' : 'hidden',
      shown,
      isPinned: pinnedActive,
      pinMinStack: pinEntry?.minStack,
      icon: item.icon || null,
      ...vals,
      sparkline: item.sparkline || null,
      volumeExalted: volumeEx,
      lowConfidence,
      minStack,
      whyValuable: pinnedActive && !meetsSingle
        ? `Pinned Always-Show override (${pinEntry.minStack > 1 ? `stacks of ${pinEntry.minStack}+` : 'every drop'}) — live price ${formatPriceCompact(ex, rates)} each.`
        : meetsStack
          ? `Low per-unit value (${formatPriceCompact(ex, rates)}), so hidden individually — shown in stacks of ${minStack}+ (${formatPriceCompact(ex * minStack, rates)} total).`
          : lowConfidence
            ? `Low trade volume spike (${formatPriceCompact(ex, rates)}). Guarded against price-fixing.`
            : `Liquid ${item.category} drop priced at ${formatPriceCompact(ex, rates)} on the live market.`,
      beforeYouSell: pinnedActive
        ? ['Pinned by you to always appear in your PS5 filter regardless of your currency cutoff.', ...beforeSell]
        : beforeSell,
      tradeUrl: buildTrade2Url(league, item.name),
      visual: meetsSingle ? visualForTier(tier) : pinnedActive ? VISUAL_PRESETS.pinned : visualForTier(tier),
    });
  }

  // 2. Group Uniques by BaseType (handles Shared-Base Multi-Unique & Corrupted Vaal spreads)
  const uniquesByBase = new Map();
  for (const u of uniqueItems) {
    if (!u?.baseType || !u?.name) continue;
    if (!uniquesByBase.has(u.baseType)) {
      uniquesByBase.set(u.baseType, []);
    }
    uniquesByBase.get(u.baseType).push(u);
  }

  const vaalSpreadMap = new Map();
  for (const [baseType, entries] of uniquesByBase.entries()) {
    const byName = new Map();
    for (const e of entries) {
      const key = e.name;
      if (!byName.has(key)) byName.set(key, { clean: null, corrupted: null });
      if (e.corrupted) {
        if (!byName.get(key).corrupted || (e.listingCount || 0) > (byName.get(key).corrupted.listingCount || 0)) {
          byName.get(key).corrupted = e;
        }
      } else {
        if (!byName.get(key).clean || (e.listingCount || 0) > (byName.get(key).clean.listingCount || 0)) {
          byName.get(key).clean = e;
        }
      }
    }

    const distinctNames = Array.from(byName.keys());
    const cleanVariants = distinctNames.map((n) => byName.get(n).clean).filter(Boolean);
    const corruptedVariants = distinctNames.map((n) => byName.get(n).corrupted).filter(Boolean);
    const allReliable = (cleanVariants.length > 0 ? cleanVariants : entries).filter(
      (e) => (e.listingCount || 0) >= minListingCount
    );
    const allUnreliableOnly = allReliable.length === 0;
    const representativePool = allReliable.length > 0 ? allReliable : entries;
    const maxEntry = representativePool.reduce((best, cur) => (cur.exaltedValue > (best?.exaltedValue || 0) ? cur : best), null);
    const minEntry = representativePool.reduce((worst, cur) => (cur.exaltedValue < (worst?.exaltedValue ?? Infinity) ? cur : worst), null);

    // Check Vaal spread for clean vs corrupted version of the best clean unique
    let vaalSpread = null;
    for (const n of distinctNames) {
      const pair = byName.get(n);
      if (pair.clean && pair.corrupted) {
        const cleanOk = (pair.clean.listingCount || 0) >= minListingCount;
        const corrOk = (pair.corrupted.listingCount || 0) >= Math.max(2, Math.floor(minListingCount / 2));
        if (cleanOk && corrOk && pair.corrupted.exaltedValue > pair.clean.exaltedValue * 1.25 && pair.corrupted.exaltedValue >= cutoffEx) {
          vaalSpread = {
            name: n,
            baseType,
            cleanEx: pair.clean.exaltedValue,
            corruptedEx: pair.corrupted.exaltedValue,
            gainEx: pair.corrupted.exaltedValue - pair.clean.exaltedValue,
          };
          vaalSpreadMap.set(baseType, vaalSpread);
          break;
        }
      }
    }

    const isSharedBase = distinctNames.length > 1;
    const maxEx = maxEntry?.exaltedValue || 0;
    const minEx = minEntry?.exaltedValue || 0;
    const passesThreshold = !allUnreliableOnly && maxEx >= cutoffEx;

    let shown = false;
    let actionGroup = 'raw_sell';
    let tier = 'hidden';

    if (passesThreshold) {
      if (isSharedBase) {
        if (sharedUniquePolicy === 'hide_ambiguous' && minEx < cutoffEx) {
          shown = false;
        } else if (sharedUniquePolicy === 'high_only' && maxEx < cutoffEx * 3 && minEx < cutoffEx) {
          shown = false;
        } else {
          shown = true;
          actionGroup = 'verify_unique';
          tier = tierFromValue(maxEx, cutoffEx);
          filterBuckets.uniqueMultiVerify.push({ baseType, maxEx, names: distinctNames });
        }
      } else {
        shown = true;
        tier = tierFromValue(maxEx, cutoffEx);
        if (safety.showVaalTargets && vaalSpread) {
          actionGroup = 'vaal_play';
          filterBuckets.vaalUniqueBases.push(vaalSpread);
        } else {
          actionGroup = 'raw_sell';
          filterBuckets.uniqueSingleByTier[tier].push(baseType);
        }
      }
    }

    if (shown) shownCount++;
    else hiddenCount++;

    const vals = convertFromExalted(maxEx, rates);
    const canVaalSocket = VAAL_SOCKETABLE_CLASSES.includes(maxEntry?.category || '') || /Armour|Mail|Robe|Jacket|Garb|Boots|Sandals|Greaves|Gloves|Mitts|Wraps|Helm|Tiara|Crown|Cap|Bow|Crossbow|Sword|Mace|Spear|Quarterstaff|Dagger|Shield|Buckler|Targe|Focus/i.test(baseType);

    const beforeYouSell = [];
    if (isSharedBase) {
      beforeYouSell.push(`Shared base! Verify it is "${maxEntry?.name}" (not cheaper outcomes: ${distinctNames.filter((n) => n !== maxEntry?.name).slice(0, 3).join(', ')}).`);
    }
    if (vaalSpread) {
      beforeYouSell.push(`Corrupted upside detected: corrupted ${vaalSpread.name} averages ${formatPriceCompact(vaalSpread.corruptedEx, rates)} vs ${formatPriceCompact(vaalSpread.cleanEx, rates)} clean (+${formatPriceCompact(vaalSpread.gainEx, rates)}).`);
    }
    if (canVaalSocket && (safety.showVaalTargets && (vaalSpread || maxEx >= cutoffEx))) {
      beforeYouSell.push('Before Vaaling armour/weapons/offhands: max out normal sockets with Artificer\'s Orbs and add 20% Quality first — you cannot socket after corruption.');
    } else if (/Ring|Amulet|Belt|Wand|Staff/i.test(baseType)) {
      beforeYouSell.push('Wands, Staves, Rings, Amulets, and Belts CANNOT gain extra sockets from Vaal Orbs.');
    }
    if (allUnreliableOnly) {
      beforeYouSell.push(`Hidden by anti-price-fix guardrail (fewer than ${minListingCount} listings).`);
    } else if (beforeYouSell.length === 0) {
      beforeYouSell.push('Check roll ranges (implicit/explicit) before listing — high rolls sell well above floor.');
    }

    playbookItems.push({
      id: `uniq-${baseType}`,
      name: isSharedBase ? `${baseType} (${distinctNames.length} Uniques)` : maxEntry?.name || baseType,
      baseType,
      category: 'Unique',
      actionGroup,
      tier: shown ? tier : 'hidden',
      shown,
      icon: maxEntry?.icon || null,
      ...vals,
      sparkline: maxEntry?.sparkline || null,
      listingCount: maxEntry?.listingCount || 0,
      lowConfidence: allUnreliableOnly,
      isSharedBase,
      possibleUniques: distinctNames.map((n) => ({
        name: n,
        exaltedValue: byName.get(n).clean?.exaltedValue ?? byName.get(n).corrupted?.exaltedValue ?? 0,
        listingCount: byName.get(n).clean?.listingCount ?? byName.get(n).corrupted?.listingCount ?? 0,
      })),
      vaalSpread,
      whyValuable: isSharedBase
        ? `Unique ${baseType} can roll ${distinctNames.join(', ')}. Top outcome reaches ${formatPriceCompact(maxEx, rates)} (lowest ${formatPriceCompact(minEx, rates)}).`
        : corruptedVariants.length > 0 && vaalSpread
          ? `Unique ${maxEntry?.name} has a strong corrupted spread on live Trade (${formatPriceCompact(vaalSpread.corruptedEx, rates)} corrupted vs ${formatPriceCompact(vaalSpread.cleanEx, rates)} clean).`
          : `Unique ${maxEntry?.name} on ${baseType} priced at ${formatPriceCompact(maxEx, rates)} (${maxEntry?.listingCount || 0} listings).`,
      beforeYouSell,
      tradeUrl: buildTrade2Url(league, baseType, 'unique'),
      visual:
        actionGroup === 'verify_unique'
          ? VISUAL_PRESETS.verify_unique
          : actionGroup === 'vaal_play'
            ? VISUAL_PRESETS.vaal
            : visualForTier(tier === 'hidden' ? 'cutoff' : tier),
    });
  }

  // 3. Evaluate Precursor Tablets
  for (const t of tabletItems) {
    if (!t?.name) continue;
    const ex = Number(t.exaltedValue) || 0;
    const shown = safety.showTablets || ex >= cutoffEx;
    if (shown) shownCount++;
    else hiddenCount++;
    if (ex >= cutoffEx) {
      filterBuckets.tabletByTier[tierFromValue(ex, cutoffEx)].push(t.baseType || t.name);
    }
    playbookItems.push({
      id: `tab-${t.name}`,
      name: t.name,
      baseType: t.baseType || t.name,
      category: 'Precursor Tablets',
      actionGroup: ex >= cutoffEx ? 'raw_sell' : 'safety',
      tier: ex >= cutoffEx ? tierFromValue(ex, cutoffEx) : 'safety',
      shown,
      icon: t.icon || null,
      ...convertFromExalted(ex, rates),
      sparkline: t.sparkline || null,
      whyValuable: ex >= cutoffEx
        ? `Valuable Atlas Tablet (${formatPriceCompact(ex, rates)}) used to juice Conquerors of Wraeclast endgame maps.`
        : 'Always shown as a mapping safety drop for Atlas progression.',
      beforeYouSell: ['Check rolled modifiers (Quantity/Rarity/Breach/Ritual) — well-rolled Rare Tablets command a premium over base price.'],
      tradeUrl: buildTrade2Url(league, t.baseType || t.name),
      visual: ex >= cutoffEx ? visualForTier(tierFromValue(ex, cutoffEx)) : VISUAL_PRESETS.safety_map,
    });
  }

  // 4. Evaluate Orb of Chance Bases
  for (const cb of CHANCE_BASE_CATALOG) {
    const liveTargets = cb.targets.map((targetName) => {
      const match = uniqueItems.find((u) => !u.corrupted && u.name.toLowerCase() === targetName.toLowerCase());
      return {
        name: targetName,
        exaltedValue: match?.exaltedValue || 0,
        listingCount: match?.listingCount || 0,
      };
    });
    const bestTarget = liveTargets.reduce((b, c) => (c.exaltedValue > b.exaltedValue ? c : b), { name: cb.targets[0], exaltedValue: 0 });
    const rawOverride = customBaseOverrides[`chance:${cb.baseType}`];
    const rawBaseEx = rawOverride !== undefined ? Number(rawOverride) : cb.rawBaseExaltFallback;
    const expectedGainEx = bestTarget.exaltedValue * cb.estimatedHitChance - chanceOrbEx;
    const jackpotEx = bestTarget.exaltedValue;

    let shown = false;
    if (chancePolicy === 'strict_ev') {
      shown = expectedGainEx >= cutoffEx || rawBaseEx >= cutoffEx;
    } else if (chancePolicy === 'jackpot') {
      shown = jackpotEx >= cutoffEx * 10 || rawBaseEx >= cutoffEx;
    } else {
      // balanced: show if raw base resale OR jackpot upside clears cutoff
      shown = rawBaseEx >= cutoffEx || jackpotEx >= cutoffEx * 5;
    }

    if (shown) {
      shownCount++;
      filterBuckets.chanceBases.push({
        baseType: cb.baseType,
        itemClass: cb.itemClass,
        rawEx: rawBaseEx,
        evEx: expectedGainEx,
        jackpotEx,
      });
    } else {
      hiddenCount++;
    }

    const extraNotes = [...cb.beforeYouSell];
    if (cb.nonChanceableNotes) extraNotes.push(cb.nonChanceableNotes);
    extraNotes.unshift(
      `Live math: 1× Orb of Chance (~${formatPriceCompact(chanceOrbEx, rates)}) → Est. EV ${expectedGainEx >= 0 ? '+' : ''}${formatPriceCompact(expectedGainEx, rates)}/orb vs Raw White Base ~${formatPriceCompact(rawBaseEx, rates)}.`
    );

    playbookItems.push({
      id: `chance-${cb.baseType}`,
      name: `${cb.baseType} (White)`,
      baseType: cb.baseType,
      category: 'Chance Base',
      actionGroup: 'chance_base',
      tier: shown ? (jackpotEx >= cutoffEx * 20 ? 'jackpot' : 'high') : 'hidden',
      shown,
      icon: null,
      ...convertFromExalted(Math.max(rawBaseEx, Math.max(0, expectedGainEx)), rates),
      rawBaseEx,
      expectedGainEx,
      jackpotEx,
      chanceOrbEx,
      targets: liveTargets,
      whyValuable: `${cb.whyValuable} Top live target: ${bestTarget.name} (${formatPriceCompact(bestTarget.exaltedValue, rates)}).`,
      beforeYouSell: extraNotes,
      tradeUrl: buildTrade2Url(league, cb.baseType, 'normal'),
      visual: VISUAL_PRESETS.chance,
    });
  }

  // 5. Evaluate Curated ilvl 81/82+ Meta Crafting Bases
  for (const base of CRAFTING_BASE_CATALOG) {
    const overrideKey = `craft:${base.baseType}`;
    const hasOverride = customBaseOverrides[overrideKey] !== undefined;
    const estEx = hasOverride ? Number(customBaseOverrides[overrideKey]) : base.defaultExalt;
    const shown = estEx >= cutoffEx;
    if (shown) {
      shownCount++;
      filterBuckets.craftingBases.push({
        baseType: base.baseType,
        itemClass: base.itemClass,
        minIlvl: base.minIlvl,
        exaltValue: estEx,
        tier: base.tier === 'S' ? 'craft_high' : 'craft_std',
      });
    } else {
      hiddenCount++;
    }

    playbookItems.push({
      id: overrideKey,
      name: `${base.baseType} (ilvl ${base.minIlvl}+)`,
      baseType: base.baseType,
      category: 'Crafting Base',
      actionGroup: 'craft_base',
      tier: shown ? (base.tier === 'S' ? 'high' : 'mid') : 'hidden',
      shown,
      overrideKey,
      isCustomPrice: hasOverride,
      icon: null,
      ...convertFromExalted(estEx, rates),
      minIlvl: base.minIlvl,
      whyValuable: `${base.whyValuable} Estimated base value: ~${formatPriceCompact(estEx, rates)}${hasOverride ? ' (your override)' : ' (editable estimate)'}.`,
      beforeYouSell: [
        `Keep Normal (white) and UNCORRUPTED — buyers pay for clean ilvl ${base.minIlvl}+ bases.`,
        'Do NOT slam Alchemy/Vaal Orbs randomly; check exact base price on Official Trade2 first.',
        `If it drops with Quality >= ${safety.minExceptionalQuality}% or extra Sockets (Exceptional), it sells for drastically more.`,
      ],
      tradeUrl: buildTrade2Url(league, base.baseType, 'normal'),
      visual: base.tier === 'S' ? VISUAL_PRESETS.craft_high : VISUAL_PRESETS.craft_std,
    });
  }

  // 5b. Add Playbook cards for any custom-pinned BaseTypes not already in Exchange
  for (const pin of pinnedItems) {
    if (matchedPinnedKeys.has(pin.baseType.toLowerCase())) continue;
    shownCount++;
    playbookItems.push({
      id: `pin-${pin.baseType}`,
      name: pin.minStack > 1 ? `${pin.baseType} (Stack ${pin.minStack}+)` : `${pin.baseType} (Pinned)`,
      baseType: pin.baseType,
      category: 'Custom Pin',
      actionGroup: 'safety',
      tier: 'pinned',
      shown: true,
      isPinned: true,
      pinMinStack: pin.minStack,
      minStack: pin.minStack,
      icon: null,
      ...convertFromExalted(0, rates),
      whyValuable: `Custom Always-Show item pinned by you (${pin.minStack > 1 ? `stacks of ${pin.minStack}+` : 'every drop'}) — always shown in your PS5 filter.`,
      beforeYouSell: ['Remove or adjust its minimum stack anytime under Threshold & Simulator → Always-Show Custom Items.'],
      tradeUrl: buildTrade2Url(league, pin.baseType),
      visual: VISUAL_PRESETS.pinned,
    });
  }

  // 6. Add Universal Exceptional & Safety Playbook Reference Cards
  if (safety.showExceptional) {
    playbookItems.push({
      id: 'rule-exceptional-sockets',
      name: 'Exceptional Drops (Over-Quality / Extra Sockets)',
      baseType: 'Any Uncorrupted Gear',
      category: 'Exceptional',
      actionGroup: 'craft_base',
      tier: 'jackpot',
      shown: true,
      icon: null,
      ...convertFromExalted(cutoffEx * 10, rates),
      whyValuable: `Any Normal/Magic/Rare drop with Quality >= ${safety.minExceptionalQuality}% or extra Sockets (3+ on Body/2H, 2+ on 1H/Helm/Gloves/Boots/Focus) is an Exceptional crafting base.`,
      beforeYouSell: [
        'NEVER vendor, salvage, or Vaal Orb an Exceptional base without price checking it first.',
        'Keep it clean and uncorrupted — high-tier crafters pay multi-Divine premiums for extra rune/soul core sockets.',
        'Use the Official Trade2 link and filter by exact Quality / Sockets to price accurately.',
      ],
      tradeUrl: buildTrade2Url(league, '', 'normal'),
      visual: VISUAL_PRESETS.craft_high,
    });
  }

  if (safety.showVaalTargets) {
    playbookItems.push({
      id: 'rule-vaal-special',
      name: 'Vaal Unique & Twice-Corrupted Drops',
      baseType: 'IsVaalUnique / TwiceCorrupted',
      category: 'Vaal Play',
      actionGroup: 'vaal_play',
      tier: 'high',
      shown: true,
      icon: null,
      ...convertFromExalted(cutoffEx * 4, rates),
      whyValuable: 'Special corrupted outcomes (Vaal Uniques and Twice-Corrupted gear) can carry exclusive implicits or bonus sockets unattainable normally.',
      beforeYouSell: [
        'Inspect implicit modifiers and socket count immediately — bonus sockets multiply value.',
        'Remember: you CANNOT add Artificer sockets or change quality after an item is corrupted.',
      ],
      tradeUrl: buildTrade2Url(league, '', 'unique'),
      visual: VISUAL_PRESETS.vaal,
    });
  }

  if (safety.showWaystones) {
    const alwaysTier = Math.max(1, Math.min(16, Number(safety.minWaystoneTier) || 15));
    playbookItems.push({
      id: 'rule-waystones',
      name: alwaysTier > 1
        ? `Waystones (Auto-Climb -> Tier ${alwaysTier}+ Always Shown)`
        : 'Waystones (All Tiers Always Shown)',
      baseType: 'Waystones',
      category: 'Mapping',
      actionGroup: 'safety',
      tier: 'safety',
      shown: true,
      icon: null,
      ...convertFromExalted(0, rates),
      whyValuable: alwaysTier > 1
        ? `Automatically shows your current tier, upgrades, and 1-tier-below Waystones while climbing toward Tier ${alwaysTier} (AreaLevel 65–${64 + alwaysTier - 1}). Once you reach Tier ${alwaysTier}+ maps, lower tiers auto-hide and Tier ${alwaysTier}+ always stand out with a bright green beam.`
        : 'Endgame progression safety rule — shows all Waystones so you never run out of maps.',
      beforeYouSell: [
        'While climbing: pick up at-tier and 1-tier-below Waystones to 3-to-1 upgrade at the Forgemaster\'s Bench.',
        `At Tier ${alwaysTier}+: roll good rare Waystones (Alch/Exalt) for boss sustain or Vaal T15s chasing Tier 16 (Area Level 80+).`,
      ],
      tradeUrl: buildTrade2Url(league, 'Waystone'),
      visual: VISUAL_PRESETS.waystone_top,
    });
  }

  if (safety.showGold) {
    playbookItems.push({
      id: 'rule-gold',
      name: `Gold Stacks (${safety.minGoldStack}+)`,
      baseType: 'Gold',
      category: 'Mapping',
      actionGroup: 'safety',
      tier: 'safety',
      shown: true,
      icon: null,
      ...convertFromExalted(0, rates),
      whyValuable: 'Funds Currency Exchange fees and Conquerors of Wraeclast stronghold troops/commanders.',
      beforeYouSell: ['Cannot be traded directly — pick up large piles to pay Exchange fees on your raw sells.'],
      tradeUrl: buildTrade2Url(league, ''),
      visual: VISUAL_PRESETS.safety_gold,
    });
  }

  // Group counts for UI
  const byActionGroup = {};
  for (const key of Object.keys(ACTION_GROUPS)) {
    byActionGroup[key] = playbookItems.filter((p) => p.shown && p.actionGroup === key).length;
  }

  // Sort playbook items: shown first, then highest value first
  playbookItems.sort((a, b) => {
    if (a.shown !== b.shown) return a.shown ? -1 : 1;
    return (b.exaltedValue || 0) - (a.exaltedValue || 0);
  });

  return {
    league,
    rates,
    cutoffExalted: cutoffEx,
    thresholdLabel: `${config.thresholdValue} ${config.thresholdUnit}`,
    chanceOrbExalted: chanceOrbEx,
    shownCount,
    hiddenCount,
    byActionGroup,
    filterBuckets,
    playbookItems,
    safety,
  };
}
