import { createSign } from 'crypto';
import { createSafeErrorDiagnostic, logSafeMonitoringError } from '@/lib/seo-monitoring/safe-errors';

export type DateRangePreset = '7d' | '14d' | '28d' | '90d' | 'custom';

export interface DateRangeWindow {
  preset: DateRangePreset;
  startDate: string;
  endDate: string;
  prevStartDate: string;
  prevEndDate: string;
  days: number;
  reportingDelayDays: number;
}

export interface GscRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface AggregateMetrics {
  clicks: number;
  impressions: number;
  ctr: number; // clicks / impressions (0 when impressions === 0)
  position: number | null; // impression-weighted average position (null when impressions === 0)
}

export interface UrlInspectionResult {
  url: string;
  ok: boolean;
  verdict?: string;
  coverageState?: string;
  googleCanonical?: string;
  userCanonical?: string;
  lastCrawlTime?: string;
  robotsTxtState?: string;
  pageFetchState?: string;
  inspectedAt: string;
  error?: string;
}

export interface GscFetchResult<T> {
  ok: boolean;
  data?: T;
  errorCode?: 'UNCONFIGURED' | 'AUTH_ERROR' | 'PERMISSION_DENIED' | 'QUOTA_EXCEEDED' | 'TIMEOUT' | 'MALFORMED' | 'NETWORK_ERROR' | 'INVALID_RANGE';
  message?: string;
}

const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GSC_REPORTING_DELAY_DAYS = 3;

function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function parseIsoDate(str: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const d = new Date(`${str}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  if (d.toISOString().slice(0, 10) !== str) return null;
  return d;
}

/**
 * Computes complete reporting windows accounting for GSC's typical 3-day finalization delay,
 * plus an equal-duration previous comparable period.
 */
export function resolveDateRangeWindow(
  preset: DateRangePreset,
  customStart?: string | null,
  customEnd?: string | null,
  referenceNow: Date = new Date()
): { window?: DateRangeWindow; error?: string } {
  if (preset === 'custom') {
    if (!customStart || !customEnd) {
      return { error: 'Custom date range requires both startDate and endDate (YYYY-MM-DD).' };
    }
    const s = parseIsoDate(customStart);
    const e = parseIsoDate(customEnd);
    if (!s || !e) {
      return { error: 'Invalid date format. Expected YYYY-MM-DD.' };
    }
    if (s.getTime() > e.getTime()) {
      return { error: 'startDate must be on or before endDate.' };
    }
    const diffDays = Math.round((e.getTime() - s.getTime()) / 86_400_000) + 1;
    if (diffDays > 366) {
      return { error: 'Custom date range cannot exceed 366 days.' };
    }
    const prevEnd = new Date(s.getTime() - 86_400_000);
    const prevStart = new Date(prevEnd.getTime() - (diffDays - 1) * 86_400_000);
    return {
      window: {
        preset,
        startDate: customStart,
        endDate: customEnd,
        prevStartDate: formatIsoDate(prevStart),
        prevEndDate: formatIsoDate(prevEnd),
        days: diffDays,
        reportingDelayDays: GSC_REPORTING_DELAY_DAYS,
      },
    };
  }

  const presetDaysMap: Record<Exclude<DateRangePreset, 'custom'>, number> = {
    '7d': 7,
    '14d': 14,
    '28d': 28,
    '90d': 90,
  };
  const days = presetDaysMap[preset];
  if (!days) {
    return { error: `Unsupported date range preset: ${String(preset)}` };
  }

  const end = new Date(Date.UTC(referenceNow.getUTCFullYear(), referenceNow.getUTCMonth(), referenceNow.getUTCDate()));
  end.setUTCDate(end.getUTCDate() - GSC_REPORTING_DELAY_DAYS);
  const start = new Date(end.getTime() - (days - 1) * 86_400_000);
  const prevEnd = new Date(start.getTime() - 86_400_000);
  const prevStart = new Date(prevEnd.getTime() - (days - 1) * 86_400_000);

  return {
    window: {
      preset,
      startDate: formatIsoDate(start),
      endDate: formatIsoDate(end),
      prevStartDate: formatIsoDate(prevStart),
      prevEndDate: formatIsoDate(prevEnd),
      days,
      reportingDelayDays: GSC_REPORTING_DELAY_DAYS,
    },
  };
}

/**
 * Computes aggregate CTR (clicks / impressions) and impression-weighted average position.
 * Never takes an unweighted average of positions.
 */
export function computeAggregateMetrics(rows: GscRow[]): AggregateMetrics {
  let clicks = 0;
  let impressions = 0;
  let weightedPosSum = 0;

  for (const row of rows) {
    const c = Number.isFinite(row.clicks) ? row.clicks : 0;
    const i = Number.isFinite(row.impressions) ? row.impressions : 0;
    const p = Number.isFinite(row.position) ? row.position : 0;
    clicks += c;
    impressions += i;
    weightedPosSum += p * i;
  }

  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? clicks / impressions : 0,
    position: impressions > 0 ? weightedPosSum / impressions : null,
  };
}

export function classifyPositionBucket(position: number): string {
  if (position <= 3) return '1–3';
  if (position <= 10) return '>3–10';
  if (position <= 20) return '>10–20';
  if (position <= 30) return '>20–30';
  return '>30';
}

export function getGscConfigStatus() {
  const clientEmail = process.env.GSC_CLIENT_EMAIL?.trim() || '';
  const privateKeyRaw = process.env.GSC_PRIVATE_KEY?.trim() || '';
  const propertyUrl = (process.env.GSC_PROPERTY_URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://toolbox-1llw.vercel.app').trim();

  const missingCredentials: string[] = [];
  if (!clientEmail) missingCredentials.push('GSC_CLIENT_EMAIL');
  if (!privateKeyRaw) missingCredentials.push('GSC_PRIVATE_KEY');

  return {
    configured: missingCredentials.length === 0,
    missingCredentials,
    propertyUrl,
    propertyType: propertyUrl.startsWith('sc-domain:') ? 'domain' : 'url-prefix',
  };
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export async function getGoogleAccessToken(
  fetchImpl: typeof fetch = fetch
): Promise<GscFetchResult<string>> {
  const clientEmail = process.env.GSC_CLIENT_EMAIL?.trim();
  const privateKeyRaw = process.env.GSC_PRIVATE_KEY?.trim();

  if (!clientEmail || !privateKeyRaw) {
    return {
      ok: false,
      errorCode: 'UNCONFIGURED',
      message: 'Google Search Console service account credentials are not configured.',
    };
  }

  if (/[\r\n\t\x00-\x1F\x7F\s]/.test(clientEmail)) {
    return {
      ok: false,
      errorCode: 'AUTH_ERROR',
      message: 'Google Search Console service account email format is invalid.',
    };
  }

  const privateKey = privateKeyRaw.replace(/\\n/g, '\n');
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: GSC_SCOPE,
      aud: OAUTH_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  let signature: string;
  try {
    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${claim}`);
    signature = base64UrlEncode(signer.sign(privateKey));
  } catch {
    return {
      ok: false,
      errorCode: 'AUTH_ERROR',
      message: 'Failed to sign service account JWT. Verify GSC_PRIVATE_KEY PEM formatting.',
    };
  }

  try {
    const res = await fetchImpl(OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${header}.${claim}.${signature}`,
      }).toString(),
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      return {
        ok: false,
        errorCode: res.status === 429 ? 'QUOTA_EXCEEDED' : 'AUTH_ERROR',
        message: `Google OAuth token exchange failed with HTTP ${res.status}.`,
      };
    }

    const json = (await res.json()) as { access_token?: string };
    if (!json?.access_token) {
      return {
        ok: false,
        errorCode: 'MALFORMED',
        message: 'Google OAuth response did not include an access_token.',
      };
    }
    return { ok: true, data: json.access_token };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'TimeoutError';
    return {
      ok: false,
      errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      message: isTimeout ? 'Google OAuth request timed out.' : 'Network error contacting Google OAuth endpoint.',
    };
  }
}

export async function querySearchAnalytics(
  accessToken: string,
  propertyUrl: string,
  params: {
    startDate: string;
    endDate: string;
    dimensions: ('date' | 'query' | 'page' | 'country' | 'device')[];
    rowLimit?: number;
  },
  fetchImpl: typeof fetch = fetch
): Promise<GscFetchResult<GscRow[]>> {
  const encodedSite = encodeURIComponent(propertyUrl);
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodedSite}/searchAnalytics/query`;

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        startDate: params.startDate,
        endDate: params.endDate,
        dimensions: params.dimensions,
        rowLimit: params.rowLimit ?? 1000,
      }),
      signal: AbortSignal.timeout(12_000),
    });

    if (res.status === 401) {
      return { ok: false, errorCode: 'AUTH_ERROR', message: 'Google Search Console access token rejected (401).' };
    }
    if (res.status === 403) {
      return {
        ok: false,
        errorCode: 'PERMISSION_DENIED',
        message: `Service account lacks permission for Search Console property "${propertyUrl}".`,
      };
    }
    if (res.status === 429) {
      return { ok: false, errorCode: 'QUOTA_EXCEEDED', message: 'Google Search Console API quota exceeded (429).' };
    }
    if (!res.ok) {
      return { ok: false, errorCode: 'NETWORK_ERROR', message: `Search Console API returned HTTP ${res.status}.` };
    }

    const json = (await res.json()) as { rows?: unknown };
    if (!json || typeof json !== 'object') {
      return { ok: false, errorCode: 'MALFORMED', message: 'Malformed Search Console API response.' };
    }
    if (!Array.isArray(json.rows)) {
      return { ok: true, data: [] };
    }

    const parsedRows: GscRow[] = json.rows
      .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object')
      .map((r) => ({
        keys: Array.isArray(r.keys) ? r.keys.map(String) : [],
        clicks: typeof r.clicks === 'number' ? r.clicks : 0,
        impressions: typeof r.impressions === 'number' ? r.impressions : 0,
        ctr: typeof r.ctr === 'number' ? r.ctr : 0,
        position: typeof r.position === 'number' ? r.position : 0,
      }));

    return { ok: true, data: parsedRows };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'TimeoutError';
    return {
      ok: false,
      errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      message: isTimeout ? 'Search Console API request timed out.' : 'Network error querying Search Console API.',
    };
  }
}

export async function inspectUrlIndexStatus(
  accessToken: string,
  propertyUrl: string,
  inspectionUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<UrlInspectionResult> {
  const inspectedAt = new Date().toISOString();
  try {
    const res = await fetchImpl('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inspectionUrl,
        siteUrl: propertyUrl,
        languageCode: 'en-US',
      }),
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      return {
        url: inspectionUrl,
        ok: false,
        inspectedAt,
        error: `URL Inspection API returned HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as {
      inspectionResult?: {
        indexStatusResult?: {
          verdict?: string;
          coverageState?: string;
          googleCanonical?: string;
          userCanonical?: string;
          lastCrawlTime?: string;
          robotsTxtState?: string;
          pageFetchState?: string;
        };
      };
    };

    const idx = data?.inspectionResult?.indexStatusResult;
    if (!idx) {
      return {
        url: inspectionUrl,
        ok: false,
        inspectedAt,
        error: 'Malformed URL Inspection response.',
      };
    }

    return {
      url: inspectionUrl,
      ok: true,
      verdict: idx.verdict || 'UNKNOWN',
      coverageState: idx.coverageState || 'Unknown',
      googleCanonical: idx.googleCanonical,
      userCanonical: idx.userCanonical,
      lastCrawlTime: idx.lastCrawlTime,
      robotsTxtState: idx.robotsTxtState,
      pageFetchState: idx.pageFetchState,
      inspectedAt,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
    const diag = createSafeErrorDiagnostic({
      code: isTimeout ? 'GSC_UNAVAILABLE' : 'GSC_UNAVAILABLE',
      operation: 'gsc-inspect',
    });
    logSafeMonitoringError(diag);
    return {
      url: inspectionUrl,
      ok: false,
      inspectedAt,
      error: isTimeout
        ? 'URL Inspection request timed out.'
        : 'URL Inspection request failed due to an upstream or network error.',
    };
  }
}
