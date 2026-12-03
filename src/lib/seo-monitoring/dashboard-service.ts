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
import { generateSeoRecommendations } from '@/lib/seo-monitoring/recommendations';
import {
  CronMonitoringStatus,
  buildDefaultCronMonitoringStatus,
  loadCronMonitoringStatus,
} from '@/lib/seo-monitoring/cron-status';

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
      verification: 'Verified GSC';
    }[];
    countries: GscRow[];
    devices: GscRow[];
  };
  historicalBaseline: typeof HISTORICAL_GSC_BASELINE;
  historicalIndexingBaseline: typeof HISTORICAL_INDEXING_BASELINE_2026_12_03;
  monitoringStatus: CronMonitoringStatus;
  inferredMappings: typeof PHASE2_INFERRED_MAPPINGS;
  competitors: typeof COMPETITOR_SNAPSHOTS;
  backlinkProspects: typeof BACKLINK_PROSPECTS;
  recommendations: ReturnType<typeof generateSeoRecommendations>;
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
  const [dailyCur, dailyPrev, queryCur, queryPrev, pageCur, pagePrev, qpCur, countryCur, deviceCur] = await Promise.all([
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.startDate, endDate: dateWindow.endDate, dimensions: ['date'] }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.prevStartDate, endDate: dateWindow.prevEndDate, dimensions: ['date'] }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.startDate, endDate: dateWindow.endDate, dimensions: ['query'], rowLimit: 500 }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.prevStartDate, endDate: dateWindow.prevEndDate, dimensions: ['query'], rowLimit: 500 }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.startDate, endDate: dateWindow.endDate, dimensions: ['page'], rowLimit: 500 }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.prevStartDate, endDate: dateWindow.prevEndDate, dimensions: ['page'], rowLimit: 500 }, fetchImpl),
    querySearchAnalytics(token, configStatus.propertyUrl, { startDate: dateWindow.startDate, endDate: dateWindow.endDate, dimensions: ['query', 'page'], rowLimit: 500 }, fetchImpl),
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

  basePayload.liveMetrics = {
    available: true,
    current: computeAggregateMetrics(dailyRows),
    previous: computeAggregateMetrics(prevDailyRows),
    daily: dailyRows,
    queries: queriesRows.map((q) => {
      const prev = prevQMap.get(q.keys[0]);
      return {
        ...q,
        positionBucket: classifyPositionBucket(q.position),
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
    queryPages: (qpCur.data || []).map((row) => ({
      query: row.keys[0] || '',
      page: row.keys[1] || '',
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
      verification: 'Verified GSC',
    })),
    countries: countryCur.data || [],
    devices: deviceCur.data || [],
  };

  basePayload.recommendations = generateSeoRecommendations({
    observationPeriod: `${dateWindow.startDate} to ${dateWindow.endDate}`,
    minImpressions: options.minImpressions ?? 5,
    queries: queriesRows,
    prevQueries: prevQueriesRows,
    pages: pagesRows,
    prevPages: prevPagesRows,
  });

  return { status: 200, payload: basePayload };
}
