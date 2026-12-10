import { getGscConfigStatus } from '@/lib/seo-monitoring/gsc-client';
import {
  SafeMonitoringErrorCode,
  getSafeErrorMessage,
} from '@/lib/seo-monitoring/safe-errors';
import {
  RedisConnectionState,
  executeRedisCommand,
  executeRedisPipeline,
  getRedisConfigStatus,
} from '@/lib/seo-monitoring/redis-client';

export type InspectionChangeType =
  | 'first-observation'
  | 'unchanged'
  | 'confirmed-improvement'
  | 'confirmed-regression'
  | 'discovery-state-changed'
  | 'inspection-failed';

export interface IndexingInspectionSnapshot {
  url: string;
  path: string;
  previousState: string | null;
  currentVerdict: string;
  currentCoverageState: string;
  googleCanonical: string | null;
  lastCrawlTime: string | null;
  changeType: InspectionChangeType;
  stateChanged: boolean;
  inspectedAt: string;
  error: string | null;
}

export interface PersistedUrlState {
  path: string;
  lastCoverageState: string;
  lastVerdict: string;
  lastCrawlTime: string | null;
  googleCanonical: string | null;
  firstObservedAt: string;
  lastObservedAt: string;
}

export interface DailyMonitoringSnapshot {
  date: string;
  ranAt: string;
  lastSuccessAt: string | null;
  durationMs: number;
  status: 'success' | 'partial' | 'failed';
  gscConnectionStatus: 'connected' | 'unconfigured' | 'error';
  gscMetrics: {
    clicks: number;
    impressions: number;
    ctr: number;
    position: number | null;
    prevClicks: number | null;
    prevImpressions: number | null;
    prevCtr: number | null;
    prevPosition: number | null;
    startDate: string;
    endDate: string;
  } | null;
  urlsInspected: number;
  confirmedImprovements: number;
  confirmedRegressions: number;
  neutralDiscoveryChanges?: number;
  firstObservations: number;
  inspectionFailures: number;
  indexingChanges: number;
  technicalIssuesDetected: number;
  recommendationsCount: number;
  sanitizedError: string | null;
}

export interface ExecutionLogRecord {
  date: string;
  ranAt: string;
  durationMs: number;
  status: 'success' | 'partial' | 'failed';
  lockTokenPrefix: string;
  inspectedPaths: string[];
  sanitizedError: string | null;
}

export interface TechnicalAuditRecord {
  date: string;
  auditedAt: string;
  auditedPages: number;
  sitemapUrlCount: number;
  issuesCount: number;
  topIssues: { url: string; severity: string; issue: string }[];
}

export interface CronMonitoringStatus {
  schedulingConfigured: boolean;
  schedule: string;
  scheduleDescription: string;
  nextExpectedRun: string;
  lastAttemptedAt: string | null;
  lastAttemptStatus?: 'success' | 'partial' | 'failed' | 'unavailable';
  lastSuccessAt: string | null;
  lastDurationMs: number | null;
  gscConnectionStatus: 'connected' | 'unconfigured' | 'error';
  redisConnectionStatus: RedisConnectionState;
  storageStatus: 'upstash-redis' | 'unconfigured' | 'unavailable';
  storageNote: string;
  storageErrorCode: SafeMonitoringErrorCode | null;
  storageError: string | null;
  urlsInspected: number;
  indexingChanges: number;
  confirmedImprovements: number;
  confirmedRegressions: number;
  neutralDiscoveryChanges?: number;
  firstObservations: number;
  inspectionFailures: number;
  technicalIssuesDetected: number | null;
  recommendationsCount: number;
  queueCursor: number;
  sanitizedError: string | null;
  latestInspections: IndexingInspectionSnapshot[];
  recentHistory: DailyMonitoringSnapshot[];
}

export const REDIS_RETENTION_SECONDS = {
  LOCK_TTL: 300, // 5 minutes
  DAILY_SNAPSHOT: 365 * 86_400, // 365 days
  EXECUTION_LOG: 90 * 86_400, // 90 days
  TECHNICAL_AUDIT: 90 * 86_400, // 90 days
  INSPECTION_HISTORY: 180 * 86_400, // 180 days
} as const;

export const REDIS_KEYS = {
  LOCK_DAILY_CRON: 'toolbox:seo:v1:lock:daily-cron',
  STATUS_LATEST: 'toolbox:seo:v1:status:latest',
  QUEUE_CURSOR: 'toolbox:seo:v1:queue:cursor',
  URL_STATES_HASH: 'toolbox:seo:v1:url-states',
  DAILY_INDEX: 'toolbox:seo:v1:daily:index',
  EXEC_INDEX: 'toolbox:seo:v1:exec:index',
  dailyKey: (date: string) => `toolbox:seo:v1:daily:${date}`,
  execKey: (date: string) => `toolbox:seo:v1:exec:${date}`,
  techKey: (date: string) => `toolbox:seo:v1:tech:${date}`,
  inspectKey: (date: string) => `toolbox:seo:v1:inspect:${date}`,
} as const;

export function getNextCronRunIso(now: Date = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 3, 30, 0, 0));
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next.toISOString();
}

export function buildDefaultCronMonitoringStatus(
  overrides: Partial<CronMonitoringStatus> = {}
): CronMonitoringStatus {
  const gsc = getGscConfigStatus();
  const redis = getRedisConfigStatus();
  const redisState: RedisConnectionState = !redis.configured
    ? 'unconfigured'
    : !redis.validConfig
    ? 'unavailable'
    : 'unavailable';

  return {
    schedulingConfigured: true,
    schedule: '30 3 * * *',
    scheduleDescription: 'Daily at 03:30 UTC (~9:00 AM IST, subject to Vercel Hobby scheduling window)',
    nextExpectedRun: getNextCronRunIso(),
    lastAttemptedAt: null,
    lastAttemptStatus: undefined,
    lastSuccessAt: null,
    lastDurationMs: null,
    gscConnectionStatus: gsc.configured ? 'connected' : 'unconfigured',
    redisConnectionStatus: redisState,
    storageStatus: redisState === 'unconfigured' ? 'unconfigured' : 'unavailable',
    storageNote:
      redisState === 'unconfigured'
        ? 'Upstash Redis credentials (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN) are not configured.'
        : 'Upstash Redis connection has not been verified yet.',
    storageErrorCode: redis.configErrorCode,
    storageError: redis.configError,
    urlsInspected: 0,
    indexingChanges: 0,
    confirmedImprovements: 0,
    confirmedRegressions: 0,
    neutralDiscoveryChanges: 0,
    firstObservations: 0,
    inspectionFailures: 0,
    technicalIssuesDetected: null,
    recommendationsCount: 0,
    queueCursor: 0,
    sanitizedError: null,
    latestInspections: [],
    recentHistory: [],
    ...overrides,
  };
}

function safeParseJson<T>(raw: unknown): T | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Loads persisted monitoring status and bounded daily history from Upstash Redis.
 */
export async function loadCronMonitoringStatus(
  options: { fetchImpl?: typeof fetch; historyLimit?: number } = {}
): Promise<CronMonitoringStatus> {
  const base = buildDefaultCronMonitoringStatus();
  const config = getRedisConfigStatus();

  if (!config.configured) {
    return base;
  }
  if (!config.validConfig) {
    return {
      ...base,
      redisConnectionStatus: 'unavailable',
      storageStatus: 'unavailable',
      storageErrorCode: 'REDIS_INVALID_CONFIGURATION',
      storageError: config.configError || getSafeErrorMessage('REDIS_INVALID_CONFIGURATION'),
      storageNote: getSafeErrorMessage('REDIS_INVALID_CONFIGURATION'),
    };
  }

  const historyLimit = Math.max(1, Math.min(90, options.historyLimit ?? 30));
  const readPipe = await executeRedisPipeline(
    [
      ['GET', REDIS_KEYS.STATUS_LATEST],
      ['GET', REDIS_KEYS.QUEUE_CURSOR],
      ['ZREVRANGE', REDIS_KEYS.DAILY_INDEX, 0, historyLimit - 1],
    ],
    { fetchImpl: options.fetchImpl, operation: 'redis-read' }
  );

  if (!readPipe.ok || !readPipe.data) {
    return {
      ...base,
      redisConnectionStatus: readPipe.state,
      storageStatus: readPipe.state === 'unconfigured' ? 'unconfigured' : 'unavailable',
      storageErrorCode: readPipe.errorCode ?? 'REDIS_UNAVAILABLE',
      storageError: readPipe.error || getSafeErrorMessage('REDIS_UNAVAILABLE'),
      storageNote: 'Upstash Redis is unreachable; persisted monitoring state could not be loaded.',
    };
  }

  const [rawLatest, rawCursor, rawDates] = readPipe.data;
  const parsedLatest = safeParseJson<Partial<CronMonitoringStatus>>(rawLatest);
  const parsedCursor = typeof rawCursor === 'string' && /^\d+$/.test(rawCursor) ? Number(rawCursor) : 0;

  let recentHistory: DailyMonitoringSnapshot[] = [];
  if (Array.isArray(rawDates) && rawDates.length > 0) {
    const validDates = rawDates.filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d));
    if (validDates.length > 0) {
      const mgetRes = await executeRedisCommand<unknown[]>(
        ['MGET', ...validDates.map((d) => REDIS_KEYS.dailyKey(d))],
        { fetchImpl: options.fetchImpl }
      );
      if (mgetRes.ok && Array.isArray(mgetRes.data)) {
        recentHistory = mgetRes.data
          .map((item) => safeParseJson<DailyMonitoringSnapshot>(item))
          .filter((item): item is DailyMonitoringSnapshot => item !== null);
      }
    }
  }

  return {
    ...base,
    ...(parsedLatest ?? {}),
    neutralDiscoveryChanges:
      parsedLatest && 'neutralDiscoveryChanges' in parsedLatest
        ? parsedLatest.neutralDiscoveryChanges
        : parsedLatest
        ? undefined
        : base.neutralDiscoveryChanges,
    nextExpectedRun: getNextCronRunIso(),
    gscConnectionStatus: base.gscConnectionStatus,
    redisConnectionStatus: 'connected',
    storageStatus: 'upstash-redis',
    storageErrorCode: null,
    storageError: null,
    storageNote: 'Persisted in Upstash Redis (Free Tier) with bounded TTL retention.',
    queueCursor: parsedLatest?.queueCursor ?? parsedCursor,
    recentHistory,
  };
}

/**
 * Loads persisted per-URL indexing states and the rotating inspection queue cursor from Redis.
 */
export async function loadPersistedInspectionContext(
  options: { fetchImpl?: typeof fetch } = {}
): Promise<{
  ok: boolean;
  state: RedisConnectionState;
  cursor: number;
  urlStates: Record<string, PersistedUrlState>;
  errorCode?: SafeMonitoringErrorCode;
  error?: string;
}> {
  const pipeRes = await executeRedisPipeline(
    [
      ['GET', REDIS_KEYS.QUEUE_CURSOR],
      ['HGETALL', REDIS_KEYS.URL_STATES_HASH],
    ],
    { fetchImpl: options.fetchImpl, operation: 'redis-read' }
  );

  if (!pipeRes.ok || !pipeRes.data) {
    return {
      ok: false,
      state: pipeRes.state,
      cursor: 0,
      urlStates: {},
      errorCode: pipeRes.errorCode,
      error: pipeRes.error,
    };
  }

  const [rawCursor, rawHash] = pipeRes.data;
  const cursor = typeof rawCursor === 'string' && /^\d+$/.test(rawCursor) ? Number(rawCursor) : 0;
  const urlStates: Record<string, PersistedUrlState> = {};

  if (Array.isArray(rawHash)) {
    for (let i = 0; i + 1 < rawHash.length; i += 2) {
      const pathKey = rawHash[i];
      const rawVal = rawHash[i + 1];
      if (typeof pathKey === 'string') {
        const parsed = safeParseJson<PersistedUrlState>(rawVal);
        if (parsed) {
          urlStates[pathKey] = parsed;
        }
      }
    }
  } else if (rawHash && typeof rawHash === 'object') {
    for (const [pathKey, rawVal] of Object.entries(rawHash as Record<string, unknown>)) {
      const parsed = safeParseJson<PersistedUrlState>(rawVal);
      if (parsed) {
        urlStates[pathKey] = parsed;
      }
    }
  }

  return {
    ok: true,
    state: 'connected',
    cursor,
    urlStates,
  };
}

/**
 * Persists a completed monitoring run atomically via a single Redis pipeline.
 * Never reports success when Redis persistence fails.
 */
export async function persistDailyMonitoringRun(
  params: {
    date: string;
    latestStatus: Omit<CronMonitoringStatus, 'recentHistory'>;
    dailySnapshot: DailyMonitoringSnapshot;
    executionLog: ExecutionLogRecord;
    technicalAudit: TechnicalAuditRecord;
    inspections: IndexingInspectionSnapshot[];
    updatedUrlStates: PersistedUrlState[];
    nextCursor: number;
  },
  options: { fetchImpl?: typeof fetch } = {}
): Promise<{ ok: boolean; state: RedisConnectionState; errorCode?: SafeMonitoringErrorCode; error?: string }> {
  const dayScore = Date.parse(`${params.date}T00:00:00.000Z`) || Date.now();
  const commands: (string | number)[][] = [
    ['SET', REDIS_KEYS.STATUS_LATEST, JSON.stringify(params.latestStatus)],
    ['SET', REDIS_KEYS.QUEUE_CURSOR, String(params.nextCursor)],
    [
      'SET',
      REDIS_KEYS.dailyKey(params.date),
      JSON.stringify(params.dailySnapshot),
      'EX',
      REDIS_RETENTION_SECONDS.DAILY_SNAPSHOT,
    ],
    ['ZADD', REDIS_KEYS.DAILY_INDEX, dayScore, params.date],
    ['ZREMRANGEBYRANK', REDIS_KEYS.DAILY_INDEX, 0, -366],
    [
      'SET',
      REDIS_KEYS.execKey(params.date),
      JSON.stringify(params.executionLog),
      'EX',
      REDIS_RETENTION_SECONDS.EXECUTION_LOG,
    ],
    ['ZADD', REDIS_KEYS.EXEC_INDEX, dayScore, params.date],
    ['ZREMRANGEBYRANK', REDIS_KEYS.EXEC_INDEX, 0, -91],
    [
      'SET',
      REDIS_KEYS.techKey(params.date),
      JSON.stringify(params.technicalAudit),
      'EX',
      REDIS_RETENTION_SECONDS.TECHNICAL_AUDIT,
    ],
    [
      'SET',
      REDIS_KEYS.inspectKey(params.date),
      JSON.stringify(params.inspections),
      'EX',
      REDIS_RETENTION_SECONDS.INSPECTION_HISTORY,
    ],
  ];

  if (params.updatedUrlStates.length > 0) {
    const hsetArgs: (string | number)[] = ['HSET', REDIS_KEYS.URL_STATES_HASH];
    for (const st of params.updatedUrlStates) {
      hsetArgs.push(st.path, JSON.stringify(st));
    }
    commands.push(hsetArgs);
  }

  const pipeRes = await executeRedisPipeline(commands, { fetchImpl: options.fetchImpl, operation: 'redis-write' });
  if (!pipeRes.ok) {
    return {
      ok: false,
      state: pipeRes.state,
      errorCode: pipeRes.errorCode ?? 'REDIS_PERSISTENCE_FAILED',
      error: pipeRes.error || getSafeErrorMessage('REDIS_PERSISTENCE_FAILED'),
    };
  }

  return { ok: true, state: 'connected' };
}
