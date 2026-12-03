import { NextResponse } from 'next/server';
import { verifyAdminRequest, ADMIN_CACHE_HEADERS } from '@/lib/seo-monitoring/auth';
import { DateRangePreset } from '@/lib/seo-monitoring/gsc-client';
import { buildGscDashboardPayload } from '@/lib/seo-monitoring/dashboard-service';

export async function GET(request: Request) {
  const authError = verifyAdminRequest(request);
  if (authError) return authError;

  const { searchParams } = new URL(request.url);
  const rawPreset = (searchParams.get('range') || '28d') as DateRangePreset;
  const customStart = searchParams.get('startDate');
  const customEnd = searchParams.get('endDate');
  const minImprRaw = Number(searchParams.get('minImpressions') || '5');
  const minImpressions = Number.isFinite(minImprRaw) && minImprRaw >= 1 ? Math.floor(minImprRaw) : 5;

  const { status, payload } = await buildGscDashboardPayload({
    preset: rawPreset,
    customStart,
    customEnd,
    minImpressions,
  });

  return NextResponse.json(payload, {
    status,
    headers: ADMIN_CACHE_HEADERS,
  });
}
