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
  acquireDistributedLock,
  releaseDistributedLock,
  verifyDistributedLockOwnership,
} from '@/lib/seo-monitoring/redis-client';
import {
  createSafeErrorDiagnostic,
  getSafeErrorMessage,
  logSafeMonitoringError,
} from '@/lib/seo-monitoring/safe-errors';
import {
  CronMonitoringStatus,
  DailyMonitoringSnapshot,
  IndexingInspectionSnapshot,
  InspectionChangeType,
  PersistedUrlState,
  REDIS_KEYS,
  REDIS_RETENTION_SECONDS,
  buildDefaultCronMonitoringStatus,
  getNextCronRunIso,
  loadCronMonitoringStatus,
  loadPersistedInspectionContext,
  persistDailyMonitoringRun,
} from '@/lib/seo-monitoring/cron-status';

const DAILY_INSPECTION_BATCH_SIZE = 4;
const DEFAULT_MAX_EXECUTION_MS = 45_000; // 45s bounded deadline vs 300s Redis lock TTL

/**
 * Selects a bounded rotating batch (max 4 URLs/day) from the 14 prioritized indexing targets
 * starting at the persisted queue cursor.
 */
export function selectRotatingInspectionBatch(
  cursor: number = 0,
  batchSize: number = DAILY_INSPECTION_BATCH_SIZE
): { batch: PrioritizedIndexingTarget[]; nextCursor: number } {
  const cappedSize = Math.min(5, Math.max(1, batchSize));
  const total = PRIORITIZED_INDEXING_URLS.length;
  const safeCursor = ((Math.floor(cursor) % total) + total) % total;
  const batch: PrioritizedIndexingTarget[] = [];
  for (let i = 0; i < cappedSize; i++) {
    batch.push(PRIORITIZED_INDEXING_URLS[(safeCursor + i) % total]);
  }
  const nextCursor = (safeCursor + cappedSize) % total;
  return { batch, nextCursor };
}

/**
 * Deterministic day-index helper preserved for backward compatibility.
 */
export function selectDailyInspectionBatch(
  dayIndex: number = Math.floor(Date.now() / 86_400_000),
  batchSize: number = DAILY_INSPECTION_BATCH_SIZE
): PrioritizedIndexingTarget[] {
  const total = PRIORITIZED_INDEXING_URLS.length;
  const cappedSize = Math.min(5, Math.max(1, batchSize));
  const start = ((dayIndex % Math.ceil(total / cappedSize)) * cappedSize) % total;
  return selectRotatingInspectionBatch(start, cappedSize).batch;
}

export function isIndexedState(coverageState: string, verdict?: string): boolean {
  const normalized = coverageState.trim().toLowerCase();
  if (normalized === 'submitted and indexed') return true;
  if (verdict && verdict.trim().toUpperCase() === 'PASS' && normalized.includes('indexed') && !normalized.includes('not indexed')) {
    return true;
  }
  return false;
}

/**
 * Classifies an inspection result against the persisted previous observation.
 * - First observations are never counted as improvements or confirmed state changes.
 * - Failed/unavailable inspections never overwrite previous valid state or count as regressions.
 */
export function classifyIndexingObservation(
  previous: PersistedUrlState | undefined,
  result: UrlInspectionResult
): {
  changeType: InspectionChangeType;
  stateChanged: boolean;
  previousState: string | null;
} {
  const coverage = result.coverageState?.trim() || '';
  if (!result.ok || !coverage || coverage === 'Unavailable') {
    return {
      changeType: 'inspection-failed',
      stateChanged: false,
      previousState: previous ? previous.lastCoverageState : null,
    };
  }

  if (!previous) {
    return {
      changeType: 'first-observation',
      stateChanged: false,
      previousState: null,
    };
  }

  const prevIndexed = isIndexedState(previous.lastCoverageState, previous.lastVerdict);
  const curIndexed = isIndexedState(coverage, result.verdict);

  if (!prevIndexed && curIndexed) {
    return {
      changeType: 'confirmed-improvement',
      stateChanged: true,
      previousState: previous.lastCoverageState,
    };
  }

  if (prevIndexed && !curIndexed) {
    return {
      changeType: 'confirmed-regression',
      stateChanged: true,
      previousState: previous.lastCoverageState,
    };
  }

  if (!prevIndexed && !curIndexed && previous.lastCoverageState !== coverage) {
    return {
      changeType: 'discovery-state-changed',
      stateChanged: false,
      previousState: previous.lastCoverageState,
    };
  }

  return {
    changeType: 'unchanged',
    stateChanged: false,
    previousState: previous.lastCoverageState,
  };
}

export async function runDailySeoMonitoring(options: {
  fetchImpl?: typeof fetch;
  dayIndex?: number;
  maxDurationMs?: number;
} = {}): Promise<{
  ok: boolean;
  conflict?: boolean;
  unavailable?: boolean;
  status: CronMonitoringStatus;
  sitemapUrlCount: number;
}> {
  const fetchImpl = options.fetchImpl ?? fetch;

  // Fail closed if Redis is unconfigured or unreachable to avoid unprotected concurrent runs
  const lock = await acquireDistributedLock(
    REDIS_KEYS.LOCK_DAILY_CRON,
    REDIS_RETENTION_SECONDS.LOCK_TTL,
    { fetchImpl }
  );

  if (!lock.acquired || !lock.token) {
    if (lock.conflict) {
      const currentStatus = await loadCronMonitoringStatus({ fetchImpl });
      return {
        ok: false,
        conflict: true,
        status: currentStatus,
        sitemapUrlCount: 0,
      };
    }

    const fallbackStatus = buildDefaultCronMonitoringStatus({
      lastAttemptedAt: new Date().toISOString(),
      lastAttemptStatus: 'unavailable',
      redisConnectionStatus: lock.state,
      storageStatus: lock.state === 'unconfigured' ? 'unconfigured' : 'unavailable',
      storageErrorCode: lock.errorCode ?? (lock.state === 'unconfigured' ? 'REDIS_NOT_CONFIGURED' : 'REDIS_UNAVAILABLE'),
      storageError: lock.error || getSafeErrorMessage('REDIS_UNAVAILABLE'),
      storageNote:
        lock.state === 'unconfigured'
          ? 'Upstash Redis is not configured; monitoring run aborted to prevent unprotected execution.'
          : 'Upstash Redis is unavailable; monitoring run aborted to prevent overlapping execution.',
    });
    return {
      ok: false,
      unavailable: true,
      status: fallbackStatus,
      sitemapUrlCount: 0,
    };
  }

  const startMs = Date.now();
  const attemptedAt = new Date().toISOString();
  const utcDate = attemptedAt.slice(0, 10);

  try {
    const persistedCtx = await loadPersistedInspectionContext({ fetchImpl });
    if (!persistedCtx.ok) {
      const unavailableStatus = buildDefaultCronMonitoringStatus({
        lastAttemptedAt: attemptedAt,
        lastAttemptStatus: 'unavailable',
        lastDurationMs: Date.now() - startMs,
        redisConnectionStatus: persistedCtx.state,
        storageStatus: persistedCtx.state === 'unconfigured' ? 'unconfigured' : 'unavailable',
        storageErrorCode: persistedCtx.errorCode ?? 'REDIS_UNAVAILABLE',
        storageError: persistedCtx.error || getSafeErrorMessage('REDIS_UNAVAILABLE'),
        storageNote: 'Upstash Redis read failed; monitoring run aborted.',
      });
      return {
        ok: false,
        unavailable: true,
        status: unavailableStatus,
        sitemapUrlCount: 0,
      };
    }

    const previousLatest = await loadCronMonitoringStatus({ fetchImpl });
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
    let gscMetrics: DailyMonitoringSnapshot['gscMetrics'] = null;
    const inspectionSnapshots: IndexingInspectionSnapshot[] = [];
    const updatedUrlStates: PersistedUrlState[] = [];

    const effectiveCursor =
      options.dayIndex !== undefined
        ? ((options.dayIndex * DAILY_INSPECTION_BATCH_SIZE) % PRIORITIZED_INDEXING_URLS.length)
        : persistedCtx.cursor;
    const { batch, nextCursor } = selectRotatingInspectionBatch(effectiveCursor, DAILY_INSPECTION_BATCH_SIZE);

    if (gscConfig.configured) {
      const dashRes = await buildGscDashboardPayload({
        preset: '28d',
        fetchImpl,
        skipPersistedLoad: true,
      });

      if (dashRes.status === 200 && !('error' in dashRes.payload)) {
        gscConnectionStatus = dashRes.payload.connectionStatus;
        recommendationsCount = dashRes.payload.recommendations.length;
        if (dashRes.payload.errorMessage) {
          sanitizedError = dashRes.payload.errorMessage;
        }
        if (dashRes.payload.liveMetrics.available && dashRes.payload.liveMetrics.current) {
          const cur = dashRes.payload.liveMetrics.current;
          const prev = dashRes.payload.liveMetrics.previous;
          gscMetrics = {
            clicks: cur.clicks,
            impressions: cur.impressions,
            ctr: cur.ctr,
            position: cur.position,
            prevClicks: prev ? prev.clicks : null,
            prevImpressions: prev ? prev.impressions : null,
            prevCtr: prev ? prev.ctr : null,
            prevPosition: prev ? prev.position : null,
            startDate: dashRes.payload.dateWindow.startDate,
            endDate: dashRes.payload.dateWindow.endDate,
          };
        }
      }

      const tokenRes = await getGoogleAccessToken(fetchImpl);
      if (tokenRes.ok && tokenRes.data) {
        const origin = getSiteUrl();
        const deadlineMs = options.maxDurationMs ?? DEFAULT_MAX_EXECUTION_MS;
        for (const target of batch) {
          if (Date.now() - startMs >= deadlineMs) {
            if (!sanitizedError) {
              sanitizedError = getSafeErrorMessage('MONITORING_DEADLINE_EXCEEDED');
            }
            break;
          }
          const fullUrl = `${origin}${target.path}`;
          const res: UrlInspectionResult = await inspectUrlIndexStatus(
            tokenRes.data,
            gscConfig.propertyUrl,
            fullUrl,
            fetchImpl
          );
          const previousPersisted = persistedCtx.urlStates[target.path];
          const classification = classifyIndexingObservation(previousPersisted, res);
          const currentCoverage = res.coverageState || 'Unavailable';
          const currentVerdict = res.verdict || (res.ok ? 'UNKNOWN' : 'ERROR');

          inspectionSnapshots.push({
            url: fullUrl,
            path: target.path,
            previousState: classification.previousState,
            currentVerdict,
            currentCoverageState: currentCoverage,
            googleCanonical: res.googleCanonical || null,
            lastCrawlTime: res.lastCrawlTime || null,
            changeType: classification.changeType,
            stateChanged: classification.stateChanged,
            inspectedAt: res.inspectedAt,
            error: res.error || null,
          });

          if (classification.changeType !== 'inspection-failed') {
            updatedUrlStates.push({
              path: target.path,
              lastCoverageState: currentCoverage,
              lastVerdict: currentVerdict,
              lastCrawlTime: res.lastCrawlTime || null,
              googleCanonical: res.googleCanonical || null,
              firstObservedAt: previousPersisted?.firstObservedAt || res.inspectedAt,
              lastObservedAt: res.inspectedAt,
            });
          }
        }
      } else if (!sanitizedError && tokenRes.message) {
        sanitizedError = tokenRes.message;
        gscConnectionStatus = 'error';
      }
    }

    const durationMs = Date.now() - startMs;
    const confirmedImprovements = inspectionSnapshots.filter((s) => s.changeType === 'confirmed-improvement').length;
    const confirmedRegressions = inspectionSnapshots.filter((s) => s.changeType === 'confirmed-regression').length;
    const neutralDiscoveryChanges = inspectionSnapshots.filter((s) => s.changeType === 'discovery-state-changed').length;
    const firstObservations = inspectionSnapshots.filter((s) => s.changeType === 'first-observation').length;
    const inspectionFailures = inspectionSnapshots.filter((s) => s.changeType === 'inspection-failed').length;
    const indexingChanges = confirmedImprovements + confirmedRegressions;
    const lastSuccessAt = sanitizedError ? previousLatest.lastSuccessAt : new Date().toISOString();
    const runStatus: DailyMonitoringSnapshot['status'] = sanitizedError ? 'partial' : 'success';

    const latestStatusNoHistory: Omit<CronMonitoringStatus, 'recentHistory'> = {
      schedulingConfigured: true,
      schedule: '30 3 * * *',
      scheduleDescription: 'Daily at 03:30 UTC (~9:00 AM IST, subject to Vercel Hobby scheduling window)',
      nextExpectedRun: getNextCronRunIso(),
      lastAttemptedAt: attemptedAt,
      lastAttemptStatus: runStatus,
      lastSuccessAt,
      lastDurationMs: durationMs,
      gscConnectionStatus,
      redisConnectionStatus: 'connected',
      storageStatus: 'upstash-redis',
      storageNote: 'Persisted in Upstash Redis (Free Tier) with bounded TTL retention.',
      storageErrorCode: null,
      storageError: null,
      urlsInspected: inspectionSnapshots.length,
      indexingChanges,
      confirmedImprovements,
      confirmedRegressions,
      neutralDiscoveryChanges,
      firstObservations,
      inspectionFailures,
      technicalIssuesDetected: technical.issues.length,
      recommendationsCount,
      queueCursor: nextCursor,
      sanitizedError,
      latestInspections: inspectionSnapshots,
    };

    const existingToday = previousLatest.recentHistory.find((h) => h.date === utcDate);
    const dailySnapshot: DailyMonitoringSnapshot = {
      date: utcDate,
      ranAt: attemptedAt,
      lastSuccessAt,
      durationMs,
      status: runStatus,
      gscConnectionStatus,
      gscMetrics,
      urlsInspected: (existingToday?.urlsInspected ?? 0) + inspectionSnapshots.length,
      confirmedImprovements: (existingToday?.confirmedImprovements ?? 0) + confirmedImprovements,
      confirmedRegressions: (existingToday?.confirmedRegressions ?? 0) + confirmedRegressions,
      neutralDiscoveryChanges: (existingToday?.neutralDiscoveryChanges ?? 0) + neutralDiscoveryChanges,
      firstObservations: (existingToday?.firstObservations ?? 0) + firstObservations,
      inspectionFailures: (existingToday?.inspectionFailures ?? 0) + inspectionFailures,
      indexingChanges: (existingToday?.indexingChanges ?? 0) + indexingChanges,
      technicalIssuesDetected: technical.issues.length,
      recommendationsCount,
      sanitizedError,
    };

    const lockOwnerCheck = await verifyDistributedLockOwnership(
      REDIS_KEYS.LOCK_DAILY_CRON,
      lock.token,
      { fetchImpl }
    );
    if (!lockOwnerCheck.ok || !lockOwnerCheck.data) {
      const diag = createSafeErrorDiagnostic({
        code: lockOwnerCheck.errorCode ?? 'MONITORING_LOCK_CONFLICT',
        operation: 'redis-lock',
        durationMs: Date.now() - startMs,
      });
      logSafeMonitoringError(diag);
      return {
        ok: false,
        unavailable: true,
        status: {
          ...latestStatusNoHistory,
          lastAttemptStatus: 'failed',
          lastSuccessAt: previousLatest.lastSuccessAt,
          redisConnectionStatus: lockOwnerCheck.state,
          storageStatus: lockOwnerCheck.state === 'unconfigured' ? 'unconfigured' : 'unavailable',
          storageErrorCode: diag.code,
          storageError:
            lockOwnerCheck.error ||
            'Distributed lock ownership lost before persistence; aborted to prevent overwriting newer results.',
          storageNote: 'Execution aborted before Redis write because lock ownership was not verified.',
          recentHistory: previousLatest.recentHistory,
        },
        sitemapUrlCount: technical.sitemapUrlCount,
      };
    }

    const persistRes = await persistDailyMonitoringRun(
      {
        date: utcDate,
        latestStatus: latestStatusNoHistory,
        dailySnapshot,
        executionLog: {
          date: utcDate,
          ranAt: attemptedAt,
          durationMs,
          status: runStatus,
          lockTokenPrefix: lock.token.slice(0, 8),
          inspectedPaths: batch.map((b) => b.path),
          sanitizedError,
        },
        technicalAudit: {
          date: utcDate,
          auditedAt: technical.checkedAt,
          auditedPages: technical.pagesAudited,
          sitemapUrlCount: technical.sitemapUrlCount,
          issuesCount: technical.issues.length,
          topIssues: technical.issues.slice(0, 15).map((i) => ({
            url: i.path,
            severity: i.severity,
            issue: i.detail,
          })),
        },
        inspections: inspectionSnapshots,
        updatedUrlStates,
        nextCursor,
      },
      { fetchImpl }
    );

    if (!persistRes.ok) {
      return {
        ok: false,
        unavailable: true,
        status: {
          ...latestStatusNoHistory,
          lastAttemptStatus: 'failed',
          lastSuccessAt: previousLatest.lastSuccessAt,
          redisConnectionStatus: persistRes.state,
          storageStatus: persistRes.state === 'unconfigured' ? 'unconfigured' : 'unavailable',
          storageErrorCode: persistRes.errorCode ?? 'REDIS_PERSISTENCE_FAILED',
          storageError: persistRes.error || getSafeErrorMessage('REDIS_PERSISTENCE_FAILED'),
          storageNote: 'Monitoring run executed, but persistence to Upstash Redis failed.',
          recentHistory: previousLatest.recentHistory,
        },
        sitemapUrlCount: technical.sitemapUrlCount,
      };
    }

    const updatedHistory = [
      dailySnapshot,
      ...previousLatest.recentHistory.filter((h) => h.date !== utcDate),
    ].slice(0, 30);

    return {
      ok: true,
      status: {
        ...latestStatusNoHistory,
        recentHistory: updatedHistory,
      },
      sitemapUrlCount: technical.sitemapUrlCount,
    };
  } catch {
    const diag = createSafeErrorDiagnostic({
      code: 'INTERNAL_MONITORING_ERROR',
      operation: 'cron-run',
      durationMs: Date.now() - startMs,
    });
    logSafeMonitoringError(diag);
    return {
      ok: false,
      status: buildDefaultCronMonitoringStatus({
        lastAttemptedAt: attemptedAt,
        lastAttemptStatus: 'failed',
        lastDurationMs: Date.now() - startMs,
        redisConnectionStatus: 'connected',
        storageStatus: 'upstash-redis',
        storageErrorCode: diag.code,
        sanitizedError: diag.message,
      }),
      sitemapUrlCount: 0,
    };
  } finally {
    await releaseDistributedLock(REDIS_KEYS.LOCK_DAILY_CRON, lock.token, { fetchImpl });
  }
}
