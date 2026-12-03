import { getSiteUrl } from '@/lib/seo';
import sitemap from '@/app/sitemap';

export interface TechnicalIssue {
  path: string;
  type:
    | 'HTTP_ERROR'
    | 'MISSING_TITLE'
    | 'MISSING_DESCRIPTION'
    | 'DUPLICATE_TITLE'
    | 'DUPLICATE_DESCRIPTION'
    | 'MISSING_CANONICAL'
    | 'WRONG_CANONICAL'
    | 'NOINDEX_DETECTED'
    | 'MISSING_H1'
    | 'MULTIPLE_H1'
    | 'DUPLICATE_BREADCRUMB_SCHEMA';
  severity: 'High' | 'Medium';
  detail: string;
}

export interface TechnicalAuditSummary {
  origin: string;
  checkedAt: string;
  sitemapUrlCount: number;
  sitemapHasDuplicates: boolean;
  sitemapContainsAdminOrApi: boolean;
  pagesAudited: number;
  totalConfiguredPages: number;
  isBoundedSample: boolean;
  issues: TechnicalIssue[];
}

/**
 * Validates that a target URL belongs strictly to the approved ToolBox origin (SSRF protection).
 */
export function isAllowedToolboxUrl(candidateUrl: string, allowedOrigin: string = getSiteUrl()): boolean {
  try {
    const parsed = new URL(candidateUrl);
    const base = new URL(allowedOrigin);
    if (parsed.username !== '' || parsed.password !== '') {
      return false;
    }
    return parsed.origin === base.origin && (parsed.protocol === 'https:' || parsed.protocol === 'http:');
  } catch {
    return false;
  }
}

/**
 * Prevents spreadsheet formula injection (CSV Injection) when exporting to Excel/Google Sheets.
 */
export function escapeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  // Prefix dangerous leading characters (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvDocument(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\n');
}

/**
 * Inspects HTML string for core Technical SEO invariants.
 */
export function inspectHtmlSeo(path: string, expectedCanonical: string, html: string): {
  title: string;
  description: string;
  issues: TechnicalIssue[];
} {
  const issues: TechnicalIssue[] = [];
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]?.replace(/\s+/g, ' ').trim() || '';
  const desc =
    (
      html.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']*)["']/i) ||
      html.match(/<meta[^>]*content=["']([^"']*)["'][^>]*name=["']description["']/i) ||
      []
    )[1]?.trim() || '';
  const canonical =
    (
      html.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']*)["']/i) ||
      html.match(/<link[^>]*href=["']([^"']*)["'][^>]*rel=["']canonical["']/i) ||
      []
    )[1]?.trim() || '';
  const robots =
    (
      html.match(/<meta[^>]*name=["']robots["'][^>]*content=["']([^"']*)["']/i) ||
      html.match(/<meta[^>]*content=["']([^"']*)["'][^>]*name=["']robots["']/i) ||
      []
    )[1]?.toLowerCase() || '';

  const h1Matches = html.match(/<h1[\s>]/gi) || [];
  const jsonLdScripts = Array.from(html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi));
  let breadcrumbCount = 0;
  for (const m of jsonLdScripts) {
    try {
      const parsed = JSON.parse(m[1]) as { '@type'?: string };
      if (parsed['@type'] === 'BreadcrumbList') breadcrumbCount++;
    } catch {
      // Ignore unparseable JSON-LD here
    }
  }

  if (!title) issues.push({ path, type: 'MISSING_TITLE', severity: 'High', detail: 'Missing <title> tag.' });
  if (!desc) issues.push({ path, type: 'MISSING_DESCRIPTION', severity: 'Medium', detail: 'Missing meta description.' });
  if (!canonical) {
    issues.push({ path, type: 'MISSING_CANONICAL', severity: 'High', detail: 'Missing canonical link.' });
  } else if (canonical !== expectedCanonical) {
    issues.push({ path, type: 'WRONG_CANONICAL', severity: 'High', detail: `Canonical "${canonical}" != "${expectedCanonical}".` });
  }
  if (robots.includes('noindex')) {
    issues.push({ path, type: 'NOINDEX_DETECTED', severity: 'High', detail: `Unexpected robots="${robots}".` });
  }
  if (h1Matches.length === 0) {
    issues.push({ path, type: 'MISSING_H1', severity: 'High', detail: 'Missing primary <h1> heading.' });
  } else if (h1Matches.length > 1) {
    issues.push({ path, type: 'MULTIPLE_H1', severity: 'Medium', detail: `Found ${h1Matches.length} <h1> headings.` });
  }
  if (breadcrumbCount > 1) {
    issues.push({ path, type: 'DUPLICATE_BREADCRUMB_SCHEMA', severity: 'Medium', detail: `Found ${breadcrumbCount} BreadcrumbList schemas.` });
  }

  return { title, description: desc, issues };
}

/**
 * Runs a bounded SSRF-safe technical SEO check on up to `maxPages` (default 8) priority/representative URLs
 * from the live sitemap, keeping serverless execution fast and bounded.
 */
export async function runBoundedTechnicalAudit(
  options: { maxPages?: number; fetchImpl?: typeof fetch } = {}
): Promise<TechnicalAuditSummary> {
  const origin = getSiteUrl();
  const maxPages = Math.min(12, Math.max(1, options.maxPages ?? 8));
  const fetchImpl = options.fetchImpl ?? fetch;

  const entries = sitemap();
  const urls = entries.map((e) => e.url);
  const uniqueUrls = new Set(urls);
  const sitemapHasDuplicates = uniqueUrls.size !== urls.length;
  const sitemapContainsAdminOrApi = urls.some((u) => u.includes('/admin') || u.includes('/api/'));

  const priorityPaths = [
    '/',
    '/tools/image/image-resizer',
    '/tools/text/character-counter',
    '/tools/pdf/pdf-compressor',
    '/tools/text/text-diff-checker',
    '/category/text',
    '/blog',
    '/blog/how-to-resize-image-in-pixels',
  ];

  const sampleUrls = priorityPaths
    .map((p) => (p === '/' ? origin : `${origin}${p}`))
    .filter((u) => isAllowedToolboxUrl(u, origin))
    .slice(0, maxPages);

  const issues: TechnicalIssue[] = [];
  const seenTitles = new Map<string, string>();
  const seenDescs = new Map<string, string>();

  const results = await Promise.all(
    sampleUrls.map(async (targetUrl) => {
      const routePath = new URL(targetUrl).pathname || '/';
      try {
        const res = await fetchImpl(targetUrl, {
          headers: { 'User-Agent': 'ToolBox-Technical-Monitor/1.0' },
          redirect: 'manual',
          signal: AbortSignal.timeout(6_000),
        });
        if (!res.ok) {
          return {
            path: routePath,
            title: '',
            description: '',
            issues: [{ path: routePath, type: 'HTTP_ERROR' as const, severity: 'High' as const, detail: `HTTP ${res.status}` }],
          };
        }
        const html = (await res.text()).slice(0, 500_000); // 500 KB response cap
        return { path: routePath, ...inspectHtmlSeo(routePath, targetUrl, html) };
      } catch (err) {
        return {
          path: routePath,
          title: '',
          description: '',
          issues: [
            {
              path: routePath,
              type: 'HTTP_ERROR' as const,
              severity: 'High' as const,
              detail: err instanceof Error ? err.message : 'Fetch error',
            },
          ],
        };
      }
    })
  );

  for (const r of results) {
    issues.push(...r.issues);
    if (r.title) {
      if (seenTitles.has(r.title)) {
        issues.push({
          path: r.path,
          type: 'DUPLICATE_TITLE',
          severity: 'Medium',
          detail: `Title matches ${seenTitles.get(r.title)}`,
        });
      } else {
        seenTitles.set(r.title, r.path);
      }
    }
    if (r.description) {
      if (seenDescs.has(r.description)) {
        issues.push({
          path: r.path,
          type: 'DUPLICATE_DESCRIPTION',
          severity: 'Medium',
          detail: `Description matches ${seenDescs.get(r.description)}`,
        });
      } else {
        seenDescs.set(r.description, r.path);
      }
    }
  }

  return {
    origin,
    checkedAt: new Date().toISOString(),
    sitemapUrlCount: urls.length,
    sitemapHasDuplicates,
    sitemapContainsAdminOrApi,
    pagesAudited: results.length,
    totalConfiguredPages: urls.length,
    isBoundedSample: results.length < urls.length,
    issues,
  };
}
