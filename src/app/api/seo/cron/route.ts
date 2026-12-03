import { NextResponse } from 'next/server';
import { safeCompare } from '@/middleware';
import { verifyAdminRequest, ADMIN_CACHE_HEADERS } from '@/lib/seo-monitoring/auth';
import { runBoundedTechnicalAudit } from '@/lib/seo-monitoring/technical-monitor';
import { getGscConfigStatus } from '@/lib/seo-monitoring/gsc-client';

let lastCronRunIso: string | null = null;
let isCronRunning = false;

/**
 * Authenticated scheduled monitoring endpoint.
 * Accepts either Vercel Cron Bearer CRON_SECRET or HTTP Basic Auth.
 * Vercel Hobby plans support daily cron triggers; Pro supports higher frequency.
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

  if (isCronRunning) {
    return NextResponse.json(
      { ok: false, error: 'A scheduled monitoring run is already in progress.' },
      { status: 409, headers: ADMIN_CACHE_HEADERS }
    );
  }

  isCronRunning = true;
  try {
    const gscStatus = getGscConfigStatus();
    const technical = await runBoundedTechnicalAudit({ maxPages: 8 });
    lastCronRunIso = new Date().toISOString();

    return NextResponse.json(
      {
        ok: true,
        ranAt: lastCronRunIso,
        gscConfigured: gscStatus.configured,
        sitemapUrlCount: technical.sitemapUrlCount,
        issuesFound: technical.issues.length,
        note: 'Vercel serverless functions have an ephemeral filesystem; persist external snapshots via GSC/analytics or manual exports.',
      },
      { status: 200, headers: ADMIN_CACHE_HEADERS }
    );
  } finally {
    isCronRunning = false;
  }
}

export async function GET(request: Request) {
  return handleScheduledRun(request);
}

export async function POST(request: Request) {
  return handleScheduledRun(request);
}
