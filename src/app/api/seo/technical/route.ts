import { NextResponse } from 'next/server';
import { verifyAdminRequest, ADMIN_CACHE_HEADERS } from '@/lib/seo-monitoring/auth';
import { runBoundedTechnicalAudit } from '@/lib/seo-monitoring/technical-monitor';

export async function GET(request: Request) {
  const authError = verifyAdminRequest(request);
  if (authError) return authError;

  const { searchParams } = new URL(request.url);
  const maxPagesRaw = Number(searchParams.get('maxPages') || '8');
  const maxPages = Number.isFinite(maxPagesRaw) ? Math.min(12, Math.max(1, Math.floor(maxPagesRaw))) : 8;

  const audit = await runBoundedTechnicalAudit({ maxPages });
  return NextResponse.json(audit, {
    status: 200,
    headers: ADMIN_CACHE_HEADERS,
  });
}
