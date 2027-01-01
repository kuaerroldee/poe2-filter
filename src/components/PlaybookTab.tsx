import { useMemo, useState } from 'react';
import { ExternalLink, Search, AlertTriangle, Pin } from 'lucide-react';
import { ACTION_GROUPS } from '../../shared/catalog.js';
import { formatPriceCompact } from '../../shared/evaluator.js';
import type { PlaybookItem } from '../types';
import { GroundLabelPreview } from './GroundLabelPreview';

interface Props {
  items: PlaybookItem[];
  byActionGroup: Record<string, number>;
  rates: { exaltedPerDivine: number; exaltedPerChaos: number };
  customBaseOverrides: Record<string, number>;
  onTogglePin: (baseType: string, minStack?: number) => void;
}

export function PlaybookTab({ items, byActionGroup, rates, customBaseOverrides, onTogglePin }: Props) {
  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [showHidden, setShowHidden] = useState(false);

  const pinnedLowerSet = useMemo(() => {
    const s = new Set<string>();
    for (const k of Object.keys(customBaseOverrides || {})) {
      if (k.startsWith('pin:')) s.add(k.slice(4).trim().toLowerCase());
    }
    return s;
  }, [customBaseOverrides]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (!showHidden && !item.shown) return false;
      if (selectedGroup !== 'all' && item.actionGroup !== selectedGroup) return false;
      if (q) {
        const hay = `${item.name} ${item.baseType} ${item.category} ${item.whyValuable}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [items, selectedGroup, search, showHidden]);

  const visibleSlice = filtered.slice(0, 80);

  return (
    <div className="panel-inner">
      <section className="surface" aria-label="TV color legend filter">
        <h2 className="surface-title">What Just Dropped?</h2>
        <p className="surface-desc">
          Tap the TV label color you see on screen or search by item name to see why it is valuable and what to do before selling.
        </p>

        <div className="legend-grid" role="group" aria-label="Filter by TV drop color">
          <button
            type="button"
            className="legend-chip"
            aria-pressed={selectedGroup === 'all'}
            onClick={() => setSelectedGroup('all')}
          >
            <span className="chip-top">
              <span>All Visible</span>
              <span className="chip-count">{items.filter((i) => i.shown).length}</span>
            </span>
            <span className="chip-sub">Every active rule</span>
          </button>

          {Object.values(ACTION_GROUPS).map((g) => (
            <button
              key={g.id}
              type="button"
              className="legend-chip"
              aria-pressed={selectedGroup === g.id}
              onClick={() => setSelectedGroup(selectedGroup === g.id ? 'all' : g.id)}
            >
              <span className="chip-top">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span className="swatch-dot" style={{ backgroundColor: g.chipColor }} aria-hidden="true" />
                  <span>{g.shortLabel}</span>
                </span>
                <span className="chip-count">{byActionGroup[g.id] || 0}</span>
              </span>
              <span className="chip-sub">{g.tvColor} · {g.tvShape}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="filter-row">
        <div style={{ position: 'relative', flex: '1 1 240px', display: 'flex', alignItems: 'center' }}>
          <Search
            size={16}
            style={{ position: 'absolute', left: '0.7rem', color: 'var(--text-muted)', pointerEvents: 'none' }}
            aria-hidden="true"
          />
          <input
            id="playbook-search"
            type="search"
            className="search-input"
            style={{ paddingLeft: '2.2rem', width: '100%' }}
            placeholder="Search item, base (e.g. Heavy Belt, Mageblood, Omen)…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search playbook items"
          />
        </div>
        <label className="toggle-label">
          <input
            type="checkbox"
            checked={showHidden}
            onChange={(e) => setShowHidden(e.target.checked)}
          />
          Show hidden below cutoff
        </label>
      </div>

      {filtered.length === 0 ? (
        <div className="surface empty-state">
          No items match your search or selected color filter. Try clearing the search box or enabling hidden items.
        </div>
      ) : (
        <>
          <div className="cards-grid">
            {visibleSlice.map((item) => {
              const groupInfo = ACTION_GROUPS[item.actionGroup];
              const trend = item.sparkline;
              return (
                <article key={item.id} className={`item-card${item.shown ? '' : ' is-hidden'}`}>
                  <div className="card-head">
                    <div className="card-title-wrap">
                      {item.icon ? (
                        <img src={item.icon} alt="" className="item-icon" loading="lazy" />
                      ) : (
                        <span
                          className="item-icon"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: groupInfo?.chipColor || 'var(--accent)',
                            fontWeight: 700,
                            fontSize: '0.85rem',
                          }}
                          aria-hidden="true"
                        >
                          {item.baseType.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <div style={{ minInlineSize: 0 }}>
                        <h3 className="item-name">{item.name}</h3>
                        <div className="item-meta">
                          <span>{item.category}</span>
                          {item.minStack && item.minStack > 1 ? <span>Stack {item.minStack}+</span> : null}
                          {item.lowConfidence ? (
                            <span className="status-tag status-warn">
                              <AlertTriangle size={12} aria-hidden="true" /> Low Volume
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <div className="price-col">
                      <div className="price-main">
                        {item.exaltedValue > 0 ? formatPriceCompact(item.exaltedValue, rates) : 'Safety'}
                      </div>
                      <div className="price-sub">
                        {item.exaltedValue > 0 ? `${item.exaltedValue.toFixed(item.exaltedValue >= 10 ? 0 : 1)} ex` : 'Always on'}
                      </div>
                      {trend !== null && trend !== undefined && trend !== 0 ? (
                        <div className={`price-sub ${trend > 0 ? 'trend-up' : 'trend-down'}`}>
                          {trend > 0 ? '+' : ''}{trend.toFixed(1)}%
                        </div>
                      ) : null}
                    </div>
                  </div>

                  <div>
                    <GroundLabelPreview label={item.baseType} visual={item.visual} compact />
                  </div>

                  <p className="why-text">{item.whyValuable}</p>

                  {item.beforeYouSell.length > 0 ? (
                    <ol className="action-steps">
                      {item.beforeYouSell.slice(0, 4).map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ol>
                  ) : null}

                  <div className="card-foot">
                    <span className={`status-tag ${item.shown ? 'status-shown' : 'status-hidden'}`}>
                      {item.shown ? (item.isPinned ? 'Pinned · Shown' : (groupInfo?.shortLabel || 'Shown')) : 'Hidden'}
                    </span>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.55rem' }}>
                      {!item.id.startsWith('rule-') && item.category !== 'UncutGems' ? (
                        <button
                          type="button"
                          className={`pin-btn-inline${pinnedLowerSet.has(item.baseType.toLowerCase()) ? ' is-pinned' : ''}`}
                          onClick={() => onTogglePin(item.baseType)}
                          title={
                            pinnedLowerSet.has(item.baseType.toLowerCase())
                              ? `Remove ${item.baseType} from Always-Show pinned items`
                              : `Always show ${item.baseType} on your PS5 filter regardless of cutoff`
                          }
                        >
                          <Pin size={12} aria-hidden="true" />
                          {pinnedLowerSet.has(item.baseType.toLowerCase()) ? 'Pinned' : 'Always Show'}
                        </button>
                      ) : null}
                      <a
                        href={item.tradeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontWeight: 500 }}
                      >
                        Check Trade <ExternalLink size={13} aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          {filtered.length > visibleSlice.length ? (
            <p className="muted" style={{ textAlign: 'center', fontSize: '0.84rem' }}>
              Showing top {visibleSlice.length} of {filtered.length} matching items. Narrow your search to see specific drops.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
