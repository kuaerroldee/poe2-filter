import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../shared/catalog.js';
import { evaluateMarket, thresholdToExalted } from '../shared/evaluator.js';
import { generatePs5Filter } from '../shared/filterGenerator.js';
import { validatePs5Filter } from '../shared/filterValidator.js';
import { computeMarketDiff } from '../shared/marketDiff.js';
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
    expect(filterText).toContain('WaystoneTier >= 14');
    expect(filterText).toContain('GemLevel >= 19');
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
});

describe('market diff', () => {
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
});
