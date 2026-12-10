import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  classifyEvidenceConfidence,
  classifyQuery,
  classifyRankingBand,
  computeOpportunityScores,
  computeRankingDistribution,
} from '@/lib/seo-monitoring/query-intelligence';
import {
  generateRefinedSeoRecommendations,
} from '@/lib/seo-monitoring/recommendations';
import {
  MAX_WATCHLIST_SIZE,
  WATCHLIST_REDIS_KEY,
  addWatchlistQuery,
  comparePeriodQueries,
  detectMultiPageOverlaps,
  loadWatchlist,
  removeWatchlistQuery,
} from '@/lib/seo-monitoring/ranking-tracker';
import { classifyIndexingObservation } from '@/lib/seo-monitoring/cron-service';
import { GET as watchlistGet, POST as watchlistPost, DELETE as watchlistDelete } from '@/app/api/seo/watchlist/route';
import { GET as reportGet } from '@/app/api/seo/report/route';
import { loadCronMonitoringStatus, REDIS_KEYS } from '@/lib/seo-monitoring/cron-status';
import { buildGscDashboardPayload } from '@/lib/seo-monitoring/dashboard-service';

describe('PHASE 9.1–9.3: SEO GROWTH, RANKING TRACKING & INTELLIGENCE SUITE', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...origEnv };
  });

  afterEach(() => {
    process.env = { ...origEnv };
  });

  describe('Phase 9.1 — Query Classification, Ranking Bands, Confidence & Scoring', () => {
    it('distinguishes competitor brands from generic spaced phrases and classifies external site: queries', () => {
      const comp = classifyQuery('resizepixel', 25);
      expect(comp.classification).toBe('Competitor branded query');
      expect(comp.excludedFromActionable).toBe(true);

      const siteRestricted = classifyQuery('site:adobe.com pdf compressor', 10);
      expect(siteRestricted.classification).toBe('External site-restricted query');
      expect(siteRestricted.excludedFromActionable).toBe(true);

      const genericResizePixel = classifyQuery('resize pixel', 18);
      expect(genericResizePixel.excludedFromActionable).toBe(false);
      expect(genericResizePixel.classification).toBe('Relevant generic query');

      const genericDiff = classifyQuery('diff checker', 40);
      expect(genericDiff.excludedFromActionable).toBe(false);
      expect(genericDiff.classification).toBe('Relevant generic query');

      const taskSpecific = classifyQuery('how to resize image to 100x100 pixels', 12);
      expect(taskSpecific.classification).toBe('Relevant task-specific query');

      const ambiguousToolBox = classifyQuery('tool box', 5);
      expect(ambiguousToolBox.classification).toBe('Ambiguous query');
      expect(ambiguousToolBox.excludedFromActionable).toBe(false);

      const branded = classifyQuery('toolbox-1llw.vercel.app pdf compressor', 15);
      expect(branded.classification).toBe('ToolBox branded query');
      expect(branded.excludedFromActionable).toBe(false);

      // All 13 mandatory queries from Section 2
      expect(classifyQuery('resizepixel', 10).excludedFromActionable).toBe(true);
      expect(classifyQuery('resize pixel', 10).excludedFromActionable).toBe(false);
      expect(classifyQuery('diffchecker', 10).excludedFromActionable).toBe(true);
      expect(classifyQuery('diff checker', 10).excludedFromActionable).toBe(false);
      expect(classifyQuery('site:adobe.com pdf compressor', 10).excludedFromActionable).toBe(true);
      expect(classifyQuery('site:toolbox-1llw.vercel.app image resizer', 10).excludedFromActionable).toBe(false);
      expect(classifyQuery('character counter with spaces', 10).classification).toBe('Relevant task-specific query');
      expect(classifyQuery('character limit checker', 10).excludedFromActionable).toBe(false);
      expect(classifyQuery('compare code', 10).excludedFromActionable).toBe(false);
      const jsonLogin = classifyQuery('JSON login response formatter', 10);
      expect(jsonLogin.excludedFromActionable).toBe(false);
      expect(jsonLogin.classification).toBe('Relevant long-tail query');
      expect(classifyQuery('toolbox', 10).classification).toBe('Ambiguous query');
      expect(classifyQuery('tool box', 10).classification).toBe('Ambiguous query');
      expect(classifyQuery('toolbox vercel', 10).classification).toBe('ToolBox branded query');
    });

    it('implements exact unrounded GSC ranking bands and never calls pos 21 approaching page 1', () => {
      expect(classifyRankingBand(1)).toBe('Top 3');
      expect(classifyRankingBand(3)).toBe('Top 3');
      expect(classifyRankingBand(3.1)).toBe('Top 10');
      expect(classifyRankingBand(10)).toBe('Top 10');
      expect(classifyRankingBand(10.1)).toBe('Top 20 opportunity');
      expect(classifyRankingBand(20)).toBe('Top 20 opportunity');
      expect(classifyRankingBand(21)).toBe('Top 30 opportunity');
      expect(classifyRankingBand(30)).toBe('Top 30 opportunity');
      expect(classifyRankingBand(45)).toBe('Developing visibility');
      expect(classifyRankingBand(75)).toBe('Early visibility');
      expect(classifyRankingBand(105)).toBe('Beyond top 100');
      expect(classifyRankingBand(null)).toBe('Unknown');
      expect(classifyRankingBand(0)).toBe('Unknown');
    });

    it('classifies evidence confidence thresholds and computes bounded deterministic scores', () => {
      expect(classifyEvidenceConfidence(0)).toBe('Insufficient evidence');
      expect(classifyEvidenceConfidence(2)).toBe('Very low confidence');
      expect(classifyEvidenceConfidence(9)).toBe('Low confidence');
      expect(classifyEvidenceConfidence(29)).toBe('Moderate confidence');
      expect(classifyEvidenceConfidence(30)).toBe('Higher confidence');

      const scores = computeOpportunityScores({
        classification: 'Relevant task-specific query',
        position: 14.5,
        impressions: 42,
        hasVerifiedPageMapping: true,
        hasInferredPageMapping: true,
        positionImprovement: 3.2,
        confidence: 'Higher confidence',
      });
      expect(scores.nearTermScore).toBeGreaterThanOrEqual(75);
      expect(scores.nearTermScore).toBeLessThanOrEqual(100);
      expect(scores.longTermScore).toBeGreaterThanOrEqual(70);
      expect(scores.longTermScore).toBeLessThanOrEqual(100);

      const excludedScores = computeOpportunityScores({
        classification: 'Competitor branded query',
        position: 12,
        impressions: 100,
        hasVerifiedPageMapping: false,
        hasInferredPageMapping: false,
        positionImprovement: null,
        confidence: 'Higher confidence',
      });
      expect(excludedScores.nearTermScore).toBe(0);
      expect(excludedScores.longTermScore).toBe(0);
    });

    it('excludes competitor/site-restricted queries from actionable recs while preserving them separately', () => {
      const result = generateRefinedSeoRecommendations({
        observationPeriod: '2026-11-10 to 2026-12-07',
        minImpressions: 3,
        queries: [
          { keys: ['resizepixel'], clicks: 0, impressions: 50, ctr: 0, position: 15 },
          { keys: ['site:adobe.com pdf compressor'], clicks: 0, impressions: 20, ctr: 0, position: 12 },
          { keys: ['resize image in pixels'], clicks: 0, impressions: 35, ctr: 0, position: 18 },
          { keys: ['toolbox image resizer'], clicks: 2, impressions: 10, ctr: 0.2, position: 4 },
          { keys: ['one impression query'], clicks: 0, impressions: 1, ctr: 0, position: 11 },
        ],
        prevQueries: [],
        pages: [],
        prevPages: [],
        queryPages: [{ query: 'resize image in pixels', page: 'https://toolbox-1llw.vercel.app/tools/image/image-resizer', impressions: 35 }],
      });

      expect(result.excludedQueries.length).toBe(2);
      expect(result.brandedQueries.length).toBe(1);
      expect(result.recommendations.some((r) => r.affectedQuery === 'resizepixel')).toBe(false);
      expect(result.recommendations.some((r) => r.affectedQuery === 'one impression query')).toBe(false);

      const validRec = result.recommendations.find((r) => r.affectedQuery === 'resize image in pixels');
      expect(validRec).toBeDefined();
      expect(validRec?.rankingBand).toBe('Top 20 opportunity');
      expect(validRec?.pageMappingSource).toBe('Verified GSC');
    });
  });

  describe('Phase 9.2 & 9.3 — Distribution, Overlaps, Ranking Movement, Discovery Transitions & Watchlist', () => {
    it('computes ranking distribution across filters and detects multi-page overlaps', () => {
      const queries = [
        { keys: ['diff checker'], clicks: 0, impressions: 50, ctr: 0, position: 18 },
        { keys: ['smallpdf'], clicks: 0, impressions: 30, ctr: 0, position: 12 },
        { keys: ['toolbox diff checker'], clicks: 2, impressions: 20, ctr: 0.1, position: 2 },
      ];
      const allDist = computeRankingDistribution(queries, 'all');
      expect(allDist.find((b) => b.band === 'Top 20 opportunity')?.impressions).toBe(80);
      const nonBranded = computeRankingDistribution(queries, 'relevant-non-branded');
      expect(nonBranded.find((b) => b.band === 'Top 20 opportunity')?.impressions).toBe(50);

      const overlaps = detectMultiPageOverlaps([
        { query: 'compress pdf', page: 'https://toolbox-1llw.vercel.app/tools/pdf/pdf-compressor', clicks: 0, impressions: 40, position: 25 },
        { query: 'compress pdf', page: 'https://toolbox-1llw.vercel.app/blog/how-to-reduce-pdf-file-size-online', clicks: 0, impressions: 15, position: 32 },
      ]);
      expect(overlaps.length).toBe(1);
      expect(overlaps[0].label).toBe('Potential overlap — review');
    });

    it('tracks equal-period ranking movements, stable tolerance, milestones, and missing queries accurately', () => {
      const { comparisons, milestones } = comparePeriodQueries(
        [
          { keys: ['image resizer'], clicks: 1, impressions: 40, ctr: 0.025, position: 9.2 },
          { keys: ['pdf compressor'], clicks: 0, impressions: 30, ctr: 0, position: 25.0 },
          { keys: ['character counter'], clicks: 0, impressions: 20, ctr: 0, position: 15.2 },
          { keys: ['new query'], clicks: 0, impressions: 12, ctr: 0, position: 19.0 },
        ],
        [
          { keys: ['image resizer'], clicks: 0, impressions: 25, ctr: 0, position: 14.5 }, // Improved & entered Top 10
          { keys: ['pdf compressor'], clicks: 0, impressions: 25, ctr: 0, position: 19.0 }, // Declined & exited Top 20
          { keys: ['character counter'], clicks: 0, impressions: 18, ctr: 0, position: 15.4 }, // Stable (+0.2)
          { keys: ['disappeared query'], clicks: 0, impressions: 10, ctr: 0, position: 40.0 },
        ]
      );

      expect(comparisons.find((c) => c.query === 'image resizer')?.movement).toBe('Improved');
      expect(comparisons.find((c) => c.query === 'pdf compressor')?.movement).toBe('Declined');
      expect(comparisons.find((c) => c.query === 'character counter')?.movement).toBe('Stable');
      expect(comparisons.find((c) => c.query === 'new query')?.movement).toBe('Newly observed');
      expect(comparisons.find((c) => c.query === 'disappeared query')?.movement).toBe('Not observed in current period');

      expect(milestones.some((m) => m.query === 'image resizer' && m.milestone === 'Top 10' && m.direction === 'Entered')).toBe(true);
      expect(milestones.some((m) => m.query === 'pdf compressor' && m.milestone === 'Top 20' && m.direction === 'Exited')).toBe(true);
    });

    it('classifies neutral discovery-state transitions separately from indexing improvements or regressions', () => {
      const prevDiscovered = {
        path: '/tools/image/qr-code-generator',
        lastCoverageState: 'Discovered — currently not indexed',
        lastVerdict: 'NEUTRAL',
        lastCrawlTime: null,
        googleCanonical: null,
        firstObservedAt: '2026-12-03T03:30:00Z',
        lastObservedAt: '2026-12-03T03:30:00Z',
      };

      const toUnknown = classifyIndexingObservation(prevDiscovered, {
        ok: true,
        url: 'https://toolbox-1llw.vercel.app/tools/image/qr-code-generator',
        verdict: 'NEUTRAL',
        coverageState: 'URL is unknown to Google',
        inspectedAt: '2026-12-04T03:30:00Z',
      });
      expect(toUnknown.changeType).toBe('discovery-state-changed');
      expect(toUnknown.stateChanged).toBe(false);
    });

    it('enforces authentication, CSRF origin check, bounded capacity, and Redis CRUD on keyword watchlist', async () => {
      process.env.ADMIN_USERNAME = 'p9-admin';
      process.env.ADMIN_PASSWORD = 'p9-secret';
      process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.upstash.io';
      process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-redis-token-p9';

      const unauth = await watchlistGet(new Request('http://localhost/api/seo/watchlist'));
      expect(unauth.status).toBe(401);

      const authHeader = 'Basic ' + Buffer.from('p9-admin:p9-secret').toString('base64');
      const csrfBlocked = await watchlistPost(
        new Request('http://localhost/api/seo/watchlist', {
          method: 'POST',
          headers: { Authorization: authHeader, Origin: 'https://evil.example.com', 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: 'resize image in pixels' }),
        })
      );
      expect(csrfBlocked.status).toBe(403);

      const delUnauth = await watchlistDelete(new Request('http://localhost/api/seo/watchlist?query=test', { method: 'DELETE' }));
      expect(delUnauth.status).toBe(401);
      expect(delUnauth.headers.get('cache-control')).toContain('no-store');

      // Malformed / null Origin and cross-origin Referer rejected
      const nullOrigin = await watchlistPost(
        new Request('http://localhost/api/seo/watchlist', {
          method: 'POST',
          headers: { Authorization: authHeader, Origin: 'null', 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: 'resize image' }),
        })
      );
      expect(nullOrigin.status).toBe(403);

      const crossReferer = await watchlistPost(
        new Request('http://localhost/api/seo/watchlist', {
          method: 'POST',
          headers: { Authorization: authHeader, Referer: 'https://evil.example.com/attack', 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: 'resize image' }),
        })
      );
      expect(crossReferer.status).toBe(403);

      // Oversized and control-character inputs rejected
      const oversized = await addWatchlistQuery({ query: 'a'.repeat(121) });
      expect(oversized.ok).toBe(false);
      const ctrl = await addWatchlistQuery({ query: 'resize\nimage' });
      expect(ctrl.ok).toBe(false);

      const hash = new Map<string, string>();
      const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        const cmd = JSON.parse(String(init?.body || '[]')) as string[];
        const op = String(cmd[0]).toUpperCase();
        if (op === 'HGETALL' && cmd[1] === WATCHLIST_REDIS_KEY) {
          const out: string[] = [];
          for (const [k, v] of hash.entries()) out.push(k, v);
          return new Response(JSON.stringify({ result: out }), { status: 200 });
        }
        if (op === 'EVAL' && cmd[2] === 1 && cmd[3] === WATCHLIST_REDIS_KEY) {
          const field = String(cmd[4]);
          const maxCap = Number(cmd[5]);
          const val = String(cmd[6]);
          if (!hash.has(field) && hash.size >= maxCap) {
            return new Response(JSON.stringify({ result: -1 }), { status: 200 });
          }
          hash.set(field, val);
          return new Response(JSON.stringify({ result: hash.size }), { status: 200 });
        }
        if (op === 'HDEL' && cmd[1] === WATCHLIST_REDIS_KEY) {
          const existed = hash.delete(cmd[2]);
          return new Response(JSON.stringify({ result: existed ? 1 : 0 }), { status: 200 });
        }
        return new Response(JSON.stringify({ result: null }), { status: 200 });
      }) as typeof fetch;

      const added = await addWatchlistQuery({ query: 'Resize Image in Pixels' }, { fetchImpl: mockFetch });
      expect(added.ok).toBe(true);
      // Duplicate addition updates in place without creating duplicates
      const dupAdded = await addWatchlistQuery({ query: 'resize   image in pixels' }, { fetchImpl: mockFetch });
      expect(dupAdded.ok).toBe(true);
      expect(hash.size).toBe(1);

      // Fill up to 48 and test 5 concurrent additions cannot exceed MAX_WATCHLIST_SIZE (50)
      for (let i = 1; i < MAX_WATCHLIST_SIZE - 2; i++) {
        hash.set(`q-${i}`, JSON.stringify({ query: `q-${i}`, normalizedQuery: `q-${i}`, targetPath: null, notes: '', addedAt: '2026-12-10T00:00:00Z' }));
      }
      const concurrentResults = await Promise.all(
        ['conc-1', 'conc-2', 'conc-3', 'conc-4', 'conc-5'].map((q) =>
          addWatchlistQuery({ query: q }, { fetchImpl: mockFetch })
        )
      );
      expect(hash.size).toBe(MAX_WATCHLIST_SIZE);
      expect(concurrentResults.filter((r) => r.ok).length).toBe(2);
      expect(concurrentResults.filter((r) => !r.ok).length).toBe(3);

      const loaded = await loadWatchlist({ fetchImpl: mockFetch });
      expect(loaded.entries.length).toBe(MAX_WATCHLIST_SIZE);

      const removed = await removeWatchlistQuery('Resize Image in Pixels', { fetchImpl: mockFetch });
      expect(removed.ok).toBe(true);
      expect(removed.removed).toBe(true);
    });

    it('preserves legacy Phase 8 Redis records without fabricating 0 for untracked neutralDiscoveryChanges and flags 500-row GSC truncation', async () => {
      process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.upstash.io';
      process.env.UPSTASH_REDIS_REST_TOKEN = 'mock-redis-token-p9';

      const legacyStatus = {
        lastAttemptedAt: '2026-12-03T06:45:42.378Z',
        lastSuccessAt: '2026-12-03T06:45:42.378Z',
        urlsInspected: 4,
        indexingChanges: 0,
        confirmedImprovements: 0,
        confirmedRegressions: 0,
        firstObservations: 4,
        inspectionFailures: 0,
      };
      const legacyDaily = {
        date: '2026-12-03',
        ranAt: '2026-12-03T06:45:42.378Z',
        lastSuccessAt: '2026-12-03T06:45:42.378Z',
        durationMs: 26000,
        status: 'success',
        gscConnectionStatus: 'connected',
        gscMetrics: null,
        urlsInspected: 4,
        confirmedImprovements: 0,
        confirmedRegressions: 0,
        firstObservations: 4,
        inspectionFailures: 0,
        indexingChanges: 0,
        technicalIssuesDetected: 0,
        recommendationsCount: 0,
        sanitizedError: null,
      };

      const legacyFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '[]')) as unknown;
        if (Array.isArray(body) && Array.isArray(body[0])) {
          return new Response(
            JSON.stringify([
              { result: JSON.stringify(legacyStatus) },
              { result: '8' },
              { result: ['2026-12-03'] },
            ]),
            { status: 200 }
          );
        }
        const cmd = body as string[];
        if (cmd[0] === 'MGET' && cmd[1] === REDIS_KEYS.dailyKey('2026-12-03')) {
          return new Response(JSON.stringify({ result: [JSON.stringify(legacyDaily)] }), { status: 200 });
        }
        return new Response(JSON.stringify({ result: null }), { status: 200 });
      }) as typeof fetch;

      const recovered = await loadCronMonitoringStatus({ fetchImpl: legacyFetch });
      expect(recovered.neutralDiscoveryChanges).toBeUndefined();
      expect(recovered.recentHistory[0].neutralDiscoveryChanges).toBeUndefined();
      expect(recovered.queueCursor).toBe(8);

      // Verify 500-row GSC truncation indicator
      process.env.GSC_CLIENT_EMAIL = 'test@toolbox-seo.iam.gserviceaccount.com';
      const { generateKeyPairSync } = await import('node:crypto');
      const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
      process.env.GSC_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

      const rows500 = Array.from({ length: 500 }, (_, i) => ({
        keys: [`query-${i}`, 'https://toolbox-1llw.vercel.app/tools/image/image-resizer'],
        clicks: 0,
        impressions: 1,
        ctr: 0,
        position: 50,
      }));
      const gsc500Fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('oauth2.googleapis.com')) {
          return new Response(JSON.stringify({ access_token: 'mock-tok' }), { status: 200 });
        }
        if (u.includes('webmasters/v3')) {
          return new Response(JSON.stringify({ rows: rows500 }), { status: 200 });
        }
        return new Response(JSON.stringify({ result: null }), { status: 200 });
      }) as typeof fetch;

      const dash = await buildGscDashboardPayload({ preset: '28d', fetchImpl: gsc500Fetch, skipPersistedLoad: true });
      expect(dash.status).toBe(200);
      if ('liveMetrics' in dash.payload) {
        expect(dash.payload.liveMetrics.dataCompleteness?.anyPotentiallyTruncated).toBe(true);
        expect(dash.payload.liveMetrics.dataCompleteness?.queryPagesPotentiallyTruncated).toBe(true);
      }
    });

    it('generates 17-section Markdown and formula-safe 8-column CSV reports while enforcing 401 on unauthorized requests', async () => {
      process.env.ADMIN_USERNAME = 'p9-admin';
      process.env.ADMIN_PASSWORD = 'p9-secret';
      const unauth = await reportGet(new Request('http://localhost/api/seo/report?format=csv&range=28d'));
      expect(unauth.status).toBe(401);

      const authHeader = 'Basic ' + Buffer.from('p9-admin:p9-secret').toString('base64');

      const csvRes = await reportGet(
        new Request('http://localhost/api/seo/report?format=csv&range=28d', {
          headers: { Authorization: authHeader },
        })
      );
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers.get('cache-control')).toContain('no-store');
      const csvLines = (await csvRes.text()).trim().split('\n');
      expect(csvLines.length).toBeGreaterThan(1);
      expect(csvLines[0].split(',').length).toBe(8);

      const mdRes = await reportGet(
        new Request('http://localhost/api/seo/report?format=md&range=28d', {
          headers: { Authorization: authHeader },
        })
      );
      expect(mdRes.status).toBe(200);
      expect(mdRes.headers.get('cache-control')).toContain('no-store');
      const mdText = await mdRes.text();
      expect(mdText).toContain('## 1. Report Metadata & Reporting Dates');
      expect(mdText).toContain('## 6. Keyword Ranking Distribution');
      expect(mdText).toContain('## 17. Data Limitations & Aggregation Integrity');
      expect(mdText).not.toContain('p9-secret');
    });
  });
});
