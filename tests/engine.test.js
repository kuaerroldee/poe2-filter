import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../shared/catalog.js';
import { evaluateMarket, thresholdToExalted } from '../shared/evaluator.js';
import { generatePs5Filter } from '../shared/filterGenerator.js';
import { validatePs5Filter } from '../shared/filterValidator.js';
import {
  computeMarketDiff,
  computeSyncStatus,
  createSyncBaseline,
  hashFilterRules,
  normalizePoeFilterEditUrl,
} from '../shared/marketDiff.js';
import { extractNinjaRates, primaryToExalted } from '../server/marketFetcher.js';

const MOCK_SNAPSHOT = {
  league: 'Conquerors of Wraeclast',
  source: 'poe.ninja',
  fetchedAt: '2026-12-30T14:00:00.000Z',
  rates: {
    exaltedPerDivine: 340,
    exaltedPerChaos: 17,
  },
  exchangeItems: [
    { id: 'divine', name: 'Divine Orb', category: 'Currency', exaltedValue: 340, volumeExalted: 50000, sparkline: 2.1 },
    { id: 'chaos', name: 'Chaos Orb', category: 'Currency', exaltedValue: 17, volumeExalted: 25000, sparkline: -1.5 },
    { id: 'chance', name: 'Orb of Chance', category: 'Currency', exaltedValue: 12, volumeExalted: 3000, sparkline: 5.0 },
    { id: 'alch', name: 'Orb of Alchemy', category: 'Currency', exaltedValue: 1.5, volumeExalted: 800, sparkline: -10.2 },
    { id: 'transmute', name: 'Orb of Transmutation', category: 'Currency', exaltedValue: 0.05, volumeExalted: 500, sparkline: 0 },
    { id: 'pricefix', name: 'Fake Omen', category: 'Ritual', exaltedValue: 200, volumeExalted: 2, sparkline: 99 },
    { id: 'uncut19', name: 'Uncut Skill Gem (Level 19)', category: 'UncutGems', exaltedValue: 1, volumeExalted: 100, sparkline: 0 },
    { id: 'uncut20', name: 'Uncut Skill Gem (Level 20)', category: 'UncutGems', exaltedValue: 60, volumeExalted: 900, sparkline: 4 },
  ],
  uniqueItems: [
    { name: 'Mageblood', baseType: 'Utility Belt', category: 'Belt', exaltedValue: 190000, listingCount: 500, corrupted: false },
    { name: 'Headhunter', baseType: 'Heavy Belt', category: 'Belt', exaltedValue: 100000, listingCount: 300, corrupted: false },
    { name: "Ventor's Gamble", baseType: 'Gold Ring', category: 'Ring', exaltedValue: 200, listingCount: 120, corrupted: false },
    { name: 'Andvarius', baseType: 'Gold Ring', category: 'Ring', exaltedValue: 2, listingCount: 250, corrupted: false },
    { name: 'Fake Chase Unique', baseType: 'Iron Ring', category: 'Ring', exaltedValue: 5000, listingCount: 1, corrupted: false },
    { name: 'Vaal Body Test', baseType: 'Silk Robe', category: 'Body Armour', exaltedValue: 20, listingCount: 50, corrupted: false },
    { name: 'Vaal Body Test', baseType: 'Silk Robe', category: 'Body Armour', exaltedValue: 55, listingCount: 12, corrupted: true },
  ],
  tabletItems: [
    { name: 'Overseer Tablet', baseType: 'Overseer Tablet', category: 'PrecursorTablets', exaltedValue: 30 },
  ],
};

describe('poe.ninja dynamic rate normalization', () => {
  it('normalizes divine-primary core rates accurately', () => {
    const rates = extractNinjaRates({ primary: 'divine', rates: { exalted: 347.6, chaos: 13.35 } });
    expect(rates.exaltedPerDivine).toBeCloseTo(347.6, 1);
    expect(rates.exaltedPerChaos).toBeCloseTo(347.6 / 13.35, 1);
    expect(primaryToExalted(0.5, rates)).toBeCloseTo(173.8, 1);
  });

  it('converts threshold units to exalted properly', () => {
    expect(thresholdToExalted('exalted', 5, MOCK_SNAPSHOT.rates)).toBe(5);
    expect(thresholdToExalted('chaos', 2, MOCK_SNAPSHOT.rates)).toBe(34);
    expect(thresholdToExalted('divine', 0.5, MOCK_SNAPSHOT.rates)).toBe(170);
  });
});

describe('market evaluator', () => {
  it('applies StackSize math for sub-threshold currency while skipping impossibly huge stacks', () => {
    const res = evaluateMarket(MOCK_SNAPSHOT, { ...DEFAULT_CONFIG, thresholdUnit: 'exalted', thresholdValue: 5, stackMathEnabled: true, maxStackThreshold: 20 });
    const stackAlch = res.filterBuckets.stackExchangeRules.find((r) => r.name === 'Orb of Alchemy');
    expect(stackAlch).toBeDefined();
    expect(stackAlch.minStack).toBe(4); // ceil(5 / 1.5) = 4
    expect(res.filterBuckets.stackExchangeRules.find((r) => r.name === 'Orb of Transmutation')).toBeUndefined();
  });

  it('guards against low-listing price-fixed uniques and low-volume exchange spikes', () => {
    const res = evaluateMarket(MOCK_SNAPSHOT, { ...DEFAULT_CONFIG, thresholdUnit: 'exalted', thresholdValue: 5, minListingCount: 5 });
    const ironRing = res.playbookItems.find((i) => i.id === 'uniq-Iron Ring');
    expect(ironRing?.shown).toBe(false);
    expect(ironRing?.lowConfidence).toBe(true);
    const fakeOmen = res.playbookItems.find((i) => i.name === 'Fake Omen');
    expect(fakeOmen?.shown).toBe(false);
    expect(fakeOmen?.lowConfidence).toBe(true);
  });

  it('groups shared-base uniques into verify_unique and honors hide_ambiguous policy', () => {
    const balanced = evaluateMarket(MOCK_SNAPSHOT, { ...DEFAULT_CONFIG, thresholdUnit: 'exalted', thresholdValue: 5, sharedUniquePolicy: 'any_chase' });
    const goldRing = balanced.playbookItems.find((i) => i.id === 'uniq-Gold Ring');
    expect(goldRing?.shown).toBe(true);
    expect(goldRing?.actionGroup).toBe('verify_unique');

    const strict = evaluateMarket(MOCK_SNAPSHOT, { ...DEFAULT_CONFIG, thresholdUnit: 'exalted', thresholdValue: 5, sharedUniquePolicy: 'hide_ambiguous' });
    const goldRingStrict = strict.playbookItems.find((i) => i.id === 'uniq-Gold Ring');
    expect(goldRingStrict?.shown).toBe(false);
  });

  it('detects live corrupted Vaal upside spreads', () => {
    const res = evaluateMarket(MOCK_SNAPSHOT, { ...DEFAULT_CONFIG, thresholdUnit: 'exalted', thresholdValue: 5 });
    const silk = res.playbookItems.find((i) => i.id === 'uniq-Silk Robe');
    expect(silk?.actionGroup).toBe('vaal_play');
    expect(silk?.vaalSpread?.gainEx).toBe(35);
  });

  it('evaluates Chance base policies and respects custom base overrides', () => {
    const strictEv = evaluateMarket(MOCK_SNAPSHOT, {
      ...DEFAULT_CONFIG,
      thresholdUnit: 'exalted',
      thresholdValue: 10,
      chancePolicy: 'strict_ev',
    });
    const heavyStrict = strictEv.playbookItems.find((i) => i.id === 'chance-Heavy Belt');
    // EV = 100000*0.0008 - 12 = 68 ex -> clears 10 ex!
    expect(heavyStrict?.shown).toBe(true);

    const customCraft = evaluateMarket(MOCK_SNAPSHOT, {
      ...DEFAULT_CONFIG,
      thresholdUnit: 'exalted',
      thresholdValue: 50,
      customBaseOverrides: { 'craft:Warmonger Bow': 80 },
    });
    expect(customCraft.playbookItems.find((i) => i.id === 'craft:Warmonger Bow')?.shown).toBe(true);
    expect(customCraft.playbookItems.find((i) => i.id === 'craft:Giant Maul')?.shown).toBe(false);
  });
});

describe('PS5 filter generator & validator', () => {
  it('generates a 100% console-safe filter with priority ordering and catch-all Hide', () => {
    const ev = evaluateMarket(MOCK_SNAPSHOT, DEFAULT_CONFIG);
    const filterText = generatePs5Filter(ev, DEFAULT_CONFIG);
    const validation = validatePs5Filter(filterText);

    expect(validation.valid).toBe(true);
    expect(validation.errors).toEqual([]);
    expect(validation.stats.hasCatchAllHide).toBe(true);
    expect(filterText).not.toContain('CustomAlertSound');
    expect(filterText).not.toContain('Import ');
    expect(filterText.indexOf('AlwaysShow True')).toBeLessThan(filterText.indexOf('Hide # Final catch-all'));
    expect(filterText).toContain('IsVaalUnique True');
    expect(filterText).toContain('StackSize >= 4');
    expect(filterText).toContain('WaystoneTier >= 15');
    expect(filterText).toContain('AreaLevel <= 78');
    expect(filterText).toContain('AreaLevel <= 66');
    expect(filterText).not.toContain('AreaLevel <= 79');
    expect(filterText).toContain('GemLevel >= 19');
  });

  it('auto-climbs Waystones through T1-T14 by AreaLevel and always shows T15+ in all zones', () => {
    const ev = evaluateMarket(MOCK_SNAPSHOT, DEFAULT_CONFIG);
    const filterText = generatePs5Filter(ev, DEFAULT_CONFIG);
    const validation = validatePs5Filter(filterText);
    expect(validation.valid).toBe(true);
    expect(validation.warnings).toEqual([]);

    // Parse all Waystone Show blocks and simulate PoE 2 first-match evaluation
    const blocks = filterText.split(/\n\n+/).filter((b) => b.includes('Class == "Waystones"'));
    const waystoneRules = blocks.map((b) => {
      const tierMatch = /WaystoneTier >= (\d+)/.exec(b);
      const areaMatch = /AreaLevel <= (\d+)/.exec(b);
      return {
        minTier: tierMatch ? Number(tierMatch[1]) : 1,
        maxArea: areaMatch ? Number(areaMatch[1]) : Infinity,
        isTopStyle: b.includes('SetFontSize 42'),
      };
    });

    const matchesWaystone = (areaLevel, waystoneTier) =>
      waystoneRules.find((r) => areaLevel <= r.maxArea && waystoneTier >= r.minTier) || null;

    // In T1 map (AreaLevel 65) and campaign (AreaLevel 64): T1, T2, T15 all show
    expect(matchesWaystone(64, 1)).toBeTruthy();
    expect(matchesWaystone(65, 1)).toBeTruthy();
    expect(matchesWaystone(65, 2)).toBeTruthy();
    expect(matchesWaystone(65, 15)?.isTopStyle).toBe(true);

    // In T10 map (AreaLevel 74): T8 hides, T9 (1 below), T10, T11, and T15 show
    expect(matchesWaystone(74, 8)).toBeNull();
    expect(matchesWaystone(74, 9)?.isTopStyle).toBe(false);
    expect(matchesWaystone(74, 10)?.isTopStyle).toBe(false);
    expect(matchesWaystone(74, 11)?.isTopStyle).toBe(false);
    expect(matchesWaystone(74, 15)?.isTopStyle).toBe(true);

    // In T14 map (AreaLevel 78): T12 hides, T13/T14 climb show, T15 shows top style
    expect(matchesWaystone(78, 12)).toBeNull();
    expect(matchesWaystone(78, 13)?.isTopStyle).toBe(false);
    expect(matchesWaystone(78, 14)?.isTopStyle).toBe(false);
    expect(matchesWaystone(78, 15)?.isTopStyle).toBe(true);

    // In T15 map (AreaLevel 79) and Irradiated/T16 (AreaLevel 82): T1-T14 hide, T15 & T16 ALWAYS show
    for (let t = 1; t <= 14; t++) {
      expect(matchesWaystone(79, t)).toBeNull();
      expect(matchesWaystone(82, t)).toBeNull();
    }
    expect(matchesWaystone(79, 15)?.isTopStyle).toBe(true);
    expect(matchesWaystone(79, 16)?.isTopStyle).toBe(true);
    expect(matchesWaystone(82, 15)?.isTopStyle).toBe(true);
    expect(matchesWaystone(82, 16)?.isTopStyle).toBe(true);

    // When minWaystoneTier is 1, only unconditional Tier 1+ rule is emitted (no AreaLevel climb rules)
    const allTierCfg = {
      ...DEFAULT_CONFIG,
      safetyOverrides: { ...DEFAULT_CONFIG.safetyOverrides, minWaystoneTier: 1 },
    };
    const allTierFilter = generatePs5Filter(evaluateMarket(MOCK_SNAPSHOT, allTierCfg), allTierCfg);
    expect(allTierFilter).toContain('WaystoneTier >= 1');
    expect(allTierFilter).not.toContain('Waystone Climb:');

    // When showWaystones is false, no Waystone rules are emitted
    const noWsCfg = {
      ...DEFAULT_CONFIG,
      safetyOverrides: { ...DEFAULT_CONFIG.safetyOverrides, showWaystones: false },
    };
    const noWsFilter = generatePs5Filter(evaluateMarket(MOCK_SNAPSHOT, noWsCfg), noWsCfg);
    expect(noWsFilter).not.toContain('Class == "Waystones"');
  });

  it('rejects console-incompatible directives and invalid ranges', () => {
    const bad = [
      'Import "other.filter"',
      'Show',
      '\tBaseType "Divine Orb"',
      '\tCustomAlertSound "voice.mp3" 100',
      '\tPlayAlertSound 99 500',
      '\tSetFontSize 60',
      '\tSetBackgroundColor 300 0 0 255',
    ].join('\n');
    const result = validatePs5Filter(bad);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(5);
  });
  it('chunks large BaseType lists under 900 chars for glitch-free mobile copy-paste', () => {
    const manyItems = Array.from({ length: 65 }, (_, idx) => ({
      id: `item-${idx}`,
      name: `Synthetic High Value Omen Number ${String(idx).padStart(2, '0')}`,
      category: 'Ritual',
      exaltedValue: 500,
      volumeExalted: 1000,
      sparkline: 0,
    }));
    const bigSnap = {
      ...MOCK_SNAPSHOT,
      exchangeItems: [...MOCK_SNAPSHOT.exchangeItems, ...manyItems],
    };
    const ev = evaluateMarket(bigSnap, DEFAULT_CONFIG);
    const filterText = generatePs5Filter(ev, DEFAULT_CONFIG);
    const validation = validatePs5Filter(filterText);

    expect(validation.valid).toBe(true);
    expect(validation.warnings).toEqual([]);
    expect(validation.stats.maxLineLength).toBeLessThanOrEqual(900);
    // Ensure every synthetic item is still included across the chunked blocks
    for (const item of manyItems) {
      expect(filterText).toContain(`"${item.name}"`);
    }
  });

  it('supports Always-Show pinned items like Breach and Simulacrum Splinters with optional Min Stack', () => {
    const snapWithSplinters = {
      ...MOCK_SNAPSHOT,
      exchangeItems: [
        ...MOCK_SNAPSHOT.exchangeItems,
        { id: 'breach-splinter', name: 'Breach Splinter', category: 'Breach', exaltedValue: 0.84, volumeExalted: 5000, sparkline: 0 },
        { id: 'sim-splinter', name: 'Simulacrum Splinter', category: 'Fragments', exaltedValue: 3.5, volumeExalted: 5000, sparkline: 1.2 },
      ],
    };

    const baseCfg = {
      ...DEFAULT_CONFIG,
      thresholdUnit: 'exalted',
      thresholdValue: 10,
      stackMathEnabled: false,
      customBaseOverrides: {},
    };
    const baseEv = evaluateMarket(snapWithSplinters, baseCfg);
    const baseFilter = generatePs5Filter(baseEv, baseCfg);
    expect(baseEv.playbookItems.find((i) => i.name === 'Breach Splinter')?.shown).toBe(false);
    expect(baseEv.playbookItems.find((i) => i.name === 'Simulacrum Splinter')?.shown).toBe(false);

    const pinnedCfg = {
      ...baseCfg,
      customBaseOverrides: {
        'pin:Breach Splinter': 1,
        'pin:Simulacrum Splinter': 3,
        'pin:Scroll of Wisdom': 1,
        'pin:Divine Orb': 1,
      },
    };
    const pinnedEv = evaluateMarket(snapWithSplinters, pinnedCfg);
    const pinnedFilter = generatePs5Filter(pinnedEv, pinnedCfg);
    const validation = validatePs5Filter(pinnedFilter);

    expect(validation.valid).toBe(true);
    expect(validation.warnings).toEqual([]);

    // Pinned sub-threshold items are shown in Playbook + Section 0850 before Catch-All Hide
    expect(pinnedEv.playbookItems.find((i) => i.name === 'Breach Splinter')?.shown).toBe(true);
    expect(pinnedEv.playbookItems.find((i) => i.name === 'Breach Splinter')?.isPinned).toBe(true);
    expect(pinnedEv.playbookItems.find((i) => i.name === 'Simulacrum Splinter')?.shown).toBe(true);
    expect(pinnedEv.playbookItems.find((i) => i.baseType === 'Scroll of Wisdom')?.shown).toBe(true);

    expect(pinnedFilter).toContain('# [[0850]] Custom Always-Show Pinned Items');
    expect(pinnedFilter).toContain('BaseType == "Breach Splinter" "Divine Orb" "Scroll of Wisdom"');
    expect(pinnedFilter).toContain('StackSize >= 3\n\tBaseType == "Simulacrum Splinter"');
    // Section 0800 (Jackpot Divine Orb) must still appear before Section 0850 so Jackpot styling wins
    expect(pinnedFilter.indexOf('# [[0800]]')).toBeLessThan(pinnedFilter.indexOf('# [[0850]]'));
    expect(pinnedFilter.indexOf('# [[0850]]')).toBeLessThan(pinnedFilter.indexOf('# [[9900]]'));

    // Sync tracker detects newly pinned items as update_recommended
    const baseline = createSyncBaseline(baseEv, baseFilter, 'copy');
    const syncStatus = computeSyncStatus(pinnedEv, pinnedFilter, baseline);
    expect(syncStatus.state).toBe('update_recommended');
    expect(syncStatus.entered.some((i) => i.name === 'Breach Splinter')).toBe(true);
  });
});

describe('market diff & PS5 sync drift tracker', () => {
  it('detects items crossing above or below cutoff between snapshots', () => {
    const prev = {
      ...MOCK_SNAPSHOT,
      exchangeItems: MOCK_SNAPSHOT.exchangeItems.map((i) =>
        i.name === 'Orb of Chance' ? { ...i, exaltedValue: 3 } : i
      ),
    };
    const diff = computeMarketDiff(MOCK_SNAPSHOT, prev, { ...DEFAULT_CONFIG, thresholdUnit: 'exalted', thresholdValue: 10, stackMathEnabled: false });
    expect(diff.hasBaseline).toBe(true);
    expect(diff.promoted.some((p) => p.name === 'Orb of Chance')).toBe(true);
  });

  it('hashes filter rules ignoring timestamp comments and detects PS5 sync drift', () => {
    const cfg = { ...DEFAULT_CONFIG, thresholdUnit: 'exalted', thresholdValue: 10, stackMathEnabled: false };
    const ev1 = evaluateMarket(MOCK_SNAPSHOT, cfg);
    const f1 = generatePs5Filter(ev1, cfg);
    const f1LaterTimestamp = f1.replace(/# Generated: .+/, '# Generated: 2099-01-01T00:00:00.000Z');
    expect(hashFilterRules(f1)).toBe(hashFilterRules(f1LaterTimestamp));

    expect(computeSyncStatus(ev1, f1, null).state).toBe('never_synced');

    const baseline = createSyncBaseline(ev1, f1, 'copy');
    const sameStatus = computeSyncStatus(ev1, f1LaterTimestamp, baseline);
    expect(sameStatus.state).toBe('up_to_date');
    expect(sameStatus.entered).toEqual([]);
    expect(sameStatus.exited).toEqual([]);

    // Now push Orb of Alchemy above the 10 ex cutoff -> should recommend PS5 sync
    const shiftedSnap = {
      ...MOCK_SNAPSHOT,
      exchangeItems: MOCK_SNAPSHOT.exchangeItems.map((i) =>
        i.name === 'Orb of Alchemy' ? { ...i, exaltedValue: 18 } : i
      ),
    };
    const ev2 = evaluateMarket(shiftedSnap, cfg);
    const f2 = generatePs5Filter(ev2, cfg);
    const shiftedStatus = computeSyncStatus(ev2, f2, baseline);
    expect(shiftedStatus.state).toBe('update_recommended');
    expect(shiftedStatus.entered.some((i) => i.name === 'Orb of Alchemy')).toBe(true);
  });

  it('normalizes pathofexile.com filter URLs and bare codes safely', () => {
    expect(normalizePoeFilterEditUrl('')).toMatchObject({
      url: 'https://www.pathofexile.com/account/view-profile/item-filters',
      isDirectEdit: false,
      valid: true,
    });
    expect(normalizePoeFilterEditUrl('82AA3yTE')).toMatchObject({
      url: 'https://www.pathofexile.com/item-filter/82AA3yTE/edit',
      isDirectEdit: true,
      valid: true,
      filterCode: '82AA3yTE',
    });
    expect(normalizePoeFilterEditUrl('https://www.pathofexile.com/item-filter/82AA3yTE')).toMatchObject({
      url: 'https://www.pathofexile.com/item-filter/82AA3yTE/edit',
      isDirectEdit: true,
      valid: true,
    });
    expect(normalizePoeFilterEditUrl('pathofexile.com/item-filter/82AA3yTE/edit')).toMatchObject({
      url: 'https://www.pathofexile.com/item-filter/82AA3yTE/edit',
      isDirectEdit: true,
      valid: true,
    });
    expect(normalizePoeFilterEditUrl('javascript:alert(1)').valid).toBe(false);
    expect(normalizePoeFilterEditUrl('https://evil.example.com/item-filter/82AA3yTE').valid).toBe(false);
  });
});
