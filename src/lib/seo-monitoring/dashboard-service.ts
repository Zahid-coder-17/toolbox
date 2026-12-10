import { TOOLS } from '@/config/tools';
import { ARTICLES } from '@/config/articles';
import {
  DateRangePreset,
  classifyPositionBucket,
  computeAggregateMetrics,
  getGscConfigStatus,
  getGoogleAccessToken,
  querySearchAnalytics,
  resolveDateRangeWindow,
  GscRow,
} from '@/lib/seo-monitoring/gsc-client';
import {
  BACKLINK_PROSPECTS,
  COMPETITOR_SNAPSHOTS,
  HISTORICAL_GSC_BASELINE,
  HISTORICAL_INDEXING_BASELINE_2026_12_03,
  PHASE2_INFERRED_MAPPINGS,
} from '@/lib/seo-monitoring/baseline-and-inventories';
import {
  BrandedQueryRecord,
  ExcludedQueryRecord,
  SeoRecommendation,
  generateRefinedSeoRecommendations,
} from '@/lib/seo-monitoring/recommendations';
import {
  DistributionFilter,
  RankingDistributionBand,
  classifyRankingBand,
  computeRankingDistribution,
} from '@/lib/seo-monitoring/query-intelligence';
import {
  KeywordComparisonRow,
  MultiPageOverlapRow,
  RankingMilestoneEvent,
  WatchlistEntry,
  comparePeriodQueries,
  detectMultiPageOverlaps,
  loadWatchlist,
} from '@/lib/seo-monitoring/ranking-tracker';
import {
  CronMonitoringStatus,
  IndexingInspectionSnapshot,
  buildDefaultCronMonitoringStatus,
  loadCronMonitoringStatus,
} from '@/lib/seo-monitoring/cron-status';

export interface PriorityToolPerformanceItem {
  id: string;
  name: string;
  path: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number | null;
  prevClicks: number | null;
  prevImpressions: number | null;
  prevPosition: number | null;
  positionImprovement: number | null;
  verifiedQueries: { query: string; clicks: number; impressions: number; position: number }[];
  latestInspection: IndexingInspectionSnapshot | null;
  relatedArticles: { slug: string; title: string; path: string; impressions: number; clicks: number; position: number | null }[];
}

export interface GscDashboardPayload {
  configured: boolean;
  connectionStatus: 'connected' | 'unconfigured' | 'error';
  errorCode?: string;
  errorMessage?: string;
  missingCredentials: string[];
  propertyUrl: string;
  propertyType: string;
  credentialsSetupGuide: {
    message: string;
    requiredEnvVars: string[];
    optionalEnvVars: string[];
    setupSteps: string[];
  } | null;
  dateWindow: {
    preset: DateRangePreset;
    startDate: string;
    endDate: string;
    prevStartDate: string;
    prevEndDate: string;
    days: number;
    reportingDelayDays: number;
  };
  lastSyncedAt: string;
  siteInventory: {
    tools: number;
    categories: number;
    articles: number;
    legalPages: number;
    totalIndexable: number;
  };
  liveMetrics: {
    available: boolean;
    current: ReturnType<typeof computeAggregateMetrics> | null;
    previous: ReturnType<typeof computeAggregateMetrics> | null;
    daily: GscRow[];
    queries: (GscRow & {
      positionBucket: string;
      prevClicks: number | null;
      prevImpressions: number | null;
      prevPosition: number | null;
      isLowSample: boolean;
    })[];
    pages: (GscRow & {
      pageType: string;
      prevClicks: number | null;
      prevImpressions: number | null;
      prevPosition: number | null;
    })[];
    queryPages: {
      query: string;
      page: string;
      clicks: number;
      impressions: number;
      ctr: number;
      position: number;
      prevClicks: number | null;
      prevImpressions: number | null;
      prevPosition: number | null;
      verification: 'Verified GSC';
    }[];
    countries: GscRow[];
    devices: GscRow[];
    dataCompleteness?: {
      rowLimit: number;
      queriesPotentiallyTruncated: boolean;
      pagesPotentiallyTruncated: boolean;
      queryPagesPotentiallyTruncated: boolean;
      anyPotentiallyTruncated: boolean;
      gscRequestCount: number;
    };
  };
  historicalBaseline: typeof HISTORICAL_GSC_BASELINE;
  historicalIndexingBaseline: typeof HISTORICAL_INDEXING_BASELINE_2026_12_03;
  monitoringStatus: CronMonitoringStatus;
  inferredMappings: typeof PHASE2_INFERRED_MAPPINGS;
  competitors: typeof COMPETITOR_SNAPSHOTS;
  backlinkProspects: typeof BACKLINK_PROSPECTS;
  recommendations: SeoRecommendation[];
  excludedQueries: ExcludedQueryRecord[];
  brandedQueries: BrandedQueryRecord[];
  rankingDistribution: Record<DistributionFilter, RankingDistributionBand[]>;
  keywordMovements: KeywordComparisonRow[];
  rankingMilestones: RankingMilestoneEvent[];
  multiPageOverlaps: MultiPageOverlapRow[];
  watchlist: WatchlistEntry[];
  priorityToolsPerformance: PriorityToolPerformanceItem[];
}

function classifyPageType(pageUrl: string): string {
  try {
    const pathname = new URL(pageUrl).pathname || '/';
    if (pathname === '/') return 'Homepage';
    if (pathname.startsWith('/category/')) return 'Category';
    if (pathname.startsWith('/tools/')) return 'Tool';
    if (pathname === '/blog' || pathname.startsWith('/blog/')) return 'Blog Article';
    return 'Legal / Info';
  } catch {
    return 'Other';
  }
}

export async function buildGscDashboardPayload(options: {
  preset: DateRangePreset;
  customStart?: string | null;
  customEnd?: string | null;
  minImpressions?: number;
  fetchImpl?: typeof fetch;
  skipPersistedLoad?: boolean;
}): Promise<{ status: number; payload: GscDashboardPayload | { error: string } }> {
  const { window: dateWindow, error: rangeError } = resolveDateRangeWindow(
    options.preset,
    options.customStart,
    options.customEnd
  );
  if (rangeError || !dateWindow) {
    return { status: 400, payload: { error: rangeError || 'Invalid date range' } };
  }

  const configStatus = getGscConfigStatus();
  const totalTools = TOOLS.length;
  const totalArticles = ARTICLES.length;
  const totalIndexable = totalTools + totalArticles + 4 + 1 + 1 + 5; // 43

  const basePayload: GscDashboardPayload = {
    configured: configStatus.configured,
    connectionStatus: configStatus.configured ? 'connected' : 'unconfigured',
    missingCredentials: configStatus.missingCredentials,
    propertyUrl: configStatus.propertyUrl,
    propertyType: configStatus.propertyType,
    credentialsSetupGuide: !configStatus.configured
      ? {
          message:
            'Google Search Console live API telemetry requires Google Cloud Service Account credentials with Read-Only Search Console property permissions.',
          requiredEnvVars: ['GSC_CLIENT_EMAIL', 'GSC_PRIVATE_KEY'],
          optionalEnvVars: ['GSC_PROPERTY_URL'],
          setupSteps: [
            '1. Enable Google Search Console API in Google Cloud Console.',
            '2. Create a Service Account and download its JSON key.',
            '3. Add the service account email as a Restricted or Full user in Google Search Console Property Settings.',
            '4. Set GSC_CLIENT_EMAIL, GSC_PRIVATE_KEY, and optional GSC_PROPERTY_URL in Vercel Environment Variables (never NEXT_PUBLIC_*).',
          ],
        }
      : null,
    dateWindow,
    lastSyncedAt: new Date().toISOString(),
    siteInventory: {
      tools: totalTools,
      categories: 4,
      articles: totalArticles,
      legalPages: 5,
      totalIndexable,
    },
    liveMetrics: {
      available: false,
      current: null,
      previous: null,
      daily: [],
      queries: [],
      pages: [],
      queryPages: [],
      countries: [],
      devices: [],
    },
    historicalBaseline: HISTORICAL_GSC_BASELINE,
    historicalIndexingBaseline: HISTORICAL_INDEXING_BASELINE_2026_12_03,
    monitoringStatus: options.skipPersistedLoad
      ? buildDefaultCronMonitoringStatus()
      : await loadCronMonitoringStatus({ fetchImpl: options.fetchImpl }),
    inferredMappings: PHASE2_INFERRED_MAPPINGS,
    competitors: COMPETITOR_SNAPSHOTS,
    backlinkProspects: BACKLINK_PROSPECTS,
    recommendations: [],
    excludedQueries: [],
    brandedQueries: [],
    rankingDistribution: {
      all: computeRankingDistribution([], 'all'),
      'relevant-non-branded': computeRankingDistribution([], 'relevant-non-branded'),
      'toolbox-branded': computeRankingDistribution([], 'toolbox-branded'),
      excluded: computeRankingDistribution([], 'excluded'),
    },
    keywordMovements: [],
    rankingMilestones: [],
    multiPageOverlaps: [],
    watchlist: options.skipPersistedLoad
      ? []
      : (await loadWatchlist({ fetchImpl: options.fetchImpl })).entries,
    priorityToolsPerformance: [],
  };

  if (!configStatus.configured) {
    return { status: 200, payload: basePayload };
  }

  const tokenRes = await getGoogleAccessToken(options.fetchImpl);
  if (!tokenRes.ok || !tokenRes.data) {
    basePayload.connectionStatus = 'error';
    basePayload.errorCode = tokenRes.errorCode;
    basePayload.errorMessage = tokenRes.message;
    return { status: 200, payload: basePayload };
  }

  const token = tokenRes.data;
  const fetchImpl = options.fetchImpl ?? fetch;
  const [dailyCur, dailyPrev, queryCur, queryPrev, pageCur, pagePrev, qpCur, qpPrev, countryCur, deviceCur] = await Promise.all([
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.startDate, endDate: dateWindow.endDate, dimensions: ['date'] }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.prevStartDate, endDate: dateWindow.prevEndDate, dimensions: ['date'] }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.startDate, endDate: dateWindow.endDate, dimensions: ['query'], rowLimit: 500 }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.prevStartDate, endDate: dateWindow.prevEndDate, dimensions: ['query'], rowLimit: 500 }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.startDate, endDate: dateWindow.endDate, dimensions: ['page'], rowLimit: 500 }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.prevStartDate, endDate: dateWindow.prevEndDate, dimensions: ['page'], rowLimit: 500 }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.startDate, endDate: dateWindow.endDate, dimensions: ['query', 'page'], rowLimit: 500 }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.prevStartDate, endDate: dateWindow.prevEndDate, dimensions: ['query', 'page'], rowLimit: 500 }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.startDate, endDate: dateWindow.endDate, dimensions: ['country'], rowLimit: 100 }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.startDate, endDate: dateWindow.endDate, dimensions: ['device'], rowLimit: 10 }, fetchImpl),
  ]);

  const firstError = [dailyCur, queryCur, pageCur].find((r) => !r.ok);
  if (firstError) {
    basePayload.connectionStatus = 'error';
    basePayload.errorCode = firstError.errorCode;
    basePayload.errorMessage = firstError.message;
    return { status: 200, payload: basePayload };
  }

  const dailyRows = dailyCur.data || [];
  const prevDailyRows = dailyPrev.data || [];
  const queriesRows = queryCur.data || [];
  const prevQueriesRows = queryPrev.data || [];
  const pagesRows = pageCur.data || [];
  const prevPagesRows = pagePrev.data || [];

  const prevQMap = new Map(prevQueriesRows.map((r) => [r.keys[0], r]));
  const prevPMap = new Map(prevPagesRows.map((r) => [r.keys[0], r]));

  const prevQpMap = new Map(
    (qpPrev.data || []).map((r) => [`${r.keys[0] || ''}|||${r.keys[1] || ''}`, r])
  );

  const queryPages = (qpCur.data || []).map((row) => {
    const q = row.keys[0] || '';
    const p = row.keys[1] || '';
    const prev = prevQpMap.get(`${q}|||${p}`);
    return {
      query: q,
      page: p,
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
      prevClicks: prev ? prev.clicks : null,
      prevImpressions: prev ? prev.impressions : null,
      prevPosition: prev ? prev.position : null,
      verification: 'Verified GSC' as const,
    };
  });

  basePayload.liveMetrics = {
    available: true,
    current: computeAggregateMetrics(dailyRows),
    previous: computeAggregateMetrics(prevDailyRows),
    daily: dailyRows,
    queries: queriesRows.map((q) => {
      const prev = prevQMap.get(q.keys[0]);
      return {
        ...q,
        positionBucket: classifyRankingBand(q.position) || classifyPositionBucket(q.position),
        prevClicks: prev ? prev.clicks : null,
        prevImpressions: prev ? prev.impressions : null,
        prevPosition: prev ? prev.position : null,
        isLowSample: q.impressions < (options.minImpressions ?? 5),
      };
    }),
    pages: pagesRows.map((p) => {
      const prev = prevPMap.get(p.keys[0]);
      return {
        ...p,
        pageType: classifyPageType(p.keys[0] || ''),
        prevClicks: prev ? prev.clicks : null,
        prevImpressions: prev ? prev.impressions : null,
        prevPosition: prev ? prev.position : null,
      };
    }),
    queryPages,
    countries: countryCur.data || [],
    devices: deviceCur.data || [],
    dataCompleteness: {
      rowLimit: 500,
      queriesPotentiallyTruncated: queriesRows.length >= 500,
      pagesPotentiallyTruncated: pagesRows.length >= 500,
      queryPagesPotentiallyTruncated: queryPages.length >= 500,
      anyPotentiallyTruncated:
        queriesRows.length >= 500 || pagesRows.length >= 500 || queryPages.length >= 500,
      gscRequestCount: 10,
    },
  };

  const refined = generateRefinedSeoRecommendations({
    observationPeriod: `${dateWindow.startDate} to ${dateWindow.endDate}`,
    minImpressions: options.minImpressions ?? 3,
    queries: queriesRows,
    prevQueries: prevQueriesRows,
    pages: pagesRows,
    prevPages: prevPagesRows,
    queryPages,
  });

  basePayload.recommendations = refined.recommendations;
  basePayload.excludedQueries = refined.excludedQueries;
  basePayload.brandedQueries = refined.brandedQueries;
  basePayload.rankingDistribution = {
    all: computeRankingDistribution(queriesRows, 'all'),
    'relevant-non-branded': computeRankingDistribution(queriesRows, 'relevant-non-branded'),
    'toolbox-branded': computeRankingDistribution(queriesRows, 'toolbox-branded'),
    excluded: computeRankingDistribution(queriesRows, 'excluded'),
  };

  const tracking = comparePeriodQueries(queriesRows, prevQueriesRows);
  basePayload.keywordMovements = tracking.comparisons;
  basePayload.rankingMilestones = tracking.milestones;
  basePayload.multiPageOverlaps = detectMultiPageOverlaps(queryPages);

  // Priority tool performance anchored to TOOLS config (single source of truth)
  const priorityToolIds = ['image-resizer', 'character-counter', 'text-diff-checker', 'pdf-compressor'];
  const pageByPath = new Map<string, GscRow>();
  for (const p of pagesRows) {
    try {
      pageByPath.set(new URL(p.keys[0] || '').pathname || '/', p);
    } catch {
      // ignore invalid url
    }
  }
  const prevPageByPath = new Map<string, GscRow>();
  for (const p of prevPagesRows) {
    try {
      prevPageByPath.set(new URL(p.keys[0] || '').pathname || '/', p);
    } catch {
      // ignore invalid url
    }
  }

  basePayload.priorityToolsPerformance = priorityToolIds
    .map((id) => TOOLS.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .map((tool) => {
      const curPage = pageByPath.get(tool.href);
      const prevPage = prevPageByPath.get(tool.href);
      const verifiedQueries = queryPages
        .filter((qp) => {
          try {
            return new URL(qp.page).pathname === tool.href;
          } catch {
            return qp.page.endsWith(tool.href);
          }
        })
        .sort((a, b) => b.impressions - a.impressions)
        .slice(0, 5)
        .map((qp) => ({
          query: qp.query,
          clicks: qp.clicks,
          impressions: qp.impressions,
          position: qp.position,
        }));
      const latestInspection =
        basePayload.monitoringStatus.latestInspections.find((i) => i.path === tool.href) ?? null;
      const relatedArticles = ARTICLES.filter((a) =>
        a.relatedToolIds?.includes(tool.id)
      ).map((a) => {
        const artPath = `/blog/${a.slug}`;
        const artRow = pageByPath.get(artPath);
        return {
          slug: a.slug,
          title: a.title,
          path: artPath,
          impressions: artRow ? artRow.impressions : 0,
          clicks: artRow ? artRow.clicks : 0,
          position: artRow ? artRow.position : null,
        };
      });

      return {
        id: tool.id,
        name: tool.name,
        path: tool.href,
        clicks: curPage ? curPage.clicks : 0,
        impressions: curPage ? curPage.impressions : 0,
        ctr: curPage ? curPage.ctr : 0,
        position: curPage ? curPage.position : null,
        prevClicks: prevPage ? prevPage.clicks : null,
        prevImpressions: prevPage ? prevPage.impressions : null,
        prevPosition: prevPage ? prevPage.position : null,
        positionImprovement: curPage && prevPage ? prevPage.position - curPage.position : null,
        verifiedQueries,
        latestInspection,
        relatedArticles,
      };
    });

  return { status: 200, payload: basePayload };
}
