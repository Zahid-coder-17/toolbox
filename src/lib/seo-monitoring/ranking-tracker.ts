import { GscRow } from '@/lib/seo-monitoring/gsc-client';
import {
  ConfidenceLevel,
  QueryClassification,
  RankingBand,
  classifyEvidenceConfidence,
  classifyQuery,
  classifyRankingBand,
  normalizeQueryText,
} from '@/lib/seo-monitoring/query-intelligence';
import {
  RedisConnectionState,
  executeRedisCommand,
} from '@/lib/seo-monitoring/redis-client';

export type RankingMovement =
  | 'Improved'
  | 'Declined'
  | 'Stable'
  | 'Newly observed'
  | 'Not observed in current period'
  | 'Insufficient data';

export interface KeywordComparisonRow {
  query: string;
  classification: QueryClassification;
  isBranded: boolean;
  excludedFromActionable: boolean;
  currentClicks: number | null;
  currentImpressions: number | null;
  currentCtr: number | null;
  currentPosition: number | null;
  currentBand: RankingBand;
  prevClicks: number | null;
  prevImpressions: number | null;
  prevCtr: number | null;
  prevPosition: number | null;
  prevBand: RankingBand;
  positionImprovement: number | null; // prevPosition - currentPosition (positive = improved)
  impressionChange: number | null;
  clickChange: number | null;
  ctrChangePp: number | null; // percentage points
  movement: RankingMovement;
  confidence: ConfidenceLevel;
}

export type MilestoneThreshold = 'Top 3' | 'Top 10' | 'Top 20' | 'Top 30' | 'Top 50' | 'Top 100';

export interface RankingMilestoneEvent {
  query: string;
  isNonBranded: boolean;
  milestone: MilestoneThreshold;
  direction: 'Entered' | 'Exited';
  prevPosition: number;
  currentPosition: number;
  currentImpressions: number;
  confidence: ConfidenceLevel;
  isLowConfidence: boolean;
}

export interface MultiPageOverlapRow {
  query: string;
  pages: { path: string; clicks: number; impressions: number; position: number }[];
  totalImpressions: number;
  label: 'Potential overlap — review';
}

export interface WatchlistEntry {
  query: string;
  normalizedQuery: string;
  targetPath: string | null;
  notes: string;
  addedAt: string;
}

export const WATCHLIST_REDIS_KEY = 'toolbox:seo:v1:watchlist';
export const MAX_WATCHLIST_SIZE = 50;
export const DEFAULT_STABLE_POSITION_TOLERANCE = 0.5;
export const DEFAULT_MIN_MOVEMENT_IMPRESSIONS = 3;

const MILESTONE_THRESHOLDS: { label: MilestoneThreshold; maxPos: number }[] = [
  { label: 'Top 3', maxPos: 3 },
  { label: 'Top 10', maxPos: 10 },
  { label: 'Top 20', maxPos: 20 },
  { label: 'Top 30', maxPos: 30 },
  { label: 'Top 50', maxPos: 50 },
  { label: 'Top 100', maxPos: 100 },
];

/**
 * Compares current-period and previous equal-period query metrics.
 * Preserves full decimal precision internally; rounds only for display.
 */
export function comparePeriodQueries(
  currentQueries: GscRow[],
  prevQueries: GscRow[],
  options: {
    stableTolerance?: number;
    minEvidenceImpressions?: number;
  } = {}
): {
  comparisons: KeywordComparisonRow[];
  milestones: RankingMilestoneEvent[];
} {
  const stableTolerance = options.stableTolerance ?? DEFAULT_STABLE_POSITION_TOLERANCE;
  const minImpr = Math.max(1, options.minEvidenceImpressions ?? DEFAULT_MIN_MOVEMENT_IMPRESSIONS);

  const curMap = new Map<string, GscRow>();
  for (const r of currentQueries) {
    const q = r.keys[0];
    if (q) curMap.set(q, r);
  }
  const prevMap = new Map<string, GscRow>();
  for (const r of prevQueries) {
    const q = r.keys[0];
    if (q) prevMap.set(q, r);
  }

  const allQueries = new Set([...curMap.keys(), ...prevMap.keys()]);
  const comparisons: KeywordComparisonRow[] = [];
  const milestones: RankingMilestoneEvent[] = [];

  for (const query of allQueries) {
    const cur = curMap.get(query) ?? null;
    const prev = prevMap.get(query) ?? null;
    const imprForCls = cur?.impressions ?? prev?.impressions ?? 0;
    const cls = classifyQuery(query, imprForCls);
    const isBranded = cls.classification === 'ToolBox branded query';
    const conf = classifyEvidenceConfidence(cur?.impressions ?? 0);

    let movement: RankingMovement;
    let positionImprovement: number | null = null;
    let impressionChange: number | null = null;
    let clickChange: number | null = null;
    let ctrChangePp: number | null = null;

    if (cur && !prev) {
      movement = cur.impressions < minImpr ? 'Insufficient data' : 'Newly observed';
      positionImprovement = null;
      impressionChange = null;
      clickChange = null;
      ctrChangePp = null;
    } else if (!cur && prev) {
      movement = 'Not observed in current period';
    } else if (cur && prev) {
      positionImprovement = prev.position - cur.position;
      impressionChange = cur.impressions - prev.impressions;
      clickChange = cur.clicks - prev.clicks;
      ctrChangePp = (cur.ctr - prev.ctr) * 100;

      if (cur.impressions < minImpr || prev.impressions < minImpr) {
        movement = 'Insufficient data';
      } else if (Math.abs(positionImprovement) <= stableTolerance) {
        movement = 'Stable';
      } else if (positionImprovement > stableTolerance) {
        movement = 'Improved';
      } else {
        movement = 'Declined';
      }

      // Milestone tracking only when both periods have >= minImpr and not excluded
      if (!cls.excludedFromActionable && cur.impressions >= minImpr && prev.impressions >= minImpr) {
        for (const t of MILESTONE_THRESHOLDS) {
          const wasIn = prev.position > 0 && prev.position <= t.maxPos;
          const isIn = cur.position > 0 && cur.position <= t.maxPos;
          if (!wasIn && isIn) {
            milestones.push({
              query,
              isNonBranded: !isBranded,
              milestone: t.label,
              direction: 'Entered',
              prevPosition: prev.position,
              currentPosition: cur.position,
              currentImpressions: cur.impressions,
              confidence: conf,
              isLowConfidence: cur.impressions < 10,
            });
          } else if (wasIn && !isIn) {
            milestones.push({
              query,
              isNonBranded: !isBranded,
              milestone: t.label,
              direction: 'Exited',
              prevPosition: prev.position,
              currentPosition: cur.position,
              currentImpressions: cur.impressions,
              confidence: conf,
              isLowConfidence: cur.impressions < 10,
            });
          }
        }
      }
    } else {
      movement = 'Insufficient data';
    }

    comparisons.push({
      query,
      classification: cls.classification,
      isBranded,
      excludedFromActionable: cls.excludedFromActionable,
      currentClicks: cur ? cur.clicks : null,
      currentImpressions: cur ? cur.impressions : null,
      currentCtr: cur ? cur.ctr : null,
      currentPosition: cur ? cur.position : null,
      currentBand: classifyRankingBand(cur?.position),
      prevClicks: prev ? prev.clicks : null,
      prevImpressions: prev ? prev.impressions : null,
      prevCtr: prev ? prev.ctr : null,
      prevPosition: prev ? prev.position : null,
      prevBand: classifyRankingBand(prev?.position),
      positionImprovement,
      impressionChange,
      clickChange,
      ctrChangePp,
      movement,
      confidence: conf,
    });
  }

  comparisons.sort((a, b) => (b.currentImpressions ?? 0) - (a.currentImpressions ?? 0));
  milestones.sort((a, b) => b.currentImpressions - a.currentImpressions);

  return { comparisons, milestones };
}

/**
 * Identifies queries associated with multiple ToolBox pages from verified GSC query+page rows.
 * Never auto-classifies as cannibalization; labels as potential overlap requiring review.
 */
export function detectMultiPageOverlaps(
  queryPages: { query: string; page: string; clicks: number; impressions: number; position: number }[]
): MultiPageOverlapRow[] {
  const byQuery = new Map<string, Map<string, { clicks: number; impressions: number; position: number }>>();

  for (const row of queryPages) {
    let path = row.page;
    try {
      path = new URL(row.page).pathname || '/';
    } catch {
      path = row.page;
    }
    let pagesMap = byQuery.get(row.query);
    if (!pagesMap) {
      pagesMap = new Map();
      byQuery.set(row.query, pagesMap);
    }
    const existing = pagesMap.get(path);
    if (!existing || row.impressions > existing.impressions) {
      pagesMap.set(path, { clicks: row.clicks, impressions: row.impressions, position: row.position });
    }
  }

  const overlaps: MultiPageOverlapRow[] = [];
  for (const [query, pagesMap] of byQuery.entries()) {
    if (pagesMap.size < 2) continue;
    const pages = [...pagesMap.entries()]
      .map(([path, m]) => ({ path, ...m }))
      .sort((a, b) => b.impressions - a.impressions);
    const totalImpressions = pages.reduce((acc, p) => acc + p.impressions, 0);
    overlaps.push({
      query,
      pages,
      totalImpressions,
      label: 'Potential overlap — review',
    });
  }

  return overlaps.sort((a, b) => b.totalImpressions - a.totalImpressions);
}

/**
 * Loads bounded Keyword Watchlist from Upstash Redis Hash.
 */
export async function loadWatchlist(
  options: { fetchImpl?: typeof fetch } = {}
): Promise<{
  ok: boolean;
  state: RedisConnectionState;
  entries: WatchlistEntry[];
  error?: string;
}> {
  const res = await executeRedisCommand<unknown>(['HGETALL', WATCHLIST_REDIS_KEY], {
    fetchImpl: options.fetchImpl,
    operation: 'redis-read',
  });
  if (!res.ok) {
    return { ok: false, state: res.state, entries: [], error: res.error };
  }

  const entries: WatchlistEntry[] = [];
  const raw = res.data;
  if (Array.isArray(raw)) {
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const val = raw[i + 1];
      if (typeof val === 'string') {
        try {
          const parsed = JSON.parse(val) as WatchlistEntry;
          if (parsed && parsed.query) entries.push(parsed);
        } catch {
          // ignore malformed item
        }
      }
    }
  } else if (raw && typeof raw === 'object') {
    for (const val of Object.values(raw as Record<string, unknown>)) {
      if (typeof val === 'string') {
        try {
          const parsed = JSON.parse(val) as WatchlistEntry;
          if (parsed && parsed.query) entries.push(parsed);
        } catch {
          // ignore malformed item
        }
      }
    }
  }

  entries.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  return { ok: true, state: 'connected', entries };
}

export async function addWatchlistQuery(
  params: { query: string; targetPath?: string | null; notes?: string },
  options: { fetchImpl?: typeof fetch } = {}
): Promise<{ ok: boolean; state: RedisConnectionState; entry?: WatchlistEntry; error?: string }> {
  const trimmed = params.query.trim();
  if (!trimmed || trimmed.length > 120 || /[\r\n\t\x00-\x1F\x7F]/.test(trimmed)) {
    return {
      ok: false,
      state: 'connected',
      error: 'Query must be 1–120 printable characters without control characters.',
    };
  }

  const cleanQuery = trimmed;
  const normalized = normalizeQueryText(cleanQuery);
  if (!normalized) {
    return { ok: false, state: 'connected', error: 'Query cannot be empty.' };
  }

  const entry: WatchlistEntry = {
    query: cleanQuery,
    normalizedQuery: normalized,
    targetPath: params.targetPath ? params.targetPath.trim().slice(0, 120) : null,
    notes: (params.notes || '').trim().slice(0, 200),
    addedAt: new Date().toISOString(),
  };

  // Atomic capacity check + HSET via Redis Lua EVAL to prevent concurrent race exceeding MAX_WATCHLIST_SIZE
  const lua =
    'if redis.call("hexists", KEYS[1], ARGV[1]) == 0 and redis.call("hlen", KEYS[1]) >= tonumber(ARGV[2]) then return -1 end redis.call("hset", KEYS[1], ARGV[1], ARGV[3]) return redis.call("hlen", KEYS[1])';

  const writeRes = await executeRedisCommand<number>(
    ['EVAL', lua, 1, WATCHLIST_REDIS_KEY, normalized, MAX_WATCHLIST_SIZE, JSON.stringify(entry)],
    { fetchImpl: options.fetchImpl, operation: 'redis-write' }
  );

  if (!writeRes.ok) {
    return { ok: false, state: writeRes.state, error: writeRes.error };
  }

  if (writeRes.data === -1) {
    return {
      ok: false,
      state: 'connected',
      error: `Watchlist limit reached (${MAX_WATCHLIST_SIZE} queries). Remove an entry before adding another.`,
    };
  }

  return { ok: true, state: 'connected', entry };
}

export async function removeWatchlistQuery(
  query: string,
  options: { fetchImpl?: typeof fetch } = {}
): Promise<{ ok: boolean; state: RedisConnectionState; removed?: boolean; error?: string }> {
  const normalized = normalizeQueryText(query);
  if (!normalized) {
    return { ok: false, state: 'connected', error: 'Query cannot be empty.' };
  }

  const res = await executeRedisCommand<number>(['HDEL', WATCHLIST_REDIS_KEY, normalized], {
    fetchImpl: options.fetchImpl,
    operation: 'redis-write',
  });
  if (!res.ok) {
    return { ok: false, state: res.state, error: res.error };
  }
  return { ok: true, state: 'connected', removed: res.data === 1 };
}
