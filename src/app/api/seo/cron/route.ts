import { NextResponse } from 'next/server';
import { safeCompare } from '@/middleware';
import { verifyAdminRequest, ADMIN_CACHE_HEADERS } from '@/lib/seo-monitoring/auth';
import { runDailySeoMonitoring } from '@/lib/seo-monitoring/cron-service';

/**
 * Authenticated scheduled monitoring endpoint.
 * Accepts either Vercel Cron Bearer CRON_SECRET or HTTP Basic Auth.
 * Configured in vercel.json at "30 3 * * *" (daily ~9:00 AM IST).
 */
async function handleScheduledRun(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get('authorization') || '';

  let authorized = false;
  if (cronSecret && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (safeCompare(token, cronSecret)) {
      authorized = true;
    }
  }

  if (!authorized) {
    const basicErr = verifyAdminRequest(request);
    if (basicErr) return basicErr;
  }

  const result = await runDailySeoMonitoring();
  if (result.conflict) {
    return NextResponse.json(
      { ok: false, error: 'A scheduled monitoring run is already in progress.' },
      { status: 409, headers: ADMIN_CACHE_HEADERS }
    );
  }

  const httpStatus = result.unavailable || !result.ok ? 503 : 200;
  const safeFailureMessage =
    httpStatus !== 200
      ? result.status.storageError || result.status.sanitizedError || 'Scheduled monitoring run failed.'
      : undefined;

  return NextResponse.json(
    {
      ok: result.ok,
      error: safeFailureMessage,
      ranAt: result.status.lastAttemptedAt,
      lastAttemptStatus: result.status.lastAttemptStatus,
      lastSuccessAt: result.status.lastSuccessAt,
      durationMs: result.status.lastDurationMs,
      gscConfigured: result.status.gscConnectionStatus !== 'unconfigured',
      gscConnectionStatus: result.status.gscConnectionStatus,
      redisConnectionStatus: result.status.redisConnectionStatus,
      storageStatus: result.status.storageStatus,
      storageErrorCode: result.status.storageErrorCode,
      storageError: result.status.storageError,
      sitemapUrlCount: result.sitemapUrlCount,
      urlsInspected: result.status.urlsInspected,
      indexingChanges: result.status.indexingChanges,
      confirmedImprovements: result.status.confirmedImprovements,
      confirmedRegressions: result.status.confirmedRegressions,
      firstObservations: result.status.firstObservations,
      inspectionFailures: result.status.inspectionFailures,
      queueCursor: result.status.queueCursor,
      issuesFound: result.status.technicalIssuesDetected ?? 0,
      recommendationsCount: result.status.recommendationsCount,
      note: result.status.storageNote,
      sanitizedError: result.status.sanitizedError,
    },
    { status: httpStatus, headers: ADMIN_CACHE_HEADERS }
  );
}

export async function GET(request: Request) {
  return handleScheduledRun(request);
}

export async function POST(request: Request) {
  return handleScheduledRun(request);
}
