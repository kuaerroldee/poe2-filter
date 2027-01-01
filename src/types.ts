export interface LeagueInfo {
  id: string;
  name: string;
}

export interface SafetyOverrides {
  showWaystones: boolean;
  minWaystoneTier: number;
  showTablets: boolean;
  showGold: boolean;
  minGoldStack: number;
  showHighUncutGems: boolean;
  minUncutGemLevel: number;
  showExceptional: boolean;
  minExceptionalQuality: number;
  showVaalTargets: boolean;
}

export interface FilterConfig {
  id?: string;
  ownerId?: string;
  name: string;
  league: string;
  thresholdUnit: 'exalted' | 'chaos' | 'divine';
  thresholdValue: number;
  stackMathEnabled: boolean;
  maxStackThreshold: number;
  minListingCount: number;
  chancePolicy: 'balanced' | 'strict_ev' | 'jackpot';
  sharedUniquePolicy: 'any_chase' | 'high_only' | 'hide_ambiguous';
  safetyOverrides: SafetyOverrides;
  customBaseOverrides: Record<string, number>;
  autoSyncEnabled: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface FilterHistoryEntry {
  id: string;
  ownerId: string;
  configId: string;
  league: string;
  thresholdLabel: string;
  shownCount: number;
  hiddenCount: number;
  syncMethod: 'copy' | 'download' | 'oauth';
  poeFilterId: string;
  validationPassed: boolean;
  createdAt: string;
}

export interface OAuthStatus {
  configured: boolean;
  connected: boolean;
  clientId: string;
  hasClientSecret?: boolean;
  redirectUri: string;
  poeFilterId: string;
  poeFilterName: string;
  poeUsername: string;
  autoSyncEnabled: boolean;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  expiresAt: string | null;
}

export interface VisualPreset {
  fontSize: number;
  text: number[];
  border: number[];
  bg: number[];
  soundId: number | null;
  soundVol: number;
  beam: string | null;
  beamTemp: boolean;
  iconSize: number | null;
  iconColor: string | null;
  iconShape: string | null;
}

export interface PlaybookItem {
  id: string;
  name: string;
  baseType: string;
  category: string;
  actionGroup: 'raw_sell' | 'chance_base' | 'craft_base' | 'vaal_play' | 'verify_unique' | 'safety';
  tier: string;
  shown: boolean;
  icon: string | null;
  exaltedValue: number;
  chaosValue: number;
  divineValue: number;
  sparkline: number | null;
  listingCount?: number;
  volumeExalted?: number;
  lowConfidence?: boolean;
  minStack?: number;
  isPinned?: boolean;
  pinMinStack?: number;
  overrideKey?: string;
  isCustomPrice?: boolean;
  minIlvl?: number;
  whyValuable: string;
  beforeYouSell: string[];
  tradeUrl: string;
  visual: VisualPreset;
}

export interface ValidationResult {
  valid: boolean;
  errors: { line: number; message: string }[];
  warnings: { line: number; message: string }[];
  stats: {
    lineCount: number;
    byteSize: number;
    maxLineLength?: number;
    showBlocks: number;
    hideBlocks: number;
    hasCatchAllHide: boolean;
  };
}

export interface MarketSnapshot {
  league: string;
  source: string;
  fetchedAt: string;
  rates: {
    exaltedPerDivine: number;
    exaltedPerChaos: number;
  };
  exchangeItems: any[];
  uniqueItems: any[];
  tabletItems: any[];
}

export interface MarketDiff {
  hasBaseline: boolean;
  previousFetchedAt: string | null;
  currentFetchedAt: string | null;
  promoted: any[];
  demoted: any[];
  topGainers: any[];
  topLosers: any[];
}

export interface SyncBaseline {
  syncedAt: string;
  method: 'copy' | 'download' | 'manual';
  league: string;
  thresholdLabel: string;
  cutoffExalted: number;
  filterHash: string;
  shownCount: number;
  hiddenCount: number;
  items: Record<string, { name: string; shown: boolean; tier: string; ex: number; category: string; actionGroup: string }>;
}

export interface SyncStatus {
  state: 'never_synced' | 'up_to_date' | 'minor_shift' | 'update_recommended';
  headline: string;
  summary: string;
  rulesChanged: boolean;
  leagueChanged: boolean;
  cutoffChanged: boolean;
  syncedAt: string | null;
  lastThresholdLabel: string | null;
  lastLeague: string | null;
  entered: { id: string; name: string; category: string; actionGroup: string; prevEx: number; curEx: number; pctChange: number }[];
  exited: { id: string; name: string; category: string; actionGroup: string; prevEx: number; curEx: number; pctChange: number }[];
  tierShifted: { id: string; name: string; category: string; prevTier: string; curTier: string; prevEx: number; curEx: number; pctChange: number }[];
}
