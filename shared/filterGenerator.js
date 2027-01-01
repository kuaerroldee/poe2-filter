import {
  ONE_HAND_AND_ARMOUR_CLASSES,
  POE2_VERSION,
  TWO_HAND_AND_BODY_CLASSES,
  VISUAL_PRESETS,
} from './catalog.js';

function q(str) {
  return `"${String(str).replace(/"/g, '')}"`;
}

function sanitizeComment(str) {
  return String(str || '')
    .replace(/[—–]/g, '-')
    .replace(/≈/g, '~')
    .replace(/→/g, '->')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
}

function qList(arr) {
  return [...new Set(arr)].sort((a, b) => a.localeCompare(b)).map(q).join(' ');
}

function chunkItems(arr, maxItems = 24, maxChars = 860) {
  const sorted = [...new Set(arr)].filter(Boolean).sort((a, b) => a.localeCompare(b));
  if (sorted.length === 0) return [];
  const chunks = [];
  let current = [];
  let currentLen = 14; // "\tBaseType == "

  for (const item of sorted) {
    const quoted = q(item);
    const addedLen = quoted.length + (current.length > 0 ? 1 : 0);
    if (current.length > 0 && (current.length >= maxItems || currentLen + addedLen > maxChars)) {
      chunks.push(current);
      current = [item];
      currentLen = 14 + quoted.length;
    } else {
      current.push(item);
      currentLen += addedLen;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function styleBlock(preset) {
  const lines = [
    `\tSetFontSize ${preset.fontSize}`,
    `\tSetTextColor ${preset.text.join(' ')}`,
    `\tSetBorderColor ${preset.border.join(' ')}`,
    `\tSetBackgroundColor ${preset.bg.join(' ')}`,
  ];
  if (preset.soundId !== null && preset.soundId !== undefined) {
    lines.push(`\tPlayAlertSound ${preset.soundId} ${preset.soundVol}`);
  }
  if (preset.beam) {
    lines.push(`\tPlayEffect ${preset.beam}${preset.beamTemp ? ' Temp' : ''}`);
  }
  if (preset.iconSize !== null && preset.iconColor && preset.iconShape) {
    lines.push(`\tMinimapIcon ${preset.iconSize} ${preset.iconColor} ${preset.iconShape}`);
  }
  return lines;
}

function rule(comment, conditions, preset) {
  return [
    `Show # ${sanitizeComment(comment)}`,
    ...conditions.map((c) => `\t${c}`),
    ...styleBlock(preset),
    '',
  ].join('\n');
}

function emitBaseTypeRules(sections, commentBase, extraConditions, items, preset) {
  const chunks = chunkItems(items);
  chunks.forEach((chunk, idx) => {
    const label = chunks.length > 1 ? `${commentBase} (${idx + 1}/${chunks.length})` : commentBase;
    sections.push(
      rule(
        label,
        [...extraConditions, `BaseType == ${chunk.map(q).join(' ')}`],
        preset
      )
    );
  });
}

export function generatePs5Filter(evaluation, config = {}) {
  const { league, thresholdLabel, filterBuckets, safety, rates } = evaluation;
  const generatedAt = new Date().toISOString();
  const filterName = sanitizeComment(config.name || 'Wraeclast Profit Ledger (PS5)');

  const sections = [];
  sections.push(
    [
      `# ==============================================================================`,
      `# ${filterName}`,
      `# Game: Path of Exile 2 - ${POE2_VERSION}`,
      `# League: ${sanitizeComment(league)}`,
      `# Minimum Cutoff: ${sanitizeComment(thresholdLabel)} (~${evaluation.cutoffExalted.toFixed(1)} ex | 1 div ~ ${(rates.exaltedPerDivine || 300).toFixed(0)} ex | 1 c ~ ${(rates.exaltedPerChaos || 15).toFixed(1)} ex)`,
      `# Generated: ${generatedAt}`,
      `# Platform: PS5 / Console-Safe (Single self-contained file, chunked lines, built-in sounds only)`,
      `# ==============================================================================`,
      `# COLOR LEGEND (TV-Readable):`,
      `#   Gold / Red (Star/Circle)     = Raw Sell (Jackpot -> Cutoff)`,
      `#   Purple (Star + Beam)         = Chance Base (Normal white base -> Orb of Chance)`,
      `#   Cyan (Diamond + Beam)        = Craft / Exceptional Base (Keep uncorrupted)`,
      `#   Crimson/Pink (Cross + Beam)  = Vaal / Corruption Upside Play`,
      `#   Orange (Moon + Beam)         = Verify Multi-Unique (Shared BaseType)`,
      `#   Green / Grey (Square/Tri)    = Mapping & Safety (Waystones, Tablets, Gold, Gems)`,
      `# ==============================================================================`,
      '',
    ].join('\n')
  );

  // 1. AlwaysShow / Quest & Progression Safety (Top Priority)
  sections.push('# [[0100]] Quest, Progression & Mirror Safety');
  sections.push(
    rule(
      'AlwaysShow quest and progression items',
      ['AlwaysShow True'],
      VISUAL_PRESETS.safety_map
    )
  );
  sections.push(
    rule(
      'Always protect Quest Items and Instance Local Items',
      ['Class == "Quest Items" "Instance Local Items"'],
      VISUAL_PRESETS.safety_map
    )
  );
  sections.push(
    rule(
      'Hard safety net: Mirror & Divine Orbs',
      ['Class == "Stackable Currency"', 'BaseType == "Mirror of Kalandra" "Divine Orb" "Hinekora\'s Lock"'],
      VISUAL_PRESETS.jackpot
    )
  );

  // 2. Exceptional & Chance Bases (Above normal hide rules)
  if (safety.showExceptional) {
    sections.push('# [[0200]] Exceptional Items (Over-Quality & Extra Sockets)');
    if (filterBuckets.chanceBases.length > 0) {
      emitBaseTypeRules(
        sections,
        'Exceptional Chance Base (JACKPOT)',
        ['Corrupted False', `Quality >= ${safety.minExceptionalQuality}`, 'Rarity Normal'],
        filterBuckets.chanceBases.map((b) => b.baseType),
        VISUAL_PRESETS.craft_high
      );
    }
    sections.push(
      rule(
        'Exceptional 3+ Socket Body / 2H Crafting Base',
        [
          'Corrupted False',
          'Sockets >= 3',
          'Rarity Normal Magic Rare',
          `Class == ${qList(TWO_HAND_AND_BODY_CLASSES)}`,
        ],
        VISUAL_PRESETS.craft_high
      )
    );
    sections.push(
      rule(
        'Exceptional 2+ Socket 1H / Armour / Focus Base',
        [
          'Corrupted False',
          'Sockets >= 2',
          'Rarity Normal Magic Rare',
          `Class == ${qList(ONE_HAND_AND_ARMOUR_CLASSES)}`,
        ],
        VISUAL_PRESETS.craft_high
      )
    );
    sections.push(
      rule(
        `Exceptional Over-Quality (${safety.minExceptionalQuality}%+)`,
        [
          'Corrupted False',
          `Quality >= ${safety.minExceptionalQuality}`,
          'Rarity Normal Magic Rare',
        ],
        VISUAL_PRESETS.craft_std
      )
    );
  }

  // 3. Orb of Chance Bases
  if (filterBuckets.chanceBases.length > 0) {
    sections.push('# [[0300]] Orb of Chance Bases (Normal White Only)');
    emitBaseTypeRules(
      sections,
      'Chance Bases (Purple Star)',
      ['Rarity Normal', 'Corrupted False'],
      filterBuckets.chanceBases.map((b) => b.baseType),
      VISUAL_PRESETS.chance
    );
  }

  // 4. Vaal / Corruption Special Plays
  if (safety.showVaalTargets) {
    sections.push('# [[0400]] Vaal & Twice-Corrupted Plays');
    sections.push(
      rule(
        'Vaal Unique Special Drops',
        ['IsVaalUnique True', 'Rarity Unique'],
        VISUAL_PRESETS.vaal
      )
    );
    sections.push(
      rule(
        'Twice Corrupted Drops',
        ['TwiceCorrupted True'],
        VISUAL_PRESETS.vaal
      )
    );
    if (filterBuckets.vaalUniqueBases.length > 0) {
      emitBaseTypeRules(
        sections,
        'Uniques with Live Corrupted Vaal Upside',
        ['Rarity Unique'],
        filterBuckets.vaalUniqueBases.map((u) => u.baseType),
        VISUAL_PRESETS.vaal
      );
    }
  }

  // 5. High-ilvl Meta Crafting Bases
  if (filterBuckets.craftingBases.length > 0) {
    sections.push('# [[0500]] Curated Endgame Crafting Bases (ilvl 81/82+)');
    const sTier = filterBuckets.craftingBases.filter((b) => b.tier === 'craft_high');
    const aTier = filterBuckets.craftingBases.filter((b) => b.tier !== 'craft_high');
    for (const [label, list, preset] of [
      ['S-Tier Crafting Base', sTier, VISUAL_PRESETS.craft_high],
      ['A/B-Tier Crafting Base', aTier, VISUAL_PRESETS.craft_std],
    ]) {
      // Group by minIlvl so each block has an exact ItemLevel condition
      const byIlvl = new Map();
      for (const b of list) {
        if (!byIlvl.has(b.minIlvl)) byIlvl.set(b.minIlvl, []);
        byIlvl.get(b.minIlvl).push(b.baseType);
      }
      for (const [ilvl, bases] of byIlvl.entries()) {
        emitBaseTypeRules(
          sections,
          `${label} (ilvl ${ilvl}+)`,
          ['Rarity Normal', 'Corrupted False', 'Mirrored False', `ItemLevel >= ${ilvl}`],
          bases,
          preset
        );
      }
    }
  }

  // 6. Multi-Unique Shared Bases (Orange Moon)
  if (filterBuckets.uniqueMultiVerify.length > 0) {
    sections.push('# [[0600]] Shared-Base Unique Jackpots (Verify Outcome!)');
    emitBaseTypeRules(
      sections,
      'Multi-Unique Shared Bases',
      ['Rarity Unique'],
      filterBuckets.uniqueMultiVerify.map((u) => u.baseType),
      VISUAL_PRESETS.verify_unique
    );
  }

  // 7. Single-Base Priced Uniques
  sections.push('# [[0700]] Priced Single-Base Uniques (Raw Sell)');
  for (const tierKey of ['jackpot', 'high', 'mid', 'cutoff']) {
    const list = filterBuckets.uniqueSingleByTier[tierKey];
    if (list.length > 0) {
      emitBaseTypeRules(
        sections,
        `Uniques - ${tierKey.toUpperCase()}`,
        ['Rarity Unique'],
        list,
        VISUAL_PRESETS[tierKey]
      );
    }
  }

  // 8. Exchange Items (Currency, Omens, Essences, Runes, Soul Cores, Catalysts, Fragments, Lineage Gems)
  sections.push('# [[0800]] Live-Priced Exchange Items (Raw Sell)');
  for (const tierKey of ['jackpot', 'high', 'mid', 'cutoff']) {
    const list = filterBuckets.rawExchangeByTier[tierKey];
    if (list.length > 0) {
      emitBaseTypeRules(
        sections,
        `Exchange - ${tierKey.toUpperCase()}`,
        [],
        list,
        VISUAL_PRESETS[tierKey]
      );
    }
  }

  // 8b. Custom Always-Show Pinned Items (User Overrides: Breach/Simulacrum Splinters, custom bases, etc.)
  const pinnedList = Array.isArray(filterBuckets.pinnedItems) ? filterBuckets.pinnedItems : [];
  if (pinnedList.length > 0) {
    sections.push('# [[0850]] Custom Always-Show Pinned Items');
    const alwaysSingle = pinnedList.filter((p) => (p.minStack || 1) <= 1).map((p) => p.baseType);
    if (alwaysSingle.length > 0) {
      emitBaseTypeRules(
        sections,
        'Custom Always-Show Items',
        [],
        alwaysSingle,
        VISUAL_PRESETS.pinned
      );
    }
    const pinnedByStack = new Map();
    for (const p of pinnedList) {
      if ((p.minStack || 1) > 1) {
        if (!pinnedByStack.has(p.minStack)) pinnedByStack.set(p.minStack, []);
        pinnedByStack.get(p.minStack).push(p.baseType);
      }
    }
    for (const minStack of [...pinnedByStack.keys()].sort((a, b) => a - b)) {
      emitBaseTypeRules(
        sections,
        `Custom Always-Show Stack >= ${minStack}`,
        [`StackSize >= ${minStack}`],
        pinnedByStack.get(minStack),
        VISUAL_PRESETS.pinned
      );
    }
  }

  // 9. Smart StackSize Rules (Cheaper items whose bulk stack clears threshold)
  if (filterBuckets.stackExchangeRules.length > 0) {
    sections.push('# [[0900]] Bulk Currency Stacks Crossing Threshold');
    const byStack = new Map();
    for (const s of filterBuckets.stackExchangeRules) {
      if (!byStack.has(s.minStack)) byStack.set(s.minStack, []);
      byStack.get(s.minStack).push(s.name);
    }
    const sortedStacks = [...byStack.keys()].sort((a, b) => a - b);
    for (const minStack of sortedStacks) {
      emitBaseTypeRules(
        sections,
        `Bulk stack >= ${minStack} clears cutoff`,
        [`StackSize >= ${minStack}`],
        byStack.get(minStack),
        VISUAL_PRESETS.cutoff
      );
    }
  }

  // 10. Mapping & Endgame Safety Rules
  sections.push('# [[1000]] Mapping, Gold & Gem Safety');
  if (safety.showHighUncutGems) {
    sections.push(
      rule(
        `High-Level Uncut Gems (Lv ${safety.minUncutGemLevel}+)`,
        [
          `GemLevel >= ${safety.minUncutGemLevel}`,
          'BaseType "Uncut Skill Gem" "Uncut Spirit Gem" "Uncut Support Gem"',
        ],
        VISUAL_PRESETS.safety_gem
      )
    );
  }
  for (const tierKey of ['jackpot', 'high', 'mid', 'cutoff']) {
    const list = filterBuckets.tabletByTier[tierKey];
    if (list.length > 0) {
      emitBaseTypeRules(
        sections,
        `High-Value Precursor Tablets - ${tierKey.toUpperCase()}`,
        ['Class == "Tablet"'],
        list,
        VISUAL_PRESETS[tierKey]
      );
    }
  }
  if (safety.showTablets) {
    sections.push(
      rule(
        'Precursor Tablets (Safety Override)',
        ['Class == "Tablet"'],
        VISUAL_PRESETS.safety_map
      )
    );
  }
  if (safety.showWaystones) {
    const alwaysTier = Math.max(1, Math.min(16, Number(safety.minWaystoneTier) || 15));
    sections.push(
      rule(
        `Waystones Tier ${alwaysTier}+ (Always Show)`,
        ['Class == "Waystones"', `WaystoneTier >= ${alwaysTier}`],
        VISUAL_PRESETS.waystone_top
      )
    );

    // Smart progression rules: while climbing toward Tier 15 (AreaLevel 65 = T1 .. 78 = T14),
    // automatically show current-tier, upgrade-tier, and 1-tier-below Waystones (for 3-to-1 reforging),
    // then hide lower tiers once you outlevel them (T1-T14 auto-hide in T15+ maps at AreaLevel 79+).
    if (alwaysTier > 1) {
      const maxProgArea = 64 + alwaysTier - 1;
      const byMaxArea = new Map();
      for (let tier = alwaysTier - 1; tier >= 1; tier--) {
        const maxArea = Math.min(64 + tier + 1, maxProgArea);
        byMaxArea.set(maxArea, tier);
      }
      const progressionSteps = [...byMaxArea.entries()].sort((a, b) => b[0] - a[0]);
      for (const [maxArea, minTier] of progressionSteps) {
        const mapTierLabel = maxArea - 64;
        sections.push(
          rule(
            `Waystone Climb: Tier ${minTier}+ (in maps up to T${mapTierLabel}, AreaLevel <= ${maxArea})`,
            ['Class == "Waystones"', `AreaLevel <= ${maxArea}`, `WaystoneTier >= ${minTier}`],
            VISUAL_PRESETS.safety_map
          )
        );
      }
    }
  }
  if (safety.showGold) {
    sections.push(
      rule(
        `Large Gold Piles (${safety.minGoldStack}+)`,
        ['BaseType == "Gold"', `StackSize >= ${safety.minGoldStack}`],
        VISUAL_PRESETS.safety_gold
      )
    );
  }

  // 11. Catch-All Hiders (Strict Endgame Profit Mode)
  sections.push('# [[9900]] Strict Endgame Catch-All Hide');
  sections.push(
    [
      'Hide # Hide everything below your currency threshold',
      '\tRarity <= Unique',
      '\tSetFontSize 18',
      '',
    ].join('\n')
  );
  sections.push(
    [
      'Hide # Final catch-all for unmatched low-value drops',
      '\tSetFontSize 18',
      '',
    ].join('\n')
  );

  return sections.join('\n').trim() + '\n';
}
