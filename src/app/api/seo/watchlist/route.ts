import { NextResponse } from 'next/server';
import { verifyAdminRequest, ADMIN_CACHE_HEADERS } from '@/lib/seo-monitoring/auth';
import {
  addWatchlistQuery,
  loadWatchlist,
  removeWatchlistQuery,
} from '@/lib/seo-monitoring/ranking-tracker';

function verifySameOrigin(request: Request): NextResponse | null {
  let reqUrl: URL;
  try {
    reqUrl = new URL(request.url);
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid request URL.' },
      { status: 400, headers: ADMIN_CACHE_HEADERS }
    );
  }

  const origin = request.headers.get('origin');
  if (origin !== null) {
    try {
      const originUrl = new URL(origin);
      if (originUrl.host !== reqUrl.host || originUrl.protocol !== reqUrl.protocol) {
        return NextResponse.json(
          { ok: false, error: 'Cross-origin watchlist modification rejected.' },
          { status: 403, headers: ADMIN_CACHE_HEADERS }
        );
      }
      return null;
    } catch {
      return NextResponse.json(
        { ok: false, error: 'Invalid Origin header.' },
        { status: 403, headers: ADMIN_CACHE_HEADERS }
      );
    }
  }

  const referer = request.headers.get('referer');
  if (referer !== null) {
    try {
      const refUrl = new URL(referer);
      if (refUrl.host !== reqUrl.host || refUrl.protocol !== reqUrl.protocol) {
        return NextResponse.json(
          { ok: false, error: 'Cross-origin Referer rejected.' },
          { status: 403, headers: ADMIN_CACHE_HEADERS }
        );
      }
    } catch {
      return NextResponse.json(
        { ok: false, error: 'Invalid Referer header.' },
        { status: 403, headers: ADMIN_CACHE_HEADERS }
      );
    }
  }

  return null;
}

export async function GET(request: Request) {
  const authError = verifyAdminRequest(request);
  if (authError) return authError;

  const res = await loadWatchlist();
  const status = res.ok ? 200 : res.state === 'unconfigured' || res.state === 'unavailable' ? 503 : 400;
  return NextResponse.json(
    { ok: res.ok, state: res.state, entries: res.entries, error: res.error },
    { status, headers: ADMIN_CACHE_HEADERS }
  );
}

export async function POST(request: Request) {
  const authError = verifyAdminRequest(request);
  if (authError) return authError;

  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  let body: { query?: unknown; targetPath?: unknown; notes?: unknown };
  try {
    body = (await request.json()) as { query?: unknown; targetPath?: unknown; notes?: unknown };
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.' },
      { status: 400, headers: ADMIN_CACHE_HEADERS }
    );
  }

  if (typeof body.query !== 'string' || body.query.trim() === '') {
    return NextResponse.json(
      { ok: false, error: 'A non-empty query string is required.' },
      { status: 400, headers: ADMIN_CACHE_HEADERS }
    );
  }

  const res = await addWatchlistQuery({
    query: body.query,
    targetPath: typeof body.targetPath === 'string' ? body.targetPath : null,
    notes: typeof body.notes === 'string' ? body.notes : '',
  });

  if (!res.ok) {
    const status = res.state === 'unconfigured' || res.state === 'unavailable' ? 503 : 400;
    return NextResponse.json(
      { ok: false, state: res.state, error: res.error },
      { status, headers: ADMIN_CACHE_HEADERS }
    );
  }

  return NextResponse.json(
    { ok: true, state: res.state, entry: res.entry },
    { status: 200, headers: ADMIN_CACHE_HEADERS }
  );
}

export async function DELETE(request: Request) {
  const authError = verifyAdminRequest(request);
  if (authError) return authError;

  const csrfError = verifySameOrigin(request);
  if (csrfError) return csrfError;

  const { searchParams } = new URL(request.url);
  const query = searchParams.get('query') || '';
  if (!query.trim()) {
    return NextResponse.json(
      { ok: false, error: 'Query parameter is required.' },
      { status: 400, headers: ADMIN_CACHE_HEADERS }
    );
  }

  const res = await removeWatchlistQuery(query);
  if (!res.ok) {
    const status = res.state === 'unconfigured' || res.state === 'unavailable' ? 503 : 400;
    return NextResponse.json(
      { ok: false, state: res.state, error: res.error },
      { status, headers: ADMIN_CACHE_HEADERS }
    );
  }

  return NextResponse.json(
    { ok: true, state: res.state, removed: res.removed },
    { status: 200, headers: ADMIN_CACHE_HEADERS }
  );
}
