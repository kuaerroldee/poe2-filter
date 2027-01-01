import { useMemo, useState } from 'react';
import { Save, RotateCcw, Pin, Plus, X, Check } from 'lucide-react';
import {
  CRAFTING_BASE_CATALOG,
  CHANCE_BASE_CATALOG,
  QUICK_PIN_SUGGESTIONS,
  VISUAL_PRESETS,
} from '../../shared/catalog.js';
import { formatPriceCompact } from '../../shared/evaluator.js';
import type { FilterConfig, LeagueInfo } from '../types';
import { GroundLabelPreview } from './GroundLabelPreview';

interface KnownItemOption {
  name: string;
  exaltedValue: number;
  category: string;
}

interface Props {
  config: FilterConfig;
  leagues: LeagueInfo[];
  shownCount: number;
  hiddenCount: number;
  cutoffExalted: number;
  byActionGroup: Record<string, number>;
  knownItems: KnownItemOption[];
  rates: { exaltedPerDivine: number; exaltedPerChaos: number };
  savedConfigs: FilterConfig[];
  saving: boolean;
  onChange: (next: FilterConfig) => void;
  onTogglePin: (baseType: string, minStack?: number) => void;
  onSavePreset: () => void;
  onLoadPreset: (cfg: FilterConfig) => void;
}

export function SimulatorTab({
  config,
  leagues,
  shownCount,
  hiddenCount,
  cutoffExalted,
  byActionGroup,
  knownItems,
  rates,
  savedConfigs,
  saving,
  onChange,
  onTogglePin,
  onSavePreset,
  onLoadPreset,
}: Props) {
  const [pinInput, setPinInput] = useState('');
  const [pinMinStack, setPinMinStack] = useState(1);

  const knownByLower = useMemo(() => {
    const map = new Map<string, KnownItemOption>();
    for (const item of knownItems) {
      map.set(item.name.toLowerCase(), item);
    }
    return map;
  }, [knownItems]);

  const pinnedEntries = useMemo(() => {
    const out: { key: string; baseType: string; minStack: number; exaltedValue: number }[] = [];
    for (const [k, v] of Object.entries(config.customBaseOverrides || {})) {
      if (!k.startsWith('pin:')) continue;
      const baseType = k.slice(4).trim();
      if (!baseType) continue;
      const known = knownByLower.get(baseType.toLowerCase());
      out.push({
        key: k,
        baseType,
        minStack: Math.max(1, Math.min(100, Math.floor(Number(v) || 1))),
        exaltedValue: known?.exaltedValue || 0,
      });
    }
    return out.sort((a, b) => a.baseType.localeCompare(b.baseType));
  }, [config.customBaseOverrides, knownByLower]);

  const pinnedLowerSet = useMemo(
    () => new Set(pinnedEntries.map((p) => p.baseType.toLowerCase())),
    [pinnedEntries]
  );

  const baseOverrideCount = useMemo(
    () => Object.keys(config.customBaseOverrides || {}).filter((k) => !k.startsWith('pin:')).length,
    [config.customBaseOverrides]
  );

  const updateSafety = (patch: Partial<FilterConfig['safetyOverrides']>) => {
    onChange({
      ...config,
      safetyOverrides: { ...config.safetyOverrides, ...patch },
    });
  };

  const setBaseOverride = (key: string, val: string) => {
    const next = { ...config.customBaseOverrides };
    if (val === '') {
      delete next[key];
    } else {
      const n = Number(val);
      if (Number.isFinite(n) && n >= 0 && n <= 100000) {
        next[key] = n;
      }
    }
    onChange({ ...config, customBaseOverrides: next });
  };

  const resetBaseEstimatesOnly = () => {
    const next: Record<string, number> = {};
    for (const [k, v] of Object.entries(config.customBaseOverrides || {})) {
      if (k.startsWith('pin:')) next[k] = v;
    }
    onChange({ ...config, customBaseOverrides: next });
  };

  const handleAddCustomPin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinInput.replace(/"/g, '').trim();
    if (!cleaned) return;
    // Canonicalize casing if it matches a known PoE 2 item name
    const canonical = knownByLower.get(cleaned.toLowerCase())?.name || cleaned;
    onTogglePin(canonical, pinMinStack);
    setPinInput('');
    setPinMinStack(1);
  };

  const presets: { label: string; unit: FilterConfig['thresholdUnit']; value: number }[] = [
    { label: '1 ex', unit: 'exalted', value: 1 },
    { label: '5 ex', unit: 'exalted', value: 5 },
    { label: '1 c', unit: 'chaos', value: 1 },
    { label: '0.1 div', unit: 'divine', value: 0.1 },
    { label: '0.5 div', unit: 'divine', value: 0.5 },
    { label: '1 div', unit: 'divine', value: 1 },
  ];

  return (
    <div className="panel-inner">
      <section className="surface">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBlockEnd: '0.75rem' }}>
          <div>
            <h2 className="surface-title" style={{ marginBottom: '0.15rem' }}>Threshold &amp; Live Simulator</h2>
            <p className="surface-desc" style={{ margin: 0 }}>
              Set your minimum pickup value in Exalted, Chaos, or Divine Orbs. Every tier and ground label updates instantly.
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={onSavePreset} disabled={saving}>
            <Save size={15} aria-hidden="true" />
            {saving ? 'Saving…' : 'Save Preset'}
          </button>
        </div>

        <div className="kpi-grid" style={{ marginBlockEnd: '1rem' }}>
          <div className="kpi-box">
            <div className="kpi-val">{shownCount}</div>
            <div className="kpi-lbl">Shown Rules</div>
          </div>
          <div className="kpi-box">
            <div className="kpi-val">{hiddenCount}</div>
            <div className="kpi-lbl">Hidden Below Cutoff</div>
          </div>
          <div className="kpi-box">
            <div className="kpi-val">{cutoffExalted.toFixed(cutoffExalted >= 10 ? 0 : 1)} ex</div>
            <div className="kpi-lbl">Active Floor</div>
          </div>
          <div className="kpi-box">
            <div className="kpi-val">{byActionGroup.chance_base || 0}</div>
            <div className="kpi-lbl">Chance Bases</div>
          </div>
          <div className="kpi-box">
            <div className="kpi-val">{byActionGroup.craft_base || 0}</div>
            <div className="kpi-lbl">Craft / Exceptional</div>
          </div>
        </div>

        <div className="controls-grid">
          <div className="field">
            <label htmlFor="cfg-name" className="field-label">Preset Name</label>
            <input
              id="cfg-name"
              type="text"
              maxLength={80}
              className="text-input"
              value={config.name}
              onChange={(e) => onChange({ ...config, name: e.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor="cfg-league" className="field-label">League Economy</label>
            <select
              id="cfg-league"
              className="select-input"
              value={config.league}
              onChange={(e) => onChange({ ...config, league: e.target.value })}
            >
              {leagues.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="cfg-cutoff" className="field-label">Minimum Value Cutoff</label>
            <div style={{ display: 'flex', gap: '0.45rem' }}>
              <input
                id="cfg-cutoff"
                type="number"
                min={0.01}
                max={10000}
                step="any"
                className="num-input"
                style={{ width: '100%', minWidth: 0 }}
                value={config.thresholdValue}
                onChange={(e) => onChange({ ...config, thresholdValue: Math.max(0.01, Number(e.target.value) || 0.01) })}
              />
              <select
                aria-label="Threshold currency unit"
                className="select-input"
                value={config.thresholdUnit}
                onChange={(e) => onChange({ ...config, thresholdUnit: e.target.value as FilterConfig['thresholdUnit'] })}
              >
                <option value="exalted">Exalted</option>
                <option value="chaos">Chaos</option>
                <option value="divine">Divine</option>
              </select>
            </div>
            <div className="preset-row">
              {presets.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onChange({ ...config, thresholdUnit: p.unit, thresholdValue: p.value })}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label htmlFor="cfg-chance-policy" className="field-label">Chance Base Policy</label>
            <select
              id="cfg-chance-policy"
              className="select-input"
              value={config.chancePolicy}
              onChange={(e) => onChange({ ...config, chancePolicy: e.target.value as FilterConfig['chancePolicy'] })}
            >
              <option value="balanced">Balanced (Raw OR Jackpot Upside)</option>
              <option value="strict_ev">Strict EV (Positive EV or Raw)</option>
              <option value="jackpot">Jackpot Hunter (Chase Uniques)</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="cfg-shared-policy" className="field-label">Shared-Base Unique Policy</label>
            <select
              id="cfg-shared-policy"
              className="select-input"
              value={config.sharedUniquePolicy}
              onChange={(e) => onChange({ ...config, sharedUniquePolicy: e.target.value as FilterConfig['sharedUniquePolicy'] })}
            >
              <option value="any_chase">Show Any Base with Chase Outcome</option>
              <option value="high_only">High Chase Only (3x Cutoff+)</option>
              <option value="hide_ambiguous">Hide Mixed Low/High Bases</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="cfg-min-listings" className="field-label">Anti-Price-Fix Min Listings (Uniques)</label>
            <input
              id="cfg-min-listings"
              type="number"
              min={0}
              max={100}
              className="num-input"
              value={config.minListingCount}
              onChange={(e) => onChange({ ...config, minListingCount: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
            />
          </div>
        </div>

        {savedConfigs.length > 0 ? (
          <div style={{ marginBlockStart: '1rem', paddingBlockStart: '0.85rem', borderBlockStart: '1px solid var(--border)' }}>
            <div className="field-label" style={{ marginBlockEnd: '0.4rem' }}>Saved Presets</div>
            <div className="preset-row">
              {savedConfigs.map((sc) => (
                <button key={sc.id || sc.name} type="button" className="btn btn-sm" onClick={() => onLoadPreset(sc)}>
                  {sc.name} ({sc.thresholdValue} {sc.thresholdUnit})
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <section className="surface">
        <h2 className="surface-title">PS5 Ground-Label Visual Preview</h2>
        <p className="surface-desc">
          Action-coded labels sized for couch TV readability. Every visual below uses GGG&apos;s built-in console sounds, beams, and minimap icons.
        </p>
        <div className="preview-stage" aria-label="In-game loot label preview">
          <GroundLabelPreview label="Divine Orb" visual={VISUAL_PRESETS.jackpot} />
          <GroundLabelPreview label="Heavy Belt" visual={VISUAL_PRESETS.chance} />
          <GroundLabelPreview label="Warmonger Bow" visual={VISUAL_PRESETS.craft_high} />
          <GroundLabelPreview label="Vaal Unique" visual={VISUAL_PRESETS.vaal} />
          <GroundLabelPreview label="Gold Ring (Check)" visual={VISUAL_PRESETS.verify_unique} />
          <GroundLabelPreview label="Waystone (Tier 15+)" visual={VISUAL_PRESETS.waystone_top} />
          <GroundLabelPreview label="Waystone (Climbing)" visual={VISUAL_PRESETS.safety_map} />
          <GroundLabelPreview label="Breach Splinter (Pinned)" visual={VISUAL_PRESETS.pinned} />
          <GroundLabelPreview label="1420 Gold" visual={VISUAL_PRESETS.safety_gold} />
        </div>
      </section>

      <section className="surface">
        <h2 className="surface-title">Stack Math &amp; Safety Overrides</h2>
        <div className="controls-grid">
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={config.stackMathEnabled}
              onChange={(e) => onChange({ ...config, stackMathEnabled: e.target.checked })}
            />
            Show bulk currency stacks clearing cutoff (up to {config.maxStackThreshold}x)
          </label>
          <div className="field">
            <label htmlFor="cfg-max-stack" className="field-label">Max Stack Threshold</label>
            <input
              id="cfg-max-stack"
              type="number"
              min={2}
              max={20}
              className="num-input"
              disabled={!config.stackMathEnabled}
              value={config.maxStackThreshold}
              onChange={(e) => onChange({ ...config, maxStackThreshold: Math.max(2, Math.min(20, Number(e.target.value) || 20)) })}
            />
          </div>

          <label className="toggle-label">
            <input
              type="checkbox"
              checked={config.safetyOverrides.showWaystones}
              onChange={(e) => updateSafety({ showWaystones: e.target.checked })}
            />
            {config.safetyOverrides.minWaystoneTier > 1
              ? `Waystones: Auto-climb to Tier ${config.safetyOverrides.minWaystoneTier} & always show Tier ${config.safetyOverrides.minWaystoneTier}+`
              : 'Always show all Waystones (Tier 1+)'}
          </label>
          <div className="field">
            <label htmlFor="cfg-ws-tier" className="field-label">Always-Show Waystone Tier</label>
            <input
              id="cfg-ws-tier"
              type="number"
              min={1}
              max={16}
              className="num-input"
              disabled={!config.safetyOverrides.showWaystones}
              value={config.safetyOverrides.minWaystoneTier}
              onChange={(e) => updateSafety({ minWaystoneTier: Math.max(1, Math.min(16, Number(e.target.value) || 15)) })}
            />
          </div>

          <label className="toggle-label">
            <input
              type="checkbox"
              checked={config.safetyOverrides.showGold}
              onChange={(e) => updateSafety({ showGold: e.target.checked })}
            />
            Always show Gold stacks {config.safetyOverrides.minGoldStack}+
          </label>
          <div className="field">
            <label htmlFor="cfg-gold" className="field-label">Min Gold Stack</label>
            <input
              id="cfg-gold"
              type="number"
              min={100}
              max={10000}
              step={100}
              className="num-input"
              disabled={!config.safetyOverrides.showGold}
              value={config.safetyOverrides.minGoldStack}
              onChange={(e) => updateSafety({ minGoldStack: Math.max(100, Math.min(10000, Number(e.target.value) || 1000)) })}
            />
          </div>

          <label className="toggle-label">
            <input
              type="checkbox"
              checked={config.safetyOverrides.showHighUncutGems}
              onChange={(e) => updateSafety({ showHighUncutGems: e.target.checked })}
            />
            Always show Uncut Gems Lv {config.safetyOverrides.minUncutGemLevel}+
          </label>
          <div className="field">
            <label htmlFor="cfg-gem" className="field-label">Min Uncut Gem Level</label>
            <input
              id="cfg-gem"
              type="number"
              min={1}
              max={20}
              className="num-input"
              disabled={!config.safetyOverrides.showHighUncutGems}
              value={config.safetyOverrides.minUncutGemLevel}
              onChange={(e) => updateSafety({ minUncutGemLevel: Math.max(1, Math.min(20, Number(e.target.value) || 19)) })}
            />
          </div>

          <label className="toggle-label">
            <input
              type="checkbox"
              checked={config.safetyOverrides.showTablets}
              onChange={(e) => updateSafety({ showTablets: e.target.checked })}
            />
            Always show Precursor Tablets
          </label>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={config.safetyOverrides.showExceptional}
              onChange={(e) => updateSafety({ showExceptional: e.target.checked })}
            />
            Highlight Exceptional drops ({config.safetyOverrides.minExceptionalQuality}%+ Quality / extra Sockets)
          </label>
          <label className="toggle-label">
            <input
              type="checkbox"
              checked={config.safetyOverrides.showVaalTargets}
              onChange={(e) => updateSafety({ showVaalTargets: e.target.checked })}
            />
            Highlight Vaal Uniques, Twice-Corrupted &amp; Live Spreads
          </label>
        </div>
      </section>

      <section className="surface">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBlockEnd: '0.35rem' }}>
          <h2 className="surface-title" style={{ margin: 0 }}>
            <Pin size={17} aria-hidden="true" /> Always-Show Custom Items ({pinnedEntries.length})
          </h2>
        </div>
        <p className="surface-desc">
          Force specific items (like <strong>Breach Splinter</strong> or <strong>Simulacrum Splinter</strong>) to always show on your PS5 filter even when they fall below your currency cutoff. Items already above your cutoff keep their higher Gold/Red tier styling.
        </p>

        <div className="field-label" style={{ marginBlockEnd: '0.4rem' }}>Quick-Add Popular Items</div>
        <div className="pin-chip-row" role="group" aria-label="Quick add popular items to always show">
          {QUICK_PIN_SUGGESTIONS.map((name) => {
            const active = pinnedLowerSet.has(name.toLowerCase());
            const known = knownByLower.get(name.toLowerCase());
            return (
              <button
                key={name}
                type="button"
                className={`pin-chip${active ? ' pin-chip-active' : ''}`}
                aria-pressed={active}
                onClick={() => onTogglePin(name)}
              >
                {active ? <Check size={13} aria-hidden="true" /> : <Plus size={13} aria-hidden="true" />}
                <span>{name}</span>
                {known && known.exaltedValue > 0 ? (
                  <span className="mono muted" style={{ fontSize: '0.73rem' }}>
                    {formatPriceCompact(known.exaltedValue, rates)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <form className="pin-add-form" onSubmit={handleAddCustomPin}>
          <div className="field" style={{ flex: '1 1 240px', minInlineSize: 0 }}>
            <label htmlFor="cfg-pin-item" className="field-label">Add Any PoE 2 Item or BaseType</label>
            <input
              id="cfg-pin-item"
              type="text"
              list="poe2-pin-item-list"
              className="text-input"
              placeholder="Search or type exact BaseType (e.g. Breach Splinter, Heavy Belt)…"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
            />
            <datalist id="poe2-pin-item-list">
              {knownItems.map((item) => (
                <option key={item.name} value={item.name} />
              ))}
            </datalist>
          </div>

          <div className="field" style={{ inlineSize: '112px' }}>
            <label htmlFor="cfg-pin-stack" className="field-label">Min Stack</label>
            <input
              id="cfg-pin-stack"
              type="number"
              min={1}
              max={100}
              className="num-input"
              value={pinMinStack}
              onChange={(e) => setPinMinStack(Math.max(1, Math.min(100, Math.floor(Number(e.target.value) || 1))))}
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={!pinInput.trim()}>
            <Plus size={15} aria-hidden="true" /> Add to Filter
          </button>
        </form>

        {pinnedEntries.length > 0 ? (
          <div className="pinned-list">
            {pinnedEntries.map((entry) => (
              <div key={entry.key} className="pinned-row">
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.55rem' }}>
                  <strong>{entry.baseType}</strong>
                  {entry.exaltedValue > 0 ? (
                    <span className="mono muted" style={{ fontSize: '0.78rem' }}>
                      Live: {formatPriceCompact(entry.exaltedValue, rates)}
                    </span>
                  ) : null}
                </div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                  <label className="muted" style={{ fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    Min Stack:
                    <input
                      type="number"
                      min={1}
                      max={100}
                      aria-label={`Minimum stack size for ${entry.baseType}`}
                      className="num-input"
                      style={{ width: '68px', padding: '0.25rem 0.45rem' }}
                      value={entry.minStack}
                      onChange={(e) =>
                        onTogglePin(entry.baseType, Math.max(1, Math.min(100, Math.floor(Number(e.target.value) || 1))))
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => onTogglePin(entry.baseType)}
                    aria-label={`Remove ${entry.baseType} from Always-Show`}
                  >
                    <X size={13} aria-hidden="true" /> Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted" style={{ fontSize: '0.82rem', margin: 0 }}>
            No custom items pinned yet. Tap <strong>Breach Splinter</strong> or <strong>Simulacrum Splinter</strong> above, or add any PoE 2 item name.
          </p>
        )}
      </section>

      <section className="surface">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBlockEnd: '0.5rem' }}>
          <h2 className="surface-title" style={{ margin: 0 }}>Editable Base Value Estimates (Exalts)</h2>
          {baseOverrideCount > 0 ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={resetBaseEstimatesOnly}
            >
              <RotateCcw size={13} aria-hidden="true" /> Reset Overrides
            </button>
          ) : null}
        </div>
        <p className="surface-desc">
          White crafting and Chance bases are not priced in public market feeds — override any estimate here to raise or lower it against your cutoff.
        </p>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Base Type</th>
                <th>Type</th>
                <th>Default</th>
                <th>Your Estimate (ex)</th>
              </tr>
            </thead>
            <tbody>
              {CHANCE_BASE_CATALOG.map((cb) => {
                const key = `chance:${cb.baseType}`;
                return (
                  <tr key={key}>
                    <td><strong>{cb.baseType}</strong></td>
                    <td>Chance Base</td>
                    <td className="mono">{cb.rawBaseExaltFallback} ex</td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        step="0.5"
                        aria-label={`Estimate for ${cb.baseType}`}
                        className="num-input"
                        style={{ width: '96px', padding: '0.3rem 0.45rem' }}
                        placeholder={String(cb.rawBaseExaltFallback)}
                        value={config.customBaseOverrides[key] ?? ''}
                        onChange={(e) => setBaseOverride(key, e.target.value)}
                      />
                    </td>
                  </tr>
                );
              })}
              {CRAFTING_BASE_CATALOG.slice(0, 14).map((b) => {
                const key = `craft:${b.baseType}`;
                return (
                  <tr key={key}>
                    <td><strong>{b.baseType}</strong> <span className="muted">(ilvl {b.minIlvl}+)</span></td>
                    <td>Craft ({b.tier})</td>
                    <td className="mono">{b.defaultExalt} ex</td>
                    <td>
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        step="1"
                        aria-label={`Estimate for ${b.baseType}`}
                        className="num-input"
                        style={{ width: '96px', padding: '0.3rem 0.45rem' }}
                        placeholder={String(b.defaultExalt)}
                        value={config.customBaseOverrides[key] ?? ''}
                        onChange={(e) => setBaseOverride(key, e.target.value)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
