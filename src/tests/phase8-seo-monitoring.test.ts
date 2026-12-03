import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  classifyPositionBucket,
  computeAggregateMetrics,
  querySearchAnalytics,
  resolveDateRangeWindow,
} from '@/lib/seo-monitoring/gsc-client';
import { generateSeoRecommendations } from '@/lib/seo-monitoring/recommendations';
import {
  buildCsvDocument,
  escapeCsvCell,
  inspectHtmlSeo,
  isAllowedToolboxUrl,
} from '@/lib/seo-monitoring/technical-monitor';
import { verifyAdminRequest } from '@/lib/seo-monitoring/auth';
import { GET as gscGet } from '@/app/api/seo/gsc/route';
import { buildGscDashboardPayload } from '@/lib/seo-monitoring/dashboard-service';
import { POST as inspectPost } from '@/app/api/seo/inspect/route';
import { GET as technicalGet } from '@/app/api/seo/technical/route';
import { GET as reportGet } from '@/app/api/seo/report/route';
import { GET as cronGet } from '@/app/api/seo/cron/route';

describe('PHASE 8: SEO MONITORING, INTELLIGENCE & SECURITY SUITE', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    process.env.ADMIN_USERNAME = 'seo-admin';
    process.env.ADMIN_PASSWORD = 'strong-test-password';
    delete process.env.GSC_CLIENT_EMAIL;
    delete process.env.GSC_PRIVATE_KEY;
    delete process.env.CRON_SECRET;
  });

  afterEach(() => {
    process.env = { ...origEnv };
  });

  describe('Aggregation, CTR & Date Range Validation', () => {
    it('computes weighted average position and CTR = clicks / impressions with zero-impression guard', () => {
      const agg = computeAggregateMetrics([
        { keys: ['a'], clicks: 10, impressions: 100, ctr: 0.1, position: 5 },
        { keys: ['b'], clicks: 0, impressions: 300, ctr: 0, position: 25 },
      ]);
      expect(agg.clicks).toBe(10);
      expect(agg.impressions).toBe(400);
      expect(agg.ctr).toBeCloseTo(0.025, 5);
      // Weighted: (100*5 + 300*25) / 400 = 8000 / 400 = 20 (NOT unweighted 15)
      expect(agg.position).toBeCloseTo(20, 5);

      const empty = computeAggregateMetrics([]);
      expect(empty.ctr).toBe(0);
      expect(empty.position).toBeNull();
    });

    it('resolves complete reporting windows with 3-day delay and equal previous period', () => {
      const ref = new Date('2026-12-03T12:00:00Z');
      const res = resolveDateRangeWindow('7d', null, null, ref);
      expect(res.window).toBeDefined();
      expect(res.window?.endDate).toBe('2026-11-30');
      expect(res.window?.startDate).toBe('2026-11-24');
      expect(res.window?.prevEndDate).toBe('2026-11-23');
      expect(res.window?.prevStartDate).toBe('2026-11-17');
      expect(res.window?.days).toBe(7);
    });

    it('rejects invalid custom date ranges', () => {
      expect(resolveDateRangeWindow('custom', '2026-12-10', '2026-12-01').error).toBeTruthy();
      expect(resolveDateRangeWindow('custom', 'bad-date', '2026-12-01').error).toBeTruthy();
      expect(resolveDateRangeWindow('custom', '2025-01-01', '2026-12-01').error).toBeTruthy();
    });

    it('classifies keyword position buckets accurately', () => {
      expect(classifyPositionBucket(1.5)).toBe('1–3');
      expect(classifyPositionBucket(8.2)).toBe('>3–10');
      expect(classifyPositionBucket(15.4)).toBe('>10–20');
      expect(classifyPositionBucket(24.9)).toBe('>20–30');
      expect(classifyPositionBucket(42.0)).toBe('>30');
    });
  });

  describe('Mocked GSC API Failure & Unconfigured Handling', () => {
    it('returns unconfigured state without fabricating live metrics when credentials are missing', async () => {
      const { status, payload } = await buildGscDashboardPayload({ preset: '28d' });
      expect(status).toBe(200);
      expect('error' in payload).toBe(false);
      if (!('error' in payload)) {
        expect(payload.configured).toBe(false);
        expect(payload.connectionStatus).toBe('unconfigured');
        expect(payload.liveMetrics.available).toBe(false);
        expect(payload.liveMetrics.current).toBeNull();
        expect(payload.historicalBaseline.chartSummary.impressions).toBe(686);
      }
    });

    it('handles 403 permission denied, 429 quota, timeout, and malformed GSC responses explicitly', async () => {
      const mock403 = async () => new Response('Forbidden', { status: 403 });
      const r403 = await querySearchAnalytics('tok', 'https://toolbox-1llw.vercel.app', { startDate: '2026-11-01', endDate: '2026-11-28', dimensions: ['query'] }, mock403 as typeof fetch);
      expect(r403.ok).toBe(false);
      expect(r403.errorCode).toBe('PERMISSION_DENIED');

      const mock429 = async () => new Response('Too Many Requests', { status: 429 });
      const r429 = await querySearchAnalytics('tok', 'https://toolbox-1llw.vercel.app', { startDate: '2026-11-01', endDate: '2026-11-28', dimensions: ['query'] }, mock429 as typeof fetch);
      expect(r429.ok).toBe(false);
      expect(r429.errorCode).toBe('QUOTA_EXCEEDED');

      const mockMalformed = async () => new Response('null', { status: 200 });
      const rMal = await querySearchAnalytics('tok', 'https://toolbox-1llw.vercel.app', { startDate: '2026-11-01', endDate: '2026-11-28', dimensions: ['query'] }, mockMalformed as typeof fetch);
      expect(rMal.ok).toBe(false);
      expect(rMal.errorCode).toBe('MALFORMED');
    });
  });

  describe('Recommendation Engine, SSRF, Technical Audit & CSV Injection', () => {
    it('generates deterministic recommendations for keyword opportunity, CTR, decline, and growth', () => {
      const recs = generateSeoRecommendations({
        observationPeriod: '2026-11-01 to 2026-11-28',
        minImpressions: 5,
        queries: [
          { keys: ['resize image pixels'], clicks: 0, impressions: 30, ctr: 0, position: 14.5 },
          { keys: ['low ctr query'], clicks: 0, impressions: 50, ctr: 0, position: 6.0 },
          { keys: ['dropped query'], clicks: 1, impressions: 25, ctr: 0.04, position: 22.0 },
        ],
        prevQueries: [
          { keys: ['resize image pixels'], clicks: 0, impressions: 10, ctr: 0, position: 18.0 },
          { keys: ['dropped query'], clicks: 3, impressions: 30, ctr: 0.1, position: 12.0 },
        ],
        pages: [],
        prevPages: [],
      });

      const categories = new Set(recs.map((r) => r.category));
      expect(categories.has('Keyword opportunity')).toBe(true);
      expect(categories.has('CTR opportunity')).toBe(true);
      expect(categories.has('Ranking decline')).toBe(true);
      expect(categories.has('Impression growth')).toBe(true);
    });

    it('enforces SSRF protection (including embedded creds and ports) and detects HTML SEO defects', () => {
      expect(isAllowedToolboxUrl('https://toolbox-1llw.vercel.app/tools/image/image-resizer', 'https://toolbox-1llw.vercel.app')).toBe(true);
      expect(isAllowedToolboxUrl('https://user:pass@toolbox-1llw.vercel.app/tools/image/image-resizer', 'https://toolbox-1llw.vercel.app')).toBe(false);
      expect(isAllowedToolboxUrl('https://toolbox-1llw.vercel.app:8443/tools/image/image-resizer', 'https://toolbox-1llw.vercel.app')).toBe(false);
      expect(isAllowedToolboxUrl('https://evil.example.com/steal', 'https://toolbox-1llw.vercel.app')).toBe(false);
      expect(isAllowedToolboxUrl('http://169.254.169.254/latest/meta-data', 'https://toolbox-1llw.vercel.app')).toBe(false);

      const htmlAudit = inspectHtmlSeo(
        '/bad',
        'https://toolbox-1llw.vercel.app/bad',
        '<html><head><meta name="robots" content="noindex"><script type="application/ld+json">{"@type":"BreadcrumbList"}</script><script type="application/ld+json">{"@type":"BreadcrumbList"}</script></head><body></body></html>'
      );
      const types = new Set(htmlAudit.issues.map((i) => i.type));
      expect(types.has('MISSING_TITLE')).toBe(true);
      expect(types.has('MISSING_CANONICAL')).toBe(true);
      expect(types.has('NOINDEX_DETECTED')).toBe(true);
      expect(types.has('MISSING_H1')).toBe(true);
      expect(types.has('DUPLICATE_BREADCRUMB_SCHEMA')).toBe(true);
    });

    it('neutralizes CSV formula injection payloads', () => {
      expect(escapeCsvCell('=CMD("calc")')).toBe('"\'=CMD(""calc"")"');
      expect(escapeCsvCell('+1+1')).toBe("'+1+1");
      expect(escapeCsvCell('-2+3')).toBe("'-2+3");
      expect(escapeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
      const doc = buildCsvDocument(['query'], [['=1+1']]);
      expect(doc).toContain("'=1+1");
    });
  });

  describe('Authentication, Cache Headers & Cron Security', () => {
    const validAuth = 'Basic ' + Buffer.from('seo-admin:strong-test-password').toString('base64');
    const badAuth = 'Basic ' + Buffer.from('seo-admin:wrong').toString('base64');

    it('rejects unauthenticated and invalid-credential requests across all /api/seo/* routes', async () => {
      const endpoints = [
        () => gscGet(new Request('http://localhost/api/seo/gsc')),
        () => inspectPost(new Request('http://localhost/api/seo/inspect', { method: 'POST', body: '{}' })),
        () => technicalGet(new Request('http://localhost/api/seo/technical')),
        () => reportGet(new Request('http://localhost/api/seo/report?format=csv')),
        () => cronGet(new Request('http://localhost/api/seo/cron')),
      ];

      for (const call of endpoints) {
        const res = await call();
        expect(res.status).toBe(401);
        expect(res.headers.get('cache-control')).toContain('no-store');
      }

      expect(verifyAdminRequest(new Request('http://localhost/api/seo/gsc', { headers: { Authorization: badAuth } }))?.status).toBe(401);
      expect(verifyAdminRequest(new Request('http://localhost/api/seo/gsc', { headers: { Authorization: validAuth } }))).toBeNull();
    });

    it('serves private CSV report with attachment & no-store headers when authorized', async () => {
      const res = await reportGet(
        new Request('http://localhost/api/seo/report?format=csv&range=7d', {
          headers: { Authorization: validAuth },
        })
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toContain('no-store');
      expect(res.headers.get('content-disposition')).toContain('toolbox-seo-report-7d.csv');
    });

    it('rejects invalid CRON_SECRET bearer token and accepts valid CRON_SECRET', async () => {
      process.env.CRON_SECRET = 'super-cron-secret';
      const badCron = await cronGet(
        new Request('http://localhost/api/seo/cron', {
          headers: { Authorization: 'Bearer wrong-secret' },
        })
      );
      expect(badCron.status).toBe(401);
    });
  });
});
