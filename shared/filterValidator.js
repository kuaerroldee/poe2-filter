const ALLOWED_COLORS = new Set([
  'Red', 'Green', 'Blue', 'Brown', 'White', 'Yellow', 'Cyan', 'Grey', 'Orange', 'Pink', 'Purple',
]);

const ALLOWED_SHAPES = new Set([
  'Circle', 'Diamond', 'Hexagon', 'Square', 'Star', 'Triangle', 'Cross', 'Moon', 'Raindrop', 'Kite', 'Pentagon', 'UpsideDownHouse',
]);

const CONSOLE_FORBIDDEN = new Set([
  'CustomAlertSound',
  'CustomAlertSoundOptional',
  'Import',
  'Minimal',
]);

const KNOWN_COMMANDS = new Set([
  'Show', 'Hide', 'Continue', 'Import', 'Minimal',
  'AlternateQuality', 'AlwaysShow', 'AnyEnchantment', 'AreaLevel',
  'BaseArmour', 'BaseDefencePercentile', 'BaseEnergyShield', 'BaseEvasion', 'BaseType', 'BaseWard',
  'Class', 'Corrupted', 'CorruptedMods', 'DropLevel', 'Exceptional',
  'FracturedItem', 'GemLevel', 'HasEnchantment', 'HasExplicitMod', 'HasImplicitMod',
  'HasVaalUniqueMod', 'Height', 'Identified', 'Imbued', 'IsVaalUnique',
  'ItemLevel', 'LinkedSockets', 'MapTier', 'Mirrored', 'Quality', 'Rarity',
  'SocketGroup', 'Sockets', 'StackSize', 'TwiceCorrupted', 'UnidentifiedItemTier',
  'Vestigial', 'WaystoneTier', 'Width',
  'PlayAlertSound', 'PlayAlertSoundPositional', 'CustomAlertSound', 'CustomAlertSoundOptional',
  'DisableDropSound', 'EnableDropSound', 'DisableDropSoundIfAlertSound', 'EnableDropSoundIfAlertSound',
  'MinimapIcon', 'PlayEffect', 'SetBackgroundColor', 'SetBorderColor', 'SetFontSize', 'SetTextColor',
]);

function checkRgba(lineNo, cmd, tokens, errors) {
  if (tokens.length < 3 || tokens.length > 4) {
    errors.push({ line: lineNo, message: `${cmd} expects 3 or 4 numeric RGBA values (0–255).` });
    return;
  }
  for (const t of tokens) {
    const n = Number(t);
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      errors.push({ line: lineNo, message: `${cmd} channel "${t}" must be an integer between 0 and 255.` });
    }
  }
}

export function validatePs5Filter(text) {
  const errors = [];
  const warnings = [];
  const lines = String(text || '').split(/\r?\n/);

  let showBlocks = 0;
  let hideBlocks = 0;
  let inBlock = false;
  let hasCatchAllHide = false;
  let lastBlockHasConditions = false;
  let currentBlockIsHide = false;
  let maxLineLength = 0;

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const raw = lines[i];
    if (raw.length > maxLineLength) maxLineLength = raw.length;
    if (raw.length > 1500) {
      warnings.push({
        line: lineNo,
        message: `Long rule line (${raw.length} chars) may wrap or clip during copy-paste.`,
      });
    }
    const hashIdx = raw.indexOf('#');
    const clean = (hashIdx >= 0 ? raw.slice(0, hashIdx) : raw).trim();
    if (!clean) continue;

    // Check unbalanced quotes
    const quoteCount = (clean.match(/"/g) || []).length;
    if (quoteCount % 2 !== 0) {
      errors.push({ line: lineNo, message: 'Unbalanced quotation mark in rule line.' });
      continue;
    }

    const tokens = clean.match(/"[^"]*"|\S+/g) || [];
    if (tokens.length === 0) continue;
    const cmd = tokens[0];
    const args = tokens.slice(1);

    if (CONSOLE_FORBIDDEN.has(cmd)) {
      errors.push({
        line: lineNo,
        message: `"${cmd}" is not supported on PS5 online filters. Remove it before uploading.`,
      });
      continue;
    }

    if (!KNOWN_COMMANDS.has(cmd)) {
      warnings.push({ line: lineNo, message: `Unrecognized directive "${cmd}" — verify PoE 2 1.0 compatibility.` });
    }

    if (cmd === 'Show' || cmd === 'Hide') {
      if (inBlock && currentBlockIsHide && !lastBlockHasConditions) {
        hasCatchAllHide = true;
      }
      inBlock = true;
      currentBlockIsHide = cmd === 'Hide';
      lastBlockHasConditions = false;
      if (cmd === 'Show') showBlocks++;
      else hideBlocks++;
      continue;
    }

    if (!inBlock) {
      errors.push({ line: lineNo, message: `"${cmd}" appeared outside a Show or Hide block.` });
      continue;
    }

    if (cmd === 'SetTextColor' || cmd === 'SetBorderColor' || cmd === 'SetBackgroundColor') {
      checkRgba(lineNo, cmd, args, errors);
    } else if (cmd === 'SetFontSize') {
      const sz = Number(args[0]);
      if (args.length !== 1 || !Number.isInteger(sz) || sz < 1 || sz > 45) {
        errors.push({ line: lineNo, message: `SetFontSize "${args[0]}" must be an integer between 1 and 45.` });
      } else if (sz >= 1 && sz < 28 && !currentBlockIsHide) {
        warnings.push({ line: lineNo, message: `Small TV font size (${sz}) may be hard to read from a couch on PS5.` });
      }
    } else if (cmd === 'PlayAlertSound' || cmd === 'PlayAlertSoundPositional') {
      if (args[0] === 'None') continue;
      const id = Number(args[0]);
      const vol = args[1] !== undefined ? Number(args[1]) : 50;
      if (!Number.isInteger(id) || id < 1 || id > 16) {
        errors.push({ line: lineNo, message: `${cmd} ID "${args[0]}" must be 1–16 or None.` });
      }
      if (Number.isNaN(vol) || vol < 0 || vol > 300) {
        errors.push({ line: lineNo, message: `${cmd} volume "${args[1]}" must be between 0 and 300.` });
      }
    } else if (cmd === 'PlayEffect') {
      if (args[0] === 'None') continue;
      if (!ALLOWED_COLORS.has(args[0])) {
        errors.push({ line: lineNo, message: `Invalid PlayEffect color "${args[0]}".` });
      }
      if (args[1] && args[1] !== 'Temp') {
        errors.push({ line: lineNo, message: `Invalid PlayEffect modifier "${args[1]}" (expected Temp).` });
      }
    } else if (cmd === 'MinimapIcon') {
      if (args[0] === '-1') continue;
      const sz = Number(args[0]);
      if (!Number.isInteger(sz) || sz < 0 || sz > 2) {
        errors.push({ line: lineNo, message: `MinimapIcon size "${args[0]}" must be 0, 1, 2, or -1.` });
      }
      if (!ALLOWED_COLORS.has(args[1])) {
        errors.push({ line: lineNo, message: `Invalid MinimapIcon color "${args[1]}".` });
      }
      if (!ALLOWED_SHAPES.has(args[2])) {
        errors.push({ line: lineNo, message: `Invalid MinimapIcon shape "${args[2]}".` });
      }
    } else if (
      !['Continue', 'DisableDropSound', 'EnableDropSound', 'DisableDropSoundIfAlertSound', 'EnableDropSoundIfAlertSound'].includes(cmd)
    ) {
      lastBlockHasConditions = true;
    }
  }

  if (inBlock && currentBlockIsHide && !lastBlockHasConditions) {
    hasCatchAllHide = true;
  }

  if (showBlocks === 0) {
    errors.push({ line: 1, message: 'Filter contains zero Show blocks.' });
  }
  if (!hasCatchAllHide) {
    warnings.push({ line: lines.length, message: 'No unconditional final Hide block found — unmatched drops may clutter your screen.' });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats: {
      lineCount: lines.length,
      byteSize: new TextEncoder().encode(String(text || '')).length,
      maxLineLength,
      showBlocks,
      hideBlocks,
      hasCatchAllHide,
    },
  };
}
