import { getGscConfigStatus } from '@/lib/seo-monitoring/gsc-client';

export interface IndexingInspectionSnapshot {
  url: string;
  path: string;
  previousState: string;
  currentVerdict: string;
  currentCoverageState: string;
  googleCanonical: string | null;
  lastCrawlTime: string | null;
  stateChanged: boolean;
  inspectedAt: string;
  error: string | null;
}

export interface CronMonitoringStatus {
  schedulingConfigured: boolean;
  schedule: string;
  scheduleDescription: string;
  nextExpectedRun: string;
  lastAttemptedAt: string | null;
  lastSuccessAt: string | null;
  lastDurationMs: number | null;
  gscConnectionStatus: 'connected' | 'unconfigured' | 'error';
  urlsInspected: number;
  indexingChanges: number;
  technicalIssuesDetected: number | null;
  recommendationsCount: number;
  storageStatus: 'ephemeral-in-memory';
  storageNote: string;
  sanitizedError: string | null;
  latestInspections: IndexingInspectionSnapshot[];
}

export function getNextCronRunIso(now: Date = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 3, 30, 0, 0));
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next.toISOString();
}

const statusStore: {
  isCronRunning: boolean;
  latest: Omit<CronMonitoringStatus, 'nextExpectedRun' | 'gscConnectionStatus'>;
} = {
  isCronRunning: false,
  latest: {
    schedulingConfigured: true,
    schedule: '30 3 * * *',
    scheduleDescription: 'Daily at 03:30 UTC (~9:00 AM IST, subject to Vercel Hobby scheduling window)',
    lastAttemptedAt: null,
    lastSuccessAt: null,
    lastDurationMs: null,
    urlsInspected: 0,
    indexingChanges: 0,
    technicalIssuesDetected: null,
    recommendationsCount: 0,
    storageStatus: 'ephemeral-in-memory',
    storageNote:
      'Vercel serverless functions use ephemeral in-memory state; execution history does not persist across cold starts or multiple instances.',
    sanitizedError: null,
    latestInspections: [],
  },
};

export function getCronMonitoringStatus(): CronMonitoringStatus {
  const gsc = getGscConfigStatus();
  return {
    ...statusStore.latest,
    nextExpectedRun: getNextCronRunIso(),
    gscConnectionStatus: gsc.configured ? 'connected' : 'unconfigured',
  };
}

export function setCronRunningFlag(running: boolean): void {
  statusStore.isCronRunning = running;
}

export function isCronRunningFlag(): boolean {
  return statusStore.isCronRunning;
}

export function updateCronMonitoringStatus(
  patch: Partial<Omit<CronMonitoringStatus, 'nextExpectedRun' | 'gscConnectionStatus'>>
): void {
  statusStore.latest = { ...statusStore.latest, ...patch };
}
