import { getSiteUrl } from '@/lib/seo';
import {
  getGscConfigStatus,
  getGoogleAccessToken,
  inspectUrlIndexStatus,
  UrlInspectionResult,
} from '@/lib/seo-monitoring/gsc-client';
import { runBoundedTechnicalAudit } from '@/lib/seo-monitoring/technical-monitor';
import { buildGscDashboardPayload } from '@/lib/seo-monitoring/dashboard-service';
import {
  PRIORITIZED_INDEXING_URLS,
  PrioritizedIndexingTarget,
} from '@/lib/seo-monitoring/baseline-and-inventories';
import {
  CronMonitoringStatus,
  IndexingInspectionSnapshot,
  getCronMonitoringStatus,
  getNextCronRunIso,
  isCronRunningFlag,
  setCronRunningFlag,
  updateCronMonitoringStatus,
} from '@/lib/seo-monitoring/cron-status';

const DAILY_INSPECTION_BATCH_SIZE = 4;

/**
 * Selects a bounded rotating batch (max 4 URLs/day) from the 14 prioritized indexing targets.
 */
export function selectDailyInspectionBatch(
  dayIndex: number = Math.floor(Date.now() / 86_400_000),
  batchSize: number = DAILY_INSPECTION_BATCH_SIZE
): PrioritizedIndexingTarget[] {
  const cappedSize = Math.min(5, Math.max(1, batchSize));
  const total = PRIORITIZED_INDEXING_URLS.length;
  const start = ((dayIndex % Math.ceil(total / cappedSize)) * cappedSize) % total;
  const batch: PrioritizedIndexingTarget[] = [];
  for (let i = 0; i < cappedSize; i++) {
    batch.push(PRIORITIZED_INDEXING_URLS[(start + i) % total]);
  }
  return batch;
}

export async function runDailySeoMonitoring(options: {
  fetchImpl?: typeof fetch;
  dayIndex?: number;
} = {}): Promise<{
  ok: boolean;
  conflict?: boolean;
  status: CronMonitoringStatus;
  sitemapUrlCount: number;
}> {
  if (isCronRunningFlag()) {
    return {
      ok: false,
      conflict: true,
      status: getCronMonitoringStatus(),
      sitemapUrlCount: 0,
    };
  }

  setCronRunningFlag(true);
  const startMs = Date.now();
  const attemptedAt = new Date().toISOString();
  updateCronMonitoringStatus({ lastAttemptedAt: attemptedAt, sanitizedError: null });

  try {
    const fetchImpl = options.fetchImpl ?? fetch;
    const gscConfig = getGscConfigStatus();
    const isSunday = new Date().getUTCDay() === 0;
    const technical = await runBoundedTechnicalAudit({
      maxPages: isSunday ? 12 : 8,
      fetchImpl,
    });

    let gscConnectionStatus: 'connected' | 'unconfigured' | 'error' = gscConfig.configured
      ? 'connected'
      : 'unconfigured';
    let recommendationsCount = 0;
    let sanitizedError: string | null = null;
    const inspectionSnapshots: IndexingInspectionSnapshot[] = [];

    if (gscConfig.configured) {
      const dashRes = await buildGscDashboardPayload({
        preset: '28d',
        fetchImpl,
      });

      if (dashRes.status === 200 && !('error' in dashRes.payload)) {
        gscConnectionStatus = dashRes.payload.connectionStatus;
        recommendationsCount = dashRes.payload.recommendations.length;
        if (dashRes.payload.errorMessage) {
          sanitizedError = dashRes.payload.errorMessage;
        }
      }

      const tokenRes = await getGoogleAccessToken(fetchImpl);
      if (tokenRes.ok && tokenRes.data) {
        const origin = getSiteUrl();
        const batch = selectDailyInspectionBatch(options.dayIndex);
        for (const target of batch) {
          const fullUrl = `${origin}${target.path}`;
          const res: UrlInspectionResult = await inspectUrlIndexStatus(
            tokenRes.data,
            gscConfig.propertyUrl,
            fullUrl,
            fetchImpl
          );
          const currentCoverage = res.coverageState || 'Unavailable';
          const stateChanged =
            res.ok && currentCoverage !== target.baselineState && currentCoverage !== 'Unavailable';
          inspectionSnapshots.push({
            url: fullUrl,
            path: target.path,
            previousState: target.baselineState,
            currentVerdict: res.verdict || (res.ok ? 'UNKNOWN' : 'ERROR'),
            currentCoverageState: currentCoverage,
            googleCanonical: res.googleCanonical || null,
            lastCrawlTime: res.lastCrawlTime || null,
            stateChanged,
            inspectedAt: res.inspectedAt,
            error: res.error || null,
          });
        }
      } else if (!sanitizedError && tokenRes.message) {
        sanitizedError = tokenRes.message;
        gscConnectionStatus = 'error';
      }
    }

    const durationMs = Date.now() - startMs;
    const indexingChanges = inspectionSnapshots.filter((s) => s.stateChanged).length;

    updateCronMonitoringStatus({
      lastAttemptedAt: attemptedAt,
      lastSuccessAt: sanitizedError ? getCronMonitoringStatus().lastSuccessAt : new Date().toISOString(),
      lastDurationMs: durationMs,
      urlsInspected: inspectionSnapshots.length,
      indexingChanges,
      technicalIssuesDetected: technical.issues.length,
      recommendationsCount,
      sanitizedError,
      latestInspections: inspectionSnapshots,
    });

    return {
      ok: true,
      status: {
        ...getCronMonitoringStatus(),
        nextExpectedRun: getNextCronRunIso(),
        gscConnectionStatus,
      },
      sitemapUrlCount: technical.sitemapUrlCount,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Scheduled monitoring run failed.';
    updateCronMonitoringStatus({
      lastAttemptedAt: attemptedAt,
      lastDurationMs: Date.now() - startMs,
      sanitizedError: msg,
    });
    return {
      ok: false,
      status: getCronMonitoringStatus(),
      sitemapUrlCount: 0,
    };
  } finally {
    setCronRunningFlag(false);
  }
}
