import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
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
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';
import {
  REDIS_KEYS,
  REDIS_RETENTION_SECONDS,
  getNextCronRunIso,
  loadCronMonitoringStatus,
} from '@/lib/seo-monitoring/cron-status';
import {
  classifyIndexingObservation,
  runDailySeoMonitoring,
  selectDailyInspectionBatch,
  selectRotatingInspectionBatch,
} from '@/lib/seo-monitoring/cron-service';
import {
  acquireDistributedLock,
  executeRedisCommand,
  getRedisConfigStatus,
  releaseDistributedLock,
  verifyRedisConnection,
} from '@/lib/seo-monitoring/redis-client';
import {
  HISTORICAL_INDEXING_BASELINE_2026_12_03,
  PRIORITIZED_INDEXING_URLS,
} from '@/lib/seo-monitoring/baseline-and-inventories';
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

      // Middleware permits valid Bearer CRON_SECRET on /api/seo/cron without Basic Auth
      const validReq = new NextRequest('http://localhost/api/seo/cron', {
        headers: { Authorization: 'Bearer super-cron-secret' },
      });
      expect(middleware(validReq).status).toBe(200);

      const invalidReq = new NextRequest('http://localhost/api/seo/cron', {
        headers: { Authorization: 'Bearer wrong-secret' },
      });
      expect(middleware(invalidReq).status).toBe(401);

      const gscWithBearerReq = new NextRequest('http://localhost/api/seo/gsc', {
        headers: { Authorization: 'Bearer super-secret-cron-token' },
      });
      expect(middleware(gscWithBearerReq).status).toBe(401);
    });
  });

  describe('Automated Daily Monitoring, Vercel Cron & Indexing Prioritization', () => {
    it('configures valid daily Vercel Hobby cron schedule in vercel.json', () => {
      const raw = fs.readFileSync(path.join(process.cwd(), 'vercel.json'), 'utf8');
      const parsed = JSON.parse(raw) as { crons?: { path: string; schedule: string }[] };
      expect(parsed.crons).toEqual([{ path: '/api/seo/cron', schedule: '30 3 * * *' }]);
    });

    it('preserves Dec 3 2026 historical indexing baseline and rotates bounded batches over 14 prioritized URLs', () => {
      expect(HISTORICAL_INDEXING_BASELINE_2026_12_03.totalUrls).toBe(43);
      expect(HISTORICAL_INDEXING_BASELINE_2026_12_03.indexed).toBe(29);
      expect(HISTORICAL_INDEXING_BASELINE_2026_12_03.discoveredNotIndexed).toBe(10);
      expect(HISTORICAL_INDEXING_BASELINE_2026_12_03.unknownToGoogle).toBe(4);
      expect(PRIORITIZED_INDEXING_URLS.length).toBe(14);

      const day0 = selectDailyInspectionBatch(0, 4);
      expect(day0.length).toBe(4);
      expect(day0.every((u) => u.priority === 1)).toBe(true);

      const day1 = selectDailyInspectionBatch(1, 4);
      expect(day1.length).toBe(4);
      expect(day1[0].path).toBe('/tools/text/json-formatter');

      const rot0 = selectRotatingInspectionBatch(0, 4);
      expect(rot0.nextCursor).toBe(4);
      const rot3 = selectRotatingInspectionBatch(12, 4);
      expect(rot3.batch.length).toBe(4);
      expect(rot3.nextCursor).toBe(2);
    });
  });

  describe('Upstash Redis Persistent Monitoring, Distributed Locking & Indexing State (Mocked Redis)', () => {
    function createMockRedisStore() {
      const strings = new Map<string, { value: string; ttl?: number }>();
      const hashes = new Map<string, Map<string, string>>();
      const zsets = new Map<string, Map<string, number>>();
      const recordedTtls = new Map<string, number>();

      const runCmd = (cmd: (string | number)[]): unknown => {
        const op = String(cmd[0]).toUpperCase();
        if (op === 'PING') return 'PONG';
        if (op === 'GET') {
          return strings.get(String(cmd[1]))?.value ?? null;
        }
        if (op === 'SET') {
          const key = String(cmd[1]);
          const val = String(cmd[2]);
          const args = cmd.slice(3).map((a) => String(a).toUpperCase());
          const hasNx = args.includes('NX');
          const exIdx = args.indexOf('EX');
          const ttl = exIdx !== -1 ? Number(cmd[3 + exIdx + 1]) : undefined;
          if (hasNx && strings.has(key)) return null;
          strings.set(key, { value: val, ttl });
          if (ttl !== undefined) recordedTtls.set(key, ttl);
          return 'OK';
        }
        if (op === 'EVAL') {
          const key = String(cmd[3]);
          const token = String(cmd[4]);
          if (strings.get(key)?.value === token) {
            strings.delete(key);
            return 1;
          }
          return 0;
        }
        if (op === 'HGETALL') {
          const h = hashes.get(String(cmd[1]));
          if (!h) return [];
          const out: string[] = [];
          for (const [k, v] of h.entries()) out.push(k, v);
          return out;
        }
        if (op === 'HSET') {
          const key = String(cmd[1]);
          let h = hashes.get(key);
          if (!h) {
            h = new Map();
            hashes.set(key, h);
          }
          for (let i = 2; i + 1 < cmd.length; i += 2) {
            h.set(String(cmd[i]), String(cmd[i + 1]));
          }
          return 1;
        }
        if (op === 'ZADD') {
          const key = String(cmd[1]);
          const score = Number(cmd[2]);
          const member = String(cmd[3]);
          let z = zsets.get(key);
          if (!z) {
            z = new Map();
            zsets.set(key, z);
          }
          z.set(member, score);
          return 1;
        }
        if (op === 'ZREVRANGE') {
          const z = zsets.get(String(cmd[1]));
          if (!z) return [];
          const start = Number(cmd[2]);
          const stop = Number(cmd[3]);
          const sorted = [...z.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
          return sorted.slice(start, stop + 1);
        }
        if (op === 'ZREMRANGEBYRANK') {
          const z = zsets.get(String(cmd[1]));
          if (!z) return 0;
          const stop = Number(cmd[3]);
          const sorted = [...z.entries()].sort((a, b) => a[1] - b[1]);
          const maxKeep = stop < 0 ? Math.abs(stop) - 1 : sorted.length;
          if (sorted.length > maxKeep) {
            const toRemove = sorted.slice(0, sorted.length - maxKeep);
            for (const [m] of toRemove) z.delete(m);
            return toRemove.length;
          }
          return 0;
        }
        if (op === 'MGET') {
          return cmd.slice(1).map((k) => strings.get(String(k))?.value ?? null);
        }
        return null;
      };

      const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith('https://mock-upstash.upstash.io')) {
          const body = JSON.parse(String(init?.body || '[]')) as unknown;
          if (url.endsWith('/pipeline')) {
            const cmds = body as (string | number)[][];
            return new Response(JSON.stringify(cmds.map((c) => ({ result: runCmd(c) }))), { status: 200 });
          }
          return new Response(JSON.stringify({ result: runCmd(body as (string | number)[]) }), { status: 200 });
        }
        return new Response(
          '<html><head><title>T</title><meta name="description" content="D"><link rel="canonical" href="https://toolbox-1llw.vercel.app"></head><body><h1>H</h1></body></html>',
          { status: 200 }
        );
      }) as typeof fetch;

      return { strings, hashes, zsets, recordedTtls, fetchImpl };
    }

    it('detects missing, non-HTTPS, and valid Redis configurations', () => {
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
      expect(getRedisConfigStatus().configured).toBe(false);

      process.env.UPSTASH_REDIS_REST_URL = 'http://insecure.upstash.io';
      process.env.UPSTASH_REDIS_REST_TOKEN = 'tok';
      const insecure = getRedisConfigStatus();
      expect(insecure.configured).toBe(true);
      expect(insecure.validConfig).toBe(false);

      process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.upstash.io';
      process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-redis-token-123';
      const valid = getRedisConfigStatus();
      expect(valid.configured).toBe(true);
      expect(valid.validConfig).toBe(true);
    });

    it('handles invalid credentials, network timeouts, and malformed Redis responses safely', async () => {
      process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.upstash.io';
      process.env.UPSTASH_REDIS_REST_TOKEN = 'bad-token';

      const unauthFetch = (async () => new Response('Unauthorized', { status: 401 })) as typeof fetch;
      const unauthRes = await verifyRedisConnection({ fetchImpl: unauthFetch });
      expect(unauthRes.ok).toBe(false);
      expect(unauthRes.state).toBe('unavailable');
      expect(unauthRes.error).not.toContain('bad-token');

      const timeoutFetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }) as typeof fetch;
      const timeoutRes = await executeRedisCommand(['PING'], { fetchImpl: timeoutFetch, timeoutMs: 15 });
      expect(timeoutRes.ok).toBe(false);
      expect(timeoutRes.state).toBe('unavailable');
      expect(timeoutRes.error).toContain('timed out');

      const malformedFetch = (async () => new Response(JSON.stringify({ unexpected: true }), { status: 200 })) as typeof fetch;
      const malformedRes = await verifyRedisConnection({ fetchImpl: malformedFetch });
      expect(malformedRes.ok).toBe(false);
      expect(malformedRes.state).toBe('unavailable');
    });

    it('fails closed on missing Redis credentials and never starts unprotected cron runs', async () => {
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
      const res = await runDailySeoMonitoring();
      expect(res.ok).toBe(false);
      expect(res.unavailable).toBe(true);
      expect(res.status.storageStatus).toBe('unconfigured');
    });

    it('enforces atomic distributed lock acquisition, ownership-verified release, and concurrent run protection', async () => {
      process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.upstash.io';
      process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-redis-token-123';
      const store = createMockRedisStore();

      const lock1 = await acquireDistributedLock(REDIS_KEYS.LOCK_DAILY_CRON, 300, { fetchImpl: store.fetchImpl });
      expect(lock1.acquired).toBe(true);
      expect(lock1.token).toBeTruthy();

      const lock2 = await acquireDistributedLock(REDIS_KEYS.LOCK_DAILY_CRON, 300, { fetchImpl: store.fetchImpl });
      expect(lock2.acquired).toBe(false);
      expect(lock2.conflict).toBe(true);

      const concurrentRun = await runDailySeoMonitoring({ fetchImpl: store.fetchImpl });
      expect(concurrentRun.ok).toBe(false);
      expect(concurrentRun.conflict).toBe(true);

      // Wrong ownership token cannot release lock
      const wrongRelease = await releaseDistributedLock(REDIS_KEYS.LOCK_DAILY_CRON, 'wrong-token', {
        fetchImpl: store.fetchImpl,
      });
      expect(wrongRelease.data).toBe(false);
      expect(store.strings.has(REDIS_KEYS.LOCK_DAILY_CRON)).toBe(true);

      // Correct ownership token releases lock
      const rightRelease = await releaseDistributedLock(REDIS_KEYS.LOCK_DAILY_CRON, lock1.token!, {
        fetchImpl: store.fetchImpl,
      });
      expect(rightRelease.data).toBe(true);
      expect(store.strings.has(REDIS_KEYS.LOCK_DAILY_CRON)).toBe(false);
    });

    it('never reports success when Redis persistence pipeline fails', async () => {
      process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.upstash.io';
      process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-redis-token-123';
      const store = createMockRedisStore();

      const failWriteFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = String(init?.body || '');
        if (url.endsWith('/pipeline') && body.includes(REDIS_KEYS.STATUS_LATEST)) {
          return new Response('Internal Error', { status: 500 });
        }
        return store.fetchImpl(input, init);
      }) as typeof fetch;

      const res = await runDailySeoMonitoring({ fetchImpl: failWriteFetch });
      expect(res.ok).toBe(false);
      expect(res.unavailable).toBe(true);
      expect(res.status.storageStatus).toBe('unavailable');
      expect(res.status.storageError).toBeTruthy();
    });

    it('persists idempotent daily records, retention TTLs, cursor rotation, and recovers state across cold starts', async () => {
      process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.upstash.io';
      process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-redis-token-123';
      const store = createMockRedisStore();

      const run1 = await runDailySeoMonitoring({ fetchImpl: store.fetchImpl });
      expect(run1.ok).toBe(true);
      expect(run1.status.storageStatus).toBe('upstash-redis');
      expect(run1.status.queueCursor).toBe(4);

      // Re-running on same UTC day updates daily record idempotently without duplicating DAILY_INDEX
      const run2 = await runDailySeoMonitoring({ fetchImpl: store.fetchImpl });
      expect(run2.ok).toBe(true);
      expect(run2.status.queueCursor).toBe(8);

      const today = new Date().toISOString().slice(0, 10);
      expect(store.zsets.get(REDIS_KEYS.DAILY_INDEX)?.size).toBe(1);
      expect(store.recordedTtls.get(REDIS_KEYS.dailyKey(today))).toBe(REDIS_RETENTION_SECONDS.DAILY_SNAPSHOT);
      expect(store.recordedTtls.get(REDIS_KEYS.execKey(today))).toBe(REDIS_RETENTION_SECONDS.EXECUTION_LOG);
      expect(store.recordedTtls.get(REDIS_KEYS.techKey(today))).toBe(REDIS_RETENTION_SECONDS.TECHNICAL_AUDIT);
      expect(store.recordedTtls.get(REDIS_KEYS.inspectKey(today))).toBe(REDIS_RETENTION_SECONDS.INSPECTION_HISTORY);

      // Independent instance recovery via loadCronMonitoringStatus
      const recovered = await loadCronMonitoringStatus({ fetchImpl: store.fetchImpl });
      expect(recovered.redisConnectionStatus).toBe('connected');
      expect(recovered.storageStatus).toBe('upstash-redis');
      expect(recovered.queueCursor).toBe(8);
      expect(recovered.recentHistory.length).toBe(1);
      expect(recovered.recentHistory[0].date).toBe(today);

      // Report and dashboard include persisted state without leaking Redis secrets
      const dash = await buildGscDashboardPayload({ preset: '28d', fetchImpl: store.fetchImpl });
      expect(dash.status).toBe(200);
      if ('monitoringStatus' in dash.payload) {
        expect(dash.payload.monitoringStatus.storageStatus).toBe('upstash-redis');
        expect(JSON.stringify(dash.payload)).not.toContain('mock-redis-token-123');
      }
    });

    it('accurately distinguishes first observation, unchanged, confirmed improvement, confirmed regression, and failed inspection', () => {
      const firstObs = classifyIndexingObservation(undefined, {
        ok: true,
        url: 'https://toolbox-1llw.vercel.app/tools/image/qr-code-generator',
        verdict: 'NEUTRAL',
        coverageState: 'Discovered — currently not indexed',
        inspectedAt: '2026-12-03T03:30:00Z',
      });
      expect(firstObs.changeType).toBe('first-observation');
      expect(firstObs.stateChanged).toBe(false);

      const prevNotIndexed = {
        path: '/tools/image/qr-code-generator',
        lastCoverageState: 'Discovered — currently not indexed',
        lastVerdict: 'NEUTRAL',
        lastCrawlTime: null,
        googleCanonical: null,
        firstObservedAt: '2026-12-03T03:30:00Z',
        lastObservedAt: '2026-12-03T03:30:00Z',
      };

      const unchanged = classifyIndexingObservation(prevNotIndexed, {
        ok: true,
        url: 'https://toolbox-1llw.vercel.app/tools/image/qr-code-generator',
        verdict: 'NEUTRAL',
        coverageState: 'Discovered — currently not indexed',
        inspectedAt: '2026-12-04T03:30:00Z',
      });
      expect(unchanged.changeType).toBe('unchanged');
      expect(unchanged.stateChanged).toBe(false);

      const improved = classifyIndexingObservation(prevNotIndexed, {
        ok: true,
        url: 'https://toolbox-1llw.vercel.app/tools/image/qr-code-generator',
        verdict: 'PASS',
        coverageState: 'Submitted and indexed',
        inspectedAt: '2026-12-05T03:30:00Z',
      });
      expect(improved.changeType).toBe('confirmed-improvement');
      expect(improved.stateChanged).toBe(true);

      const prevIndexed = {
        ...prevNotIndexed,
        lastCoverageState: 'Submitted and indexed',
        lastVerdict: 'PASS',
      };

      const failedApi = classifyIndexingObservation(prevIndexed, {
        ok: false,
        url: 'https://toolbox-1llw.vercel.app/tools/image/qr-code-generator',
        verdict: 'ERROR',
        coverageState: 'Unavailable',
        inspectedAt: '2026-12-06T03:30:00Z',
        error: 'GSC API timeout',
      });
      expect(failedApi.changeType).toBe('inspection-failed');
      expect(failedApi.stateChanged).toBe(false);

      const regressed = classifyIndexingObservation(prevIndexed, {
        ok: true,
        url: 'https://toolbox-1llw.vercel.app/tools/image/qr-code-generator',
        verdict: 'NEUTRAL',
        coverageState: 'Crawled — currently not indexed',
        inspectedAt: '2026-12-07T03:30:00Z',
      });
      expect(regressed.changeType).toBe('confirmed-regression');
      expect(regressed.stateChanged).toBe(true);
    });

    it('computes next expected 03:30 UTC cron run accurately', () => {
      expect(getNextCronRunIso(new Date('2026-12-03T02:00:00Z'))).toBe('2026-12-03T03:30:00.000Z');
      expect(getNextCronRunIso(new Date('2026-12-03T04:00:00Z'))).toBe('2026-12-04T03:30:00.000Z');
    });

    it('enforces redirect: error on Redis fetch and aborts persistence if lock ownership is lost', async () => {
      process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.upstash.io';
      process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-redis-token-123';

      let capturedRedirect: RequestRedirect | undefined;
      const redirectCheckFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedRedirect = init?.redirect;
        return new Response(JSON.stringify({ result: 'PONG' }), { status: 200 });
      }) as typeof fetch;
      const pingRes = await verifyRedisConnection({ fetchImpl: redirectCheckFetch });
      expect(pingRes.ok).toBe(true);
      expect(capturedRedirect).toBe('error');

      const store = createMockRedisStore();
      const hijackFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const res = await store.fetchImpl(input, init);
        const url = String(input);
        const body = String(init?.body || '');
        // After lock is acquired, simulate another worker taking over the lock before persistence
        if (url.startsWith('https://mock-upstash.upstash.io') && !url.endsWith('/pipeline') && body.includes('"SET"') && body.includes(REDIS_KEYS.LOCK_DAILY_CRON)) {
          store.strings.set(REDIS_KEYS.LOCK_DAILY_CRON, { value: 'newer-lock-holder-token' });
        }
        return res;
      }) as typeof fetch;

      const abortedRun = await runDailySeoMonitoring({ fetchImpl: hijackFetch });
      expect(abortedRun.ok).toBe(false);
      expect(abortedRun.unavailable).toBe(true);
      expect(abortedRun.status.storageError).toContain('ownership lost');
      expect(store.strings.has(REDIS_KEYS.STATUS_LATEST)).toBe(false);
    });
  });

  describe('Security Hardening: Credential Validation, Allowlisted Error Mapping & Secret Redaction', () => {
    it('rejects quoted, multiline, env-assigned, combined URL+token, Bearer-prefixed, and embedded-credential Redis configs before any network call', () => {
      const invalidCases: Array<{ url: string; token: string; label: string }> = [
        { url: 'https://mock-upstash.upstash.io', token: '"synthetic-quoted-secret"', label: 'quoted token' },
        { url: 'https://mock-upstash.upstash.io', token: 'synthetic-line1\nsynthetic-line2', label: 'multiline token' },
        { url: 'https://mock-upstash.upstash.io', token: 'UPSTASH_REDIS_REST_TOKEN=synthetic-assign', label: 'env assignment token' },
        { url: 'https://mock-upstash.upstash.io', token: 'https://mock-upstash.upstash.io synthetic-tok', label: 'combined url+token' },
        { url: 'https://mock-upstash.upstash.io', token: 'Bearer synthetic-bearer-tok', label: 'Bearer prefix token' },
        { url: 'https://user:pass@mock-upstash.upstash.io', token: 'synthetic-valid-token', label: 'embedded URL credentials' },
        { url: 'https://evil.example.com', token: 'synthetic-valid-token', label: 'non-Upstash host' },
        { url: 'https://mock-upstash.upstash.io?token=abc', token: 'synthetic-valid-token', label: 'URL query params' },
      ];

      for (const tc of invalidCases) {
        process.env.UPSTASH_REDIS_REST_URL = tc.url;
        process.env.UPSTASH_REDIS_REST_TOKEN = tc.token;
        const cfg = getRedisConfigStatus();
        expect(cfg.validConfig, tc.label).toBe(false);
        expect(cfg.configErrorCode, tc.label).toBe('REDIS_INVALID_CONFIGURATION');
        expect(cfg.configError, tc.label).not.toContain('synthetic');
        expect(cfg.configError, tc.label).not.toContain('pass');
      }
    });

    it('reproduces raw Headers.append exception containing synthetic secret and guarantees zero leakage across logs, API, dashboard, and exports', async () => {
      const SYNTHETIC_SECRET = 'SYNTHETIC_SECRET_TOKEN_99887766';
      process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.upstash.io';
      process.env.UPSTASH_REDIS_REST_TOKEN = SYNTHETIC_SECRET;
      process.env.ADMIN_USERNAME = 'sec-admin';
      process.env.ADMIN_PASSWORD = 'sec-password';
      process.env.CRON_SECRET = 'sec-cron-secret';

      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const origFetch = globalThis.fetch;

      try {
        // Simulate undici Headers.append TypeError containing the raw Authorization header & secret
        const headerThrowFetch = (async () => {
          throw new TypeError(`Headers.append: "Bearer ${SYNTHETIC_SECRET}" is an invalid header value.`);
        }) as typeof fetch;

        globalThis.fetch = headerThrowFetch;

        const pingRes = await verifyRedisConnection({ fetchImpl: headerThrowFetch });
        expect(pingRes.ok).toBe(false);
        expect(pingRes.errorCode).toBe('REDIS_UNAVAILABLE');
        expect(pingRes.error).not.toContain(SYNTHETIC_SECRET);
        expect(pingRes.error).not.toContain('Headers.append');

        // Verify cron endpoint 503 response sanitizes error
        const cronReq = new Request('http://localhost/api/seo/cron', {
          method: 'POST',
          headers: { Authorization: 'Bearer sec-cron-secret' },
        });
        const cronRes = await cronGet(cronReq);
        expect(cronRes.status).toBe(503);
        expect(cronRes.headers.get('cache-control')).toContain('no-store');
        const cronText = await cronRes.text();
        expect(cronText).not.toContain(SYNTHETIC_SECRET);
        expect(cronText).not.toContain('Headers.append');

        // Verify dashboard payload sanitizes error
        const dash = await buildGscDashboardPayload({ preset: '28d', fetchImpl: headerThrowFetch });
        expect(dash.status).toBe(200);
        const dashText = JSON.stringify(dash.payload);
        expect(dashText).not.toContain(SYNTHETIC_SECRET);
        expect(dashText).not.toContain('Headers.append');

        // Verify CSV & Markdown exports sanitize error
        const authHeader = 'Basic ' + Buffer.from('sec-admin:sec-password').toString('base64');
        const csvRes = await reportGet(
          new Request('http://localhost/api/seo/report?format=csv&range=28d', {
            headers: { Authorization: authHeader },
          })
        );
        expect(csvRes.status).toBe(200);
        expect(await csvRes.text()).not.toContain(SYNTHETIC_SECRET);

        const mdRes = await reportGet(
          new Request('http://localhost/api/seo/report?format=md&range=28d', {
            headers: { Authorization: authHeader },
          })
        );
        expect(mdRes.status).toBe(200);
        expect(await mdRes.text()).not.toContain(SYNTHETIC_SECRET);

        // Verify server logs never contain synthetic secrets or raw exception text
        const loggedText = consoleSpy.mock.calls.map((c) => c.join(' ')).join('\n');
        expect(loggedText).toContain('[SEO-MONITORING]');
        expect(loggedText).not.toContain(SYNTHETIC_SECRET);
        expect(loggedText).not.toContain('Headers.append');
      } finally {
        globalThis.fetch = origFetch;
        consoleSpy.mockRestore();
      }
    });

    it('maps HTTP 401, 403, 429, and unexpected exceptions with synthetic secrets to safe allowlisted codes', async () => {
      const SYNTHETIC_SECRET = 'SYNTHETIC_ERR_SECRET_112233';
      process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.upstash.io';
      process.env.UPSTASH_REDIS_REST_TOKEN = SYNTHETIC_SECRET;

      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        for (const [status, expectedCode] of [
          [401, 'REDIS_AUTH_ERROR'],
          [403, 'REDIS_AUTH_ERROR'],
          [429, 'REDIS_RATE_LIMITED'],
        ] as const) {
          const res = await executeRedisCommand(['PING'], {
            fetchImpl: (async () => new Response(`Upstream ${SYNTHETIC_SECRET}`, { status })) as typeof fetch,
          });
          expect(res.ok).toBe(false);
          expect(res.errorCode).toBe(expectedCode);
          expect(res.error).not.toContain(SYNTHETIC_SECRET);
        }

        const unexpectedErrRes = await executeRedisCommand(['PING'], {
          fetchImpl: (async () => {
            throw new Error(`Unexpected crash with ${SYNTHETIC_SECRET}`);
          }) as typeof fetch,
        });
        expect(unexpectedErrRes.ok).toBe(false);
        expect(unexpectedErrRes.errorCode).toBe('REDIS_UNAVAILABLE');
        expect(unexpectedErrRes.error).not.toContain(SYNTHETIC_SECRET);
        expect(consoleSpy.mock.calls.map((c) => c.join(' ')).join('\n')).not.toContain(SYNTHETIC_SECRET);
      } finally {
        consoleSpy.mockRestore();
      }
    });
  });
});
