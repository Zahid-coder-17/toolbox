import { NextResponse } from 'next/server';
import { verifyAdminRequest, ADMIN_CACHE_HEADERS } from '@/lib/seo-monitoring/auth';
import {
  getGscConfigStatus,
  getGoogleAccessToken,
  inspectUrlIndexStatus,
} from '@/lib/seo-monitoring/gsc-client';
import { isAllowedToolboxUrl } from '@/lib/seo-monitoring/technical-monitor';

const MAX_INSPECT_URLS_PER_REQUEST = 5;

export async function POST(request: Request) {
  const authError = verifyAdminRequest(request);
  if (authError) return authError;

  let body: { urls?: unknown };
  try {
    body = (await request.json()) as { urls?: unknown };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400, headers: ADMIN_CACHE_HEADERS });
  }

  if (!Array.isArray(body.urls) || body.urls.length === 0) {
    return NextResponse.json(
      { error: 'Please provide an array of 1 to 5 ToolBox URLs to inspect.' },
      { status: 400, headers: ADMIN_CACHE_HEADERS }
    );
  }

  if (body.urls.length > MAX_INSPECT_URLS_PER_REQUEST) {
    return NextResponse.json(
      { error: `URL Inspection batch is bounded to ${MAX_INSPECT_URLS_PER_REQUEST} URLs per request to respect API quotas.` },
      { status: 400, headers: ADMIN_CACHE_HEADERS }
    );
  }

  const urls = body.urls.map(String);
  for (const u of urls) {
    if (!isAllowedToolboxUrl(u)) {
      return NextResponse.json(
        { error: `Invalid or non-ToolBox URL rejected (SSRF protection): ${u}` },
        { status: 400, headers: ADMIN_CACHE_HEADERS }
      );
    }
  }

  const config = getGscConfigStatus();
  if (!config.configured) {
    return NextResponse.json(
      {
        configured: false,
        errorCode: 'UNCONFIGURED',
        message: 'Google Search Console service account credentials are required for URL Inspection API.',
        missingCredentials: config.missingCredentials,
        results: [],
      },
      { status: 200, headers: ADMIN_CACHE_HEADERS }
    );
  }

  const tokenRes = await getGoogleAccessToken();
  if (!tokenRes.ok || !tokenRes.data) {
    return NextResponse.json(
      {
        configured: true,
        errorCode: tokenRes.errorCode,
        message: tokenRes.message,
        results: [],
      },
      { status: 200, headers: ADMIN_CACHE_HEADERS }
    );
  }

  const results = [];
  for (const u of urls) {
    results.push(await inspectUrlIndexStatus(tokenRes.data, config.propertyUrl, u));
  }

  return NextResponse.json(
    {
      configured: true,
      propertyUrl: config.propertyUrl,
      inspectedCount: results.length,
      results,
    },
    { status: 200, headers: ADMIN_CACHE_HEADERS }
  );
}
