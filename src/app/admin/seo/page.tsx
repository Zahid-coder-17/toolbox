'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  TrendingUp,
  Search,
  CheckCircle2,
  AlertTriangle,
  FileCheck,
  ShieldCheck,
  Globe,
  RefreshCw,
  ExternalLink,
  Download,
  BarChart3,
  Link2,
  Layers,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type { GscDashboardPayload } from '@/lib/seo-monitoring/dashboard-service';
import type { TechnicalAuditSummary } from '@/lib/seo-monitoring/technical-monitor';
import type { DateRangePreset, UrlInspectionResult } from '@/lib/seo-monitoring/gsc-client';
import type { BacklinkProspectItem, BacklinkStatus } from '@/lib/seo-monitoring/baseline-and-inventories';
import type { DistributionFilter } from '@/lib/seo-monitoring/query-intelligence';

type DashboardTab =
  | 'overview'
  | 'trends'
  | 'keywords'
  | 'pages'
  | 'mapping'
  | 'geo'
  | 'indexing'
  | 'technical'
  | 'recommendations'
  | 'competitors'
  | 'backlinks'
  | 'reports';

const TABS: { id: DashboardTab; label: string }[] = [
  { id: 'overview', label: '1. Overview' },
  { id: 'trends', label: '2. Trends' },
  { id: 'keywords', label: '3. Keywords' },
  { id: 'pages', label: '4. Pages' },
  { id: 'mapping', label: '5. Query→Page' },
  { id: 'geo', label: '6. Countries & Devices' },
  { id: 'indexing', label: '7. Indexing' },
  { id: 'technical', label: '8. Technical SEO' },
  { id: 'recommendations', label: '9. Recommendations' },
  { id: 'competitors', label: '10. Competitors' },
  { id: 'backlinks', label: '11. Backlinks' },
  { id: 'reports', label: '12. Reports & Setup' },
];

const BACKLINK_STATUSES: BacklinkStatus[] = [
  'Research required',
  'Verified prospect',
  'Ready for owner review',
  'Approved for outreach',
  'Outreach sent',
  'Response received',
  'Accepted',
  'Live backlink verified',
  'Rejected',
  'Not suitable',
];

function MiniTrendChart({
  title,
  subtitle,
  points,
  valueFormatter,
  barColor,
}: {
  title: string;
  subtitle: string;
  points: { label: string; value: number }[];
  valueFormatter: (v: number) => string;
  barColor: string;
}) {
  const actualMax = points.length > 0 ? Math.max(...points.map((p) => p.value)) : 0;
  const visualScaleMax = Math.max(1, actualMax);
  return (
    <Card className="border-slate-200">
      <CardContent className="p-5 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
        {points.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
            No data points available for this period.
          </div>
        ) : (
          <div className="space-y-2">
            <div
              className="flex items-end gap-1 h-28 pt-2 border-b border-slate-200"
              role="img"
              aria-label={`${title} chart across ${points.length} days`}
            >
              {points.map((pt) => {
                const heightPct = pt.value <= 0 ? 0 : Math.max(4, Math.round((pt.value / visualScaleMax) * 100));
                return (
                  <div
                    key={pt.label}
                    className="flex-1 flex flex-col items-center justify-end h-full group"
                    title={`${pt.label}: ${valueFormatter(pt.value)}`}
                  >
                    {heightPct > 0 && (
                      <div
                        className={`w-full rounded-t ${barColor} transition-all`}
                        style={{ height: `${heightPct}%` }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>{points[0]?.label}</span>
              <span>Max: {valueFormatter(actualMax)}</span>
              <span>{points[points.length - 1]?.label}</span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function SEODashboardPage() {
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [rangePreset, setRangePreset] = useState<DateRangePreset>('28d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [minImpressions, setMinImpressions] = useState(5);

  const [data, setData] = useState<GscDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [technical, setTechnical] = useState<TechnicalAuditSummary | null>(null);
  const [techLoading, setTechLoading] = useState(false);

  const [inspectUrlsText, setInspectUrlsText] = useState(
    'https://toolbox-1llw.vercel.app/\nhttps://toolbox-1llw.vercel.app/tools/image/image-resizer\nhttps://toolbox-1llw.vercel.app/blog/how-to-resize-image-in-pixels'
  );
  const [inspectResults, setInspectResults] = useState<UrlInspectionResult[]>([]);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [cronRunning, setCronRunning] = useState(false);
  const [cronMessage, setCronMessage] = useState<string | null>(null);

  // Filters
  const [kwSearch, setKwSearch] = useState('');
  const [kwBucket, setKwBucket] = useState('all');
  const [kwSort, setKwSort] = useState<'impressions' | 'clicks' | 'position'>('impressions');
  const [distFilter, setDistFilter] = useState<DistributionFilter>('all');
  const [watchlistInput, setWatchlistInput] = useState('');
  const [watchlistBusy, setWatchlistBusy] = useState(false);
  const [watchlistMsg, setWatchlistMsg] = useState<string | null>(null);
  const [pageTypeFilter, setPageTypeFilter] = useState('all');

  // Local Backlink Tracker state (persisted via JSON export/import)
  const [backlinks, setBacklinks] = useState<BacklinkProspectItem[]>([]);
  const [backlinkStatusFilter, setBacklinkStatusFilter] = useState<string>('all');

  const loadGsc = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const qs = new URLSearchParams({
        range: rangePreset,
        minImpressions: String(minImpressions),
      });
      if (rangePreset === 'custom' && customStart && customEnd) {
        qs.set('startDate', customStart);
        qs.set('endDate', customEnd);
      }
      const res = await fetch(`/api/seo/gsc?${qs.toString()}`, { cache: 'no-store' });
      const json = (await res.json()) as GscDashboardPayload | { error: string };
      if (!res.ok || 'error' in json) {
        setFetchError('error' in json ? json.error : `HTTP ${res.status}`);
        return;
      }
      setData(json);
      setBacklinks((prev) => (prev.length > 0 ? prev : json.backlinkProspects));
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Failed to load SEO telemetry');
    } finally {
      setLoading(false);
    }
  }, [rangePreset, customStart, customEnd, minImpressions]);

  const loadTechnical = useCallback(async () => {
    setTechLoading(true);
    try {
      const res = await fetch('/api/seo/technical?maxPages=8', { cache: 'no-store' });
      if (res.ok) {
        setTechnical((await res.json()) as TechnicalAuditSummary);
      }
    } finally {
      setTechLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => {
      void loadGsc();
    });
  }, [loadGsc]);

  const handleRunInspection = async () => {
    setInspectLoading(true);
    setInspectError(null);
    try {
      const urls = inspectUrlsText
        .split(/\r?\n/)
        .map((u) => u.trim())
        .filter(Boolean)
        .slice(0, 5);
      const res = await fetch('/api/seo/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls }),
      });
      const json = (await res.json()) as { results?: UrlInspectionResult[]; message?: string; error?: string };
      if (!res.ok || json.error) {
        setInspectError(json.error || `HTTP ${res.status}`);
      } else {
        setInspectResults(json.results || []);
        if (json.message) setInspectError(json.message);
      }
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Inspection request failed');
    } finally {
      setInspectLoading(false);
    }
  };

  const handleRunCronNow = async () => {
    setCronRunning(true);
    setCronMessage(null);
    try {
      const res = await fetch('/api/seo/cron', { method: 'POST', cache: 'no-store' });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        storageError?: string;
        storageErrorCode?: string;
        sanitizedError?: string;
        ranAt?: string;
        urlsInspected?: number;
        issuesFound?: number;
      };
      if (!res.ok || !json.ok || json.error) {
        const msg =
          json.error ||
          json.storageError ||
          json.sanitizedError ||
          `Monitoring check failed (HTTP ${res.status}).`;
        const codeSuffix = json.storageErrorCode ? ` [${json.storageErrorCode}]` : '';
        setCronMessage(`Run failed${codeSuffix}: ${msg}`);
        await loadGsc();
      } else {
        setCronMessage(`Daily check completed at ${json.ranAt}: ${json.urlsInspected ?? 0} URLs inspected, ${json.issuesFound ?? 0} technical issues.`);
        await loadGsc();
      }
    } catch {
      setCronMessage('Monitoring check failed due to a network or request error.');
    } finally {
      setCronRunning(false);
    }
  };

  const handleAddWatchlist = async () => {
    if (!watchlistInput.trim()) return;
    setWatchlistBusy(true);
    setWatchlistMsg(null);
    try {
      const res = await fetch('/api/seo/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: watchlistInput.trim() }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setWatchlistMsg(json.error || `HTTP ${res.status}`);
      } else {
        setWatchlistInput('');
        setWatchlistMsg('Added query to persisted watchlist.');
        await loadGsc();
      }
    } catch {
      setWatchlistMsg('Failed to update watchlist.');
    } finally {
      setWatchlistBusy(false);
    }
  };

  const handleRemoveWatchlist = async (query: string) => {
    setWatchlistBusy(true);
    setWatchlistMsg(null);
    try {
      const res = await fetch(`/api/seo/watchlist?query=${encodeURIComponent(query)}`, {
        method: 'DELETE',
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setWatchlistMsg(json.error || `HTTP ${res.status}`);
      } else {
        setWatchlistMsg('Removed query from watchlist.');
        await loadGsc();
      }
    } catch {
      setWatchlistMsg('Failed to remove query from watchlist.');
    } finally {
      setWatchlistBusy(false);
    }
  };

  const handleExportBacklinksJson = () => {
    const blob = new Blob([JSON.stringify(backlinks, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'toolbox-backlink-prospects.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredQueries = useMemo(() => {
    if (!data?.liveMetrics.available) return [];
    return data.liveMetrics.queries
      .filter((q) => {
        const text = (q.keys[0] || '').toLowerCase();
        const matchText = text.includes(kwSearch.toLowerCase());
        const matchBucket = kwBucket === 'all' || q.positionBucket === kwBucket;
        return matchText && matchBucket;
      })
      .sort((a, b) => {
        if (kwSort === 'clicks') return b.clicks - a.clicks;
        if (kwSort === 'position') return a.position - b.position;
        return b.impressions - a.impressions;
      });
  }, [data, kwSearch, kwBucket, kwSort]);

  const filteredPages = useMemo(() => {
    if (!data?.liveMetrics.available) return [];
    return data.liveMetrics.pages.filter(
      (p) => pageTypeFilter === 'all' || p.pageType === pageTypeFilter
    );
  }, [data, pageTypeFilter]);

  const filteredBacklinks = useMemo(() => {
    return backlinks.filter(
      (b) => backlinkStatusFilter === 'all' || b.status === backlinkStatusFilter
    );
  }, [backlinks, backlinkStatusFilter]);

  const liveCur = data?.liveMetrics.current;
  const livePrev = data?.liveMetrics.previous;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 space-y-6">
      <Breadcrumbs items={[{ name: 'SEO Intelligence Dashboard', url: '/admin/seo' }]} />

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className={
                data?.connectionStatus === 'connected'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }
            >
              {data?.connectionStatus === 'connected'
                ? 'Live GSC API Connected'
                : data?.connectionStatus === 'error'
                  ? `GSC API Error (${data.errorCode || 'ERROR'})`
                  : 'GSC API Unconfigured (Historical Baseline Active)'}
            </Badge>
            {data && (
              <span className="text-xs text-slate-500">
                Window: {data.dateWindow.startDate} → {data.dateWindow.endDate} (conservative {data.dateWindow.reportingDelayDays}d lag assumption)
              </span>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            ToolBox SEO Monitoring &amp; Intelligence Dashboard
          </h1>
          <p className="text-sm text-slate-600">
            Authenticated Google Search Console analytics, bounded technical monitoring, and Phase 7 research inventories.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Reporting date range"
            value={rangePreset}
            onChange={(e) => setRangePreset(e.target.value as DateRangePreset)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
          >
            <option value="7d">Last 7 complete days</option>
            <option value="14d">Last 14 complete days</option>
            <option value="28d">Last 28 complete days</option>
            <option value="90d">Last 90 complete days</option>
            <option value="custom">Custom range</option>
          </select>

          {rangePreset === 'custom' && (
            <>
              <Input
                type="date"
                aria-label="Custom start date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="w-36 h-8 text-xs"
              />
              <Input
                type="date"
                aria-label="Custom end date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="w-36 h-8 text-xs"
              />
            </>
          )}

          <Button variant="outline" size="sm" onClick={loadGsc} disabled={loading} className="text-xs">
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Syncing...' : 'Refresh'}
          </Button>

          <Link href="/sitemap.xml" target="_blank">
            <Button variant="outline" size="sm" className="text-xs">
              <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
              Sitemap
            </Button>
          </Link>
        </div>
      </div>

      {fetchError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{fetchError}</span>
        </div>
      )}

      {data?.liveMetrics.dataCompleteness?.anyPotentiallyTruncated && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Potentially truncated GSC data: one or more dimensions reached the {data.liveMetrics.dataCompleteness.rowLimit}-row API limit (
            queries={String(data.liveMetrics.dataCompleteness.queriesPotentiallyTruncated)}, pages={String(data.liveMetrics.dataCompleteness.pagesPotentiallyTruncated)}, queryPages={String(data.liveMetrics.dataCompleteness.queryPagesPotentiallyTruncated)}).
          </span>
        </div>
      )}

      {/* 12-Section Navigation */}
      <nav aria-label="SEO Dashboard Sections" className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === t.id
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* 1. OVERVIEW */}
      {activeTab === 'overview' && data && (
        <div className="space-y-6">
          <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
            <span>
              <strong>Current Window:</strong> {data.dateWindow.startDate} to {data.dateWindow.endDate} ({data.dateWindow.days} complete days, {data.dateWindow.reportingDelayDays}-day lag assumption)
            </span>
            <span>
              <strong>Previous Equal Period:</strong> {data.dateWindow.prevStartDate} to {data.dateWindow.prevEndDate}
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="border-slate-200">
              <CardContent className="p-5 space-y-1">
                <div className="text-xs font-semibold text-slate-500">Live Clicks ({data.dateWindow.preset})</div>
                <div className="text-2xl font-black text-slate-900">
                  {liveCur ? liveCur.clicks.toLocaleString() : 'Unavailable'}
                </div>
                <div className="text-[11px] text-slate-500">
                  {livePrev
                    ? livePrev.clicks === 0
                      ? liveCur && liveCur.clicks > 0
                        ? 'Prev: 0 (New activity)'
                        : 'Prev: 0 (N/A)'
                      : `Prev period: ${livePrev.clicks.toLocaleString()}`
                    : 'Connect GSC credentials for live data'}
                </div>
              </CardContent>
            </Card>
            <Card className="border-slate-200">
              <CardContent className="p-5 space-y-1">
                <div className="text-xs font-semibold text-slate-500">Live Impressions</div>
                <div className="text-2xl font-black text-slate-900">
                  {liveCur ? liveCur.impressions.toLocaleString() : 'Unavailable'}
                </div>
                <div className="text-[11px] text-slate-500">
                  {livePrev
                    ? livePrev.impressions === 0
                      ? liveCur && liveCur.impressions > 0
                        ? 'Prev: 0 (New activity)'
                        : 'Prev: 0 (N/A)'
                      : `Prev period: ${livePrev.impressions.toLocaleString()}`
                    : 'Never fabricated when offline'}
                </div>
              </CardContent>
            </Card>
            <Card className="border-slate-200">
              <CardContent className="p-5 space-y-1">
                <div className="text-xs font-semibold text-slate-500">Aggregate CTR</div>
                <div className="text-2xl font-black text-slate-900">
                  {liveCur ? `${(liveCur.ctr * 100).toFixed(2)}%` : 'Unavailable'}
                </div>
                <div className="text-[11px] text-slate-500">Total clicks ÷ total impressions</div>
              </CardContent>
            </Card>
            <Card className="border-slate-200">
              <CardContent className="p-5 space-y-1">
                <div className="text-xs font-semibold text-slate-500">Weighted Avg Position</div>
                <div className="text-2xl font-black text-slate-900">
                  {liveCur && liveCur.position !== null ? liveCur.position.toFixed(2) : 'Unavailable'}
                </div>
                <div className="text-[11px] text-slate-500">Lower values indicate better visibility</div>
              </CardContent>
            </Card>
          </div>

          {/* Priority Tool Performance */}
          <Card className="border-slate-200">
            <CardContent className="p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">Priority Tool Performance (GSC Page Dimension)</h2>
                <span className="text-[11px] text-slate-500">Anchored to src/config/tools.ts routes</span>
              </div>
              {data.priorityToolsPerformance.length === 0 ? (
                <p className="text-xs text-slate-500">Connect live GSC credentials to inspect priority tool performance.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                    <thead className="bg-slate-50 text-slate-600 uppercase">
                      <tr>
                        <th className="px-3 py-2">Tool</th>
                        <th className="px-3 py-2">Clicks</th>
                        <th className="px-3 py-2">Impr (Prev)</th>
                        <th className="px-3 py-2">CTR</th>
                        <th className="px-3 py-2">Avg Pos (Move)</th>
                        <th className="px-3 py-2">Top Verified Queries</th>
                        <th className="px-3 py-2">Related Guide</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.priorityToolsPerformance.map((pt) => (
                        <tr key={pt.id}>
                          <td className="px-3 py-2 font-medium text-slate-900">
                            <div>{pt.name}</div>
                            <div className="text-[11px] text-slate-500">{pt.path}</div>
                          </td>
                          <td className="px-3 py-2">{pt.clicks}</td>
                          <td className="px-3 py-2">
                            {pt.impressions} ({pt.prevImpressions !== null ? pt.prevImpressions : 'N/A'})
                          </td>
                          <td className="px-3 py-2">{(pt.ctr * 100).toFixed(2)}%</td>
                          <td className="px-3 py-2">
                            {pt.position !== null ? pt.position.toFixed(2) : 'N/A'}
                            {pt.positionImprovement !== null && ` (${pt.positionImprovement >= 0 ? '+' : ''}${pt.positionImprovement.toFixed(2)})`}
                          </td>
                          <td className="px-3 py-2">
                            {pt.verifiedQueries.length > 0
                              ? pt.verifiedQueries.slice(0, 2).map((vq) => `${vq.query} (${vq.impressions})`).join(', ')
                              : 'None reported'}
                          </td>
                          <td className="px-3 py-2">
                            {pt.relatedArticles.length > 0
                              ? pt.relatedArticles.map((a) => `${a.slug} (${a.impressions} impr)`).join(', ')
                              : 'None'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Site Inventory & Historical Baseline Side-by-Side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="border-blue-100 bg-blue-50/30">
              <CardContent className="p-6 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Globe className="h-4 w-4 text-blue-600" />
                  Production Inventory ({data.siteInventory.totalIndexable} Sitemap URLs)
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs text-slate-700">
                  <div>Tools: <strong>{data.siteInventory.tools}</strong></div>
                  <div>Categories: <strong>{data.siteInventory.categories}</strong></div>
                  <div>Blog Articles: <strong>{data.siteInventory.articles}</strong></div>
                  <div>Legal / Info: <strong>{data.siteInventory.legalPages}</strong></div>
                </div>
                <div className="text-[11px] text-slate-500">
                  Last synced: {new Date(data.lastSyncedAt).toLocaleString()} • Property: {data.propertyUrl}
                </div>
              </CardContent>
            </Card>

            <Card className="border-slate-200 bg-slate-50/60">
              <CardContent className="p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-bold text-slate-900">
                    Historical GSC Baseline ({data.historicalBaseline.periodLabel})
                  </div>
                  <Badge variant="outline" className="text-[11px]">Historical Snapshot</Badge>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div>Clicks: <strong>{data.historicalBaseline.chartSummary.clicks}</strong></div>
                  <div>Impr: <strong>{data.historicalBaseline.chartSummary.impressions}</strong></div>
                  <div>CTR: <strong>{(data.historicalBaseline.chartSummary.ctr * 100).toFixed(2)}%</strong></div>
                  <div>Avg Pos: <strong>{data.historicalBaseline.chartSummary.averagePosition}</strong></div>
                </div>
                <p className="text-[11px] text-slate-500">{data.historicalBaseline.note}</p>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* 2. TRENDS */}
      {activeTab === 'trends' && data && (
        <div className="space-y-4">
          <p className="text-xs text-slate-600">
            Actual daily GSC Search Analytics (date dimension) for {data.dateWindow.startDate} to {data.dateWindow.endDate}, kept strictly separate from rolling 28-day snapshots. For Average Position, lower numbers indicate higher search visibility.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <MiniTrendChart
              title="Actual Daily Organic Clicks"
              subtitle="GSC date-dimension clicks per day"
              points={data.liveMetrics.daily.map((d) => ({ label: d.keys[0], value: d.clicks }))}
              valueFormatter={(v) => String(v)}
              barColor="bg-blue-600"
            />
            <MiniTrendChart
              title="Actual Daily Search Impressions"
              subtitle="GSC date-dimension impressions per day"
              points={data.liveMetrics.daily.map((d) => ({ label: d.keys[0], value: d.impressions }))}
              valueFormatter={(v) => String(v)}
              barColor="bg-indigo-600"
            />
            <MiniTrendChart
              title="Daily CTR (%)"
              subtitle="Daily clicks ÷ daily impressions"
              points={data.liveMetrics.daily.map((d) => ({ label: d.keys[0], value: +(d.ctr * 100).toFixed(2) }))}
              valueFormatter={(v) => `${v}%`}
              barColor="bg-emerald-600"
            />
            <MiniTrendChart
              title="Daily Average Position"
              subtitle="Lower values represent better average rankings"
              points={data.liveMetrics.daily.map((d) => ({ label: d.keys[0], value: +d.position.toFixed(1) }))}
              valueFormatter={(v) => String(v)}
              barColor="bg-amber-500"
            />
          </div>
        </div>
      )}

      {/* 3. KEYWORDS */}
      {activeTab === 'keywords' && data && (
        <div className="space-y-6">
          {/* Keyword Ranking Distribution */}
          <Card className="border-slate-200">
            <CardContent className="p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Keyword Ranking Distribution (Unrounded Avg Position Bands)</h2>
                  <p className="text-[11px] text-slate-500">
                    Reported query counts reflect GSC-returned rows (not all keywords known to Google). Average-position bands are not guaranteed live SERP placements.
                  </p>
                </div>
                <select
                  aria-label="Ranking distribution filter"
                  value={distFilter}
                  onChange={(e) => setDistFilter(e.target.value as DistributionFilter)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                >
                  <option value="all">All reported queries</option>
                  <option value="relevant-non-branded">Relevant non-branded queries</option>
                  <option value="toolbox-branded">ToolBox branded queries</option>
                  <option value="excluded">Excluded competitor / irrelevant</option>
                </select>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                  <thead className="bg-slate-50 text-slate-600 uppercase">
                    <tr>
                      <th className="px-3 py-2">Band</th>
                      <th className="px-3 py-2">Queries</th>
                      <th className="px-3 py-2">Impressions</th>
                      <th className="px-3 py-2">Impr Share</th>
                      <th className="px-3 py-2">Clicks</th>
                      <th className="px-3 py-2">CTR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(data.rankingDistribution?.[distFilter] || []).map((b) => (
                      <tr key={b.band}>
                        <td className="px-3 py-2 font-medium text-slate-900">{b.band}</td>
                        <td className="px-3 py-2">{b.queryCount}</td>
                        <td className="px-3 py-2">{b.impressions}</td>
                        <td className="px-3 py-2">{b.impressionSharePercent.toFixed(1)}%</td>
                        <td className="px-3 py-2">{b.clicks}</td>
                        <td className="px-3 py-2">{(b.ctr * 100).toFixed(2)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Keyword Ranking Movements & Milestones */}
          <Card className="border-slate-200">
            <CardContent className="p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  Equal-Period Keyword Movements ({data.keywordMovements?.length ?? 0}) &amp; Milestones ({data.rankingMilestones?.length ?? 0})
                </h2>
                <span className="text-[11px] text-slate-500">Stable tolerance: ±0.5 positions; positive delta = improved</span>
              </div>
              {data.rankingMilestones && data.rankingMilestones.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {data.rankingMilestones.slice(0, 8).map((m, idx) => (
                    <Badge key={`${m.query}-${m.milestone}-${idx}`} variant="outline" className="text-[11px]">
                      {m.direction} {m.milestone}: &quot;{m.query}&quot; ({m.currentImpressions} impr{m.isLowConfidence ? ', Low Conf' : ''})
                    </Badge>
                  ))}
                </div>
              )}
              {data.keywordMovements && data.keywordMovements.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                    <thead className="bg-slate-50 text-slate-600 uppercase">
                      <tr>
                        <th className="px-3 py-2">Query</th>
                        <th className="px-3 py-2">Movement</th>
                        <th className="px-3 py-2">Cur Pos</th>
                        <th className="px-3 py-2">Prev Pos</th>
                        <th className="px-3 py-2">Delta</th>
                        <th className="px-3 py-2">Impr (Delta)</th>
                        <th className="px-3 py-2">Confidence</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.keywordMovements.slice(0, 25).map((m) => (
                        <tr key={m.query}>
                          <td className="px-3 py-2 font-medium text-slate-900">{m.query}</td>
                          <td className="px-3 py-2">{m.movement}</td>
                          <td className="px-3 py-2">{m.currentPosition !== null ? m.currentPosition.toFixed(2) : 'N/A'}</td>
                          <td className="px-3 py-2">{m.prevPosition !== null ? m.prevPosition.toFixed(2) : 'N/A'}</td>
                          <td className="px-3 py-2">{m.positionImprovement !== null ? `${m.positionImprovement >= 0 ? '+' : ''}${m.positionImprovement.toFixed(2)}` : 'N/A'}</td>
                          <td className="px-3 py-2">{m.currentImpressions ?? 0} ({m.impressionChange !== null ? `${m.impressionChange >= 0 ? '+' : ''}${m.impressionChange}` : 'N/A'})</td>
                          <td className="px-3 py-2">{m.confidence}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-slate-500">No equal-period keyword movement rows available yet.</p>
              )}
            </CardContent>
          </Card>

          {/* Protected Keyword Watchlist */}
          <Card className="border-slate-200">
            <CardContent className="p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">Protected Keyword Watchlist ({data.watchlist?.length ?? 0} / 50)</h2>
                <div className="flex items-center gap-2">
                  <Input
                    aria-label="Add query to watchlist"
                    placeholder="Add target query..."
                    value={watchlistInput}
                    onChange={(e) => setWatchlistInput(e.target.value)}
                    className="h-8 text-xs w-52"
                  />
                  <Button variant="outline" size="sm" onClick={handleAddWatchlist} disabled={watchlistBusy} className="text-xs">
                    Add
                  </Button>
                </div>
              </div>
              {watchlistMsg && <p className="text-xs text-blue-700">{watchlistMsg}</p>}
              {data.watchlist && data.watchlist.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {data.watchlist.map((w) => (
                    <div key={w.normalizedQuery} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs">
                      <span>{w.query}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveWatchlist(w.query)}
                        disabled={watchlistBusy}
                        className="text-slate-400 hover:text-red-600 font-bold"
                        aria-label={`Remove ${w.query} from watchlist`}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">No tracked queries in watchlist yet.</p>
              )}
            </CardContent>
          </Card>

        <Card className="border-slate-200">
          <CardContent className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <Input
                    aria-label="Filter keywords"
                    placeholder="Filter search query..."
                    value={kwSearch}
                    onChange={(e) => setKwSearch(e.target.value)}
                    className="pl-8 h-8 text-xs w-56"
                  />
                </div>
                <select
                  aria-label="Position bucket filter"
                  value={kwBucket}
                  onChange={(e) => setKwBucket(e.target.value)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                >
                  <option value="all">All Positions</option>
                  <option value="Top 3">Top 3</option>
                  <option value="Top 10">Top 10</option>
                  <option value="Top 20 opportunity">Top 20 opportunity</option>
                  <option value="Top 30 opportunity">Top 30 opportunity</option>
                  <option value="Developing visibility">Developing visibility</option>
                  <option value="Early visibility">Early visibility</option>
                  <option value="Beyond top 100">Beyond top 100</option>
                </select>
                <select
                  aria-label="Sort keywords"
                  value={kwSort}
                  onChange={(e) => setKwSort(e.target.value as 'impressions' | 'clicks' | 'position')}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                >
                  <option value="impressions">Sort: Impressions</option>
                  <option value="clicks">Sort: Clicks</option>
                  <option value="position">Sort: Best Position</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <span>Low-sample threshold:</span>
                <Input
                  type="number"
                  min={1}
                  max={1000}
                  value={minImpressions}
                  onChange={(e) => setMinImpressions(Math.max(1, Number(e.target.value) || 1))}
                  className="w-20 h-8 text-xs"
                />
              </label>
            </div>

            {!data.liveMetrics.available ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-6 text-xs text-slate-600">
                Live GSC query data is unavailable ({data.errorMessage || 'service account credentials not configured'}). GSC impressions are never fabricated.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                  <thead className="bg-slate-50 text-slate-600 uppercase">
                    <tr>
                      <th className="px-3 py-2">Query</th>
                      <th className="px-3 py-2">Clicks</th>
                      <th className="px-3 py-2">Impressions</th>
                      <th className="px-3 py-2">CTR</th>
                      <th className="px-3 py-2">Avg Pos</th>
                      <th className="px-3 py-2">Bucket</th>
                      <th className="px-3 py-2">Sample</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredQueries.map((q) => (
                      <tr key={q.keys[0]}>
                        <td className="px-3 py-2 font-medium text-slate-900">{q.keys[0]}</td>
                        <td className="px-3 py-2">{q.clicks}</td>
                        <td className="px-3 py-2">{q.impressions}</td>
                        <td className="px-3 py-2">{(q.ctr * 100).toFixed(2)}%</td>
                        <td className="px-3 py-2">{q.position.toFixed(1)}</td>
                        <td className="px-3 py-2">{q.positionBucket}</td>
                        <td className="px-3 py-2">
                          <Badge variant="outline" className="text-[10px]">
                            {q.isLowSample ? 'Low Sample' : 'Sufficient'}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
        </div>
      )}

      {/* 4. PAGES */}
      {activeTab === 'pages' && data && (
        <Card className="border-slate-200">
          <CardContent className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">Page-Level Performance &amp; Historical Priority Baseline</h2>
              <select
                aria-label="Filter page type"
                value={pageTypeFilter}
                onChange={(e) => setPageTypeFilter(e.target.value)}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Page Types</option>
                <option value="Homepage">Homepage</option>
                <option value="Category">Category</option>
                <option value="Tool">Tool</option>
                <option value="Blog Article">Blog Article</option>
                <option value="Legal / Info">Legal / Info</option>
              </select>
            </div>

            {data.liveMetrics.available ? (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                  <thead className="bg-slate-50 text-slate-600 uppercase">
                    <tr>
                      <th className="px-3 py-2">Page</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Clicks</th>
                      <th className="px-3 py-2">Impressions</th>
                      <th className="px-3 py-2">CTR</th>
                      <th className="px-3 py-2">Avg Pos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPages.map((p) => (
                      <tr key={p.keys[0]}>
                        <td className="px-3 py-2 font-medium text-slate-900">{p.keys[0]}</td>
                        <td className="px-3 py-2">{p.pageType}</td>
                        <td className="px-3 py-2">{p.clicks}</td>
                        <td className="px-3 py-2">{p.impressions}</td>
                        <td className="px-3 py-2">{(p.ctr * 100).toFixed(2)}%</td>
                        <td className="px-3 py-2">{p.position.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Showing verified historical baseline ({data.historicalBaseline.periodLabel}) for priority tools &amp; articles while live GSC API is unconfigured:
                </p>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                    <thead className="bg-slate-50 text-slate-600 uppercase">
                      <tr>
                        <th className="px-3 py-2">Priority Page</th>
                        <th className="px-3 py-2">Clicks</th>
                        <th className="px-3 py-2">Impressions</th>
                        <th className="px-3 py-2">Avg Pos</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.historicalBaseline.priorityPages.map((p) => (
                        <tr key={p.path}>
                          <td className="px-3 py-2 font-medium text-slate-900">{p.path}</td>
                          <td className="px-3 py-2">{p.clicks}</td>
                          <td className="px-3 py-2">{p.impressions}</td>
                          <td className="px-3 py-2">{p.averagePosition}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 5. QUERY-TO-PAGE MAPPING */}
      {activeTab === 'mapping' && data && (
        <div className="space-y-6">
          {data.multiPageOverlaps && data.multiPageOverlaps.length > 0 && (
            <Card className="border-amber-200 bg-amber-50/30">
              <CardContent className="p-6 space-y-3">
                <h2 className="text-sm font-bold text-slate-900">
                  Multi-Page Overlap Detection ({data.multiPageOverlaps.length})
                </h2>
                <p className="text-xs text-slate-600">
                  Queries associated with multiple ToolBox URLs in verified GSC data are labeled for review and are not automatically classified as harmful cannibalization.
                </p>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                    <thead className="bg-slate-50 text-slate-600 uppercase">
                      <tr>
                        <th className="px-3 py-2">Query</th>
                        <th className="px-3 py-2">Associated Pages</th>
                        <th className="px-3 py-2">Total Impr</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.multiPageOverlaps.map((ov) => (
                        <tr key={ov.query}>
                          <td className="px-3 py-2 font-medium">{ov.query}</td>
                          <td className="px-3 py-2">
                            {ov.pages.map((p) => `${p.path} (${p.impressions} impr, pos ${p.position.toFixed(1)})`).join(' | ')}
                          </td>
                          <td className="px-3 py-2">{ov.totalImpressions}</td>
                          <td className="px-3 py-2"><Badge variant="outline">{ov.label}</Badge></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

        <Card className="border-slate-200">
          <CardContent className="p-6 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">Query-to-Page Mapping (Verified GSC vs. Inferred Phase 2)</h2>
            <p className="text-xs text-slate-600">
              Verified mappings come strictly from combined GSC <code>[&apos;query&apos;, &apos;page&apos;]</code> API requests, never by joining separate reports.
            </p>
            {data.liveMetrics.available && data.liveMetrics.queryPages.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                  <thead className="bg-slate-50 text-slate-600 uppercase">
                    <tr>
                      <th className="px-3 py-2">Query</th>
                      <th className="px-3 py-2">Landing Page</th>
                      <th className="px-3 py-2">Clicks</th>
                      <th className="px-3 py-2">Impr (Prev)</th>
                      <th className="px-3 py-2">Pos (Prev)</th>
                      <th className="px-3 py-2">Verification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.liveMetrics.queryPages.map((qp, idx) => (
                      <tr key={`${qp.query}-${qp.page}-${idx}`}>
                        <td className="px-3 py-2 font-medium">{qp.query}</td>
                        <td className="px-3 py-2">{qp.page}</td>
                        <td className="px-3 py-2">{qp.clicks}</td>
                        <td className="px-3 py-2">{qp.impressions} ({qp.prevImpressions !== null ? qp.prevImpressions : 'N/A'})</td>
                        <td className="px-3 py-2">{qp.position.toFixed(1)} ({qp.prevPosition !== null ? qp.prevPosition.toFixed(1) : 'N/A'})</td>
                        <td className="px-3 py-2"><Badge variant="outline">{qp.verification}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                  <thead className="bg-slate-50 text-slate-600 uppercase">
                    <tr>
                      <th className="px-3 py-2">Query (Phase 2 Historical)</th>
                      <th className="px-3 py-2">Inferred Target Page</th>
                      <th className="px-3 py-2">Historical Impr</th>
                      <th className="px-3 py-2">Confidence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.inferredMappings.map((m) => (
                      <tr key={m.query}>
                        <td className="px-3 py-2 font-medium">{m.query}</td>
                        <td className="px-3 py-2">{m.inferredTargetPath}</td>
                        <td className="px-3 py-2">{m.historicalImpressions}</td>
                        <td className="px-3 py-2"><Badge variant="outline">Inferred ({m.mappingConfidence})</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
        </div>
      )}

      {/* 6. COUNTRIES & DEVICES */}
      {activeTab === 'geo' && data && (() => {
        const totalCountryImpr = data.liveMetrics.countries.reduce((a, c) => a + c.impressions, 0);
        const totalCountryClicks = data.liveMetrics.countries.reduce((a, c) => a + c.clicks, 0);
        const totalDeviceImpr = data.liveMetrics.devices.reduce((a, d) => a + d.impressions, 0);
        const totalDeviceClicks = data.liveMetrics.devices.reduce((a, d) => a + d.clicks, 0);
        return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="border-slate-200">
            <CardContent className="p-6 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">Country Breakdown (GSC Country Dimension)</h2>
              {data.liveMetrics.countries.length === 0 ? (
                <p className="text-xs text-slate-500">No live country data available.</p>
              ) : (
                <div className="overflow-x-auto">
                <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                  <thead className="bg-slate-50"><tr><th className="px-2 py-2">Country</th><th className="px-2 py-2">Clicks (Share)</th><th className="px-2 py-2">Impr (Share)</th><th className="px-2 py-2">CTR</th><th className="px-2 py-2">Pos</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.liveMetrics.countries.map((c) => (
                      <tr key={c.keys[0]}>
                        <td className="px-2 py-2 uppercase">{c.keys[0]}</td>
                        <td className="px-2 py-2">{c.clicks} ({totalCountryClicks > 0 ? ((c.clicks / totalCountryClicks) * 100).toFixed(1) : '0.0'}%)</td>
                        <td className="px-2 py-2">{c.impressions} ({totalCountryImpr > 0 ? ((c.impressions / totalCountryImpr) * 100).toFixed(1) : '0.0'}%)</td>
                        <td className="px-2 py-2">{(c.ctr * 100).toFixed(2)}%</td>
                        <td className="px-2 py-2">{c.position.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardContent className="p-6 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">Device Breakdown (Desktop / Mobile / Tablet / Other)</h2>
              {data.liveMetrics.devices.length === 0 ? (
                <p className="text-xs text-slate-500">No live device data available.</p>
              ) : (
                <div className="overflow-x-auto">
                <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                  <thead className="bg-slate-50"><tr><th className="px-2 py-2">Device</th><th className="px-2 py-2">Clicks (Share)</th><th className="px-2 py-2">Impr (Share)</th><th className="px-2 py-2">CTR</th><th className="px-2 py-2">Pos</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.liveMetrics.devices.map((d) => (
                      <tr key={d.keys[0]}>
                        <td className="px-2 py-2">{d.keys[0] || 'Unknown'}</td>
                        <td className="px-2 py-2">{d.clicks} ({totalDeviceClicks > 0 ? ((d.clicks / totalDeviceClicks) * 100).toFixed(1) : '0.0'}%)</td>
                        <td className="px-2 py-2">{d.impressions} ({totalDeviceImpr > 0 ? ((d.impressions / totalDeviceImpr) * 100).toFixed(1) : '0.0'}%)</td>
                        <td className="px-2 py-2">{(d.ctr * 100).toFixed(2)}%</td>
                        <td className="px-2 py-2">{d.position.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
        );
      })()}

      {/* 7. INDEXING */}
      {activeTab === 'indexing' && (
        <Card className="border-slate-200">
          <CardContent className="p-6 space-y-4">
            <h2 className="text-sm font-bold text-slate-900">Bounded URL Inspection API (Max 5 ToolBox URLs per Request)</h2>
            <p className="text-xs text-slate-600">
              Uses official Google URL Inspection API (read-only). Note: URL Inspection does not trigger automated Request Indexing; use Google Search Console UI for manual indexing requests.
            </p>
            <textarea
              aria-label="URLs to inspect"
              rows={4}
              value={inspectUrlsText}
              onChange={(e) => setInspectUrlsText(e.target.value)}
              className="w-full rounded-lg border border-slate-200 p-3 text-xs font-mono"
            />
            <Button variant="primary" size="sm" onClick={handleRunInspection} disabled={inspectLoading} className="text-xs">
              <FileCheck className="h-3.5 w-3.5 mr-1.5" />
              {inspectLoading ? 'Inspecting...' : 'Run Bounded URL Inspection'}
            </Button>
            {inspectError && <p className="text-xs text-amber-700">{inspectError}</p>}
            {inspectResults.length > 0 && (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                  <thead className="bg-slate-50"><tr><th className="px-3 py-2">URL</th><th className="px-3 py-2">Verdict</th><th className="px-3 py-2">Coverage</th><th className="px-3 py-2">Google Canonical</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {inspectResults.map((r) => (
                      <tr key={r.url}><td className="px-3 py-2">{r.url}</td><td className="px-3 py-2">{r.verdict || r.error}</td><td className="px-3 py-2">{r.coverageState || '-'}</td><td className="px-3 py-2">{r.googleCanonical || '-'}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 8. TECHNICAL SEO */}
      {activeTab === 'technical' && (
        <Card className="border-slate-200">
          <CardContent className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Bounded Technical SEO &amp; Sitemap Monitor</h2>
              <Button variant="outline" size="sm" onClick={loadTechnical} disabled={techLoading} className="text-xs">
                <Wrench className="h-3.5 w-3.5 mr-1.5" />
                {techLoading ? 'Auditing...' : 'Run Bounded Audit (8 Priority Pages)'}
              </Button>
            </div>
            {technical ? (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>Sitemap URLs: <strong>{technical.sitemapUrlCount}</strong></div>
                  <div>Duplicates: <strong>{technical.sitemapHasDuplicates ? 'Yes' : 'No'}</strong></div>
                  <div>Pages Audited: <strong>{technical.pagesAudited} / {technical.totalConfiguredPages}</strong></div>
                  <div>Issues Found: <strong>{technical.issues.length}</strong></div>
                </div>
                {technical.issues.length === 0 ? (
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4" /> All audited pages passed title, description, canonical, H1, robots, and BreadcrumbList checks.
                  </div>
                ) : (
                  <ul className="space-y-1 text-red-700">
                    {technical.issues.map((iss, i) => (
                      <li key={i}>{iss.path} — {iss.type}: {iss.detail}</li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">Click &quot;Run Bounded Audit&quot; to verify live sitemap and metadata invariants.</p>
            )}
          </CardContent>
        </Card>
      )}

      {/* 9. RECOMMENDATIONS */}
      {activeTab === 'recommendations' && data && (
        <div className="space-y-6">
        <Card className="border-slate-200">
          <CardContent className="p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Sparkles className="h-4 w-4 text-blue-600" />
              Advisory SEO Recommendations ({data.recommendations.length})
            </div>
            {data.recommendations.length === 0 ? (
              <p className="text-xs text-slate-500">
                No live automated recommendations generated yet (requires live GSC API data above threshold {minImpressions}).
              </p>
            ) : (
              <div className="space-y-3">
                {data.recommendations.map((rec) => (
                  <div key={rec.id} className="rounded-xl border border-slate-200 p-4 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{rec.title}</span>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant="outline">{rec.category}</Badge>
                        {rec.queryClassification && <Badge variant="outline">{rec.queryClassification}</Badge>}
                        <Badge variant="outline">
                          Near: {rec.nearTermScore ?? rec.priorityScore} | Long: {rec.longTermScore ?? rec.priorityScore}
                        </Badge>
                        <Badge variant="outline">{rec.confidenceLevel || rec.confidence}</Badge>
                      </div>
                    </div>
                    <p className="text-slate-600">
                      {rec.reason} ({rec.supportingMetrics}) • Target: <strong>{rec.affectedPage}</strong> ({rec.pageMappingSource || rec.evidenceType})
                    </p>
                    <p className="text-blue-700 font-medium">{rec.suggestedAction}</p>
                    {rec.evidenceLimitations && (
                      <p className="text-[11px] text-slate-500">{rec.evidenceLimitations}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {data.excludedQueries && data.excludedQueries.length > 0 && (
          <Card className="border-slate-200">
            <CardContent className="p-6 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                Excluded Queries ({data.excludedQueries.length} Competitor / Site-Restricted / Irrelevant)
              </h3>
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                  <thead className="bg-slate-50 text-slate-600 uppercase">
                    <tr>
                      <th className="px-3 py-2">Query</th>
                      <th className="px-3 py-2">Classification</th>
                      <th className="px-3 py-2">Impr</th>
                      <th className="px-3 py-2">Clicks</th>
                      <th className="px-3 py-2">Avg Pos</th>
                      <th className="px-3 py-2">Exclusion Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.excludedQueries.map((ex) => (
                      <tr key={ex.query}>
                        <td className="px-3 py-2 font-medium">{ex.query}</td>
                        <td className="px-3 py-2">{ex.classification}</td>
                        <td className="px-3 py-2">{ex.impressions}</td>
                        <td className="px-3 py-2">{ex.clicks}</td>
                        <td className="px-3 py-2">{ex.position.toFixed(1)}</td>
                        <td className="px-3 py-2 text-slate-600">{ex.exclusionReason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}
        </div>
      )}

      {/* 10. COMPETITORS */}
      {activeTab === 'competitors' && data && (
        <Card className="border-slate-200">
          <CardContent className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Competitor Research Snapshots (Phase 7 Verified)</h2>
              <Badge variant="outline">Manual Research Snapshots</Badge>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                <thead className="bg-slate-50"><tr><th className="px-3 py-2">Tool</th><th className="px-3 py-2">Competitor</th><th className="px-3 py-2">Observed Behavior</th><th className="px-3 py-2">ToolBox Differentiation</th><th className="px-3 py-2">Date</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {data.competitors.map((c) => (
                    <tr key={c.id}>
                      <td className="px-3 py-2 font-medium">{c.priorityTool}</td>
                      <td className="px-3 py-2">{c.domain}</td>
                      <td className="px-3 py-2">{c.verifiedObservations}</td>
                      <td className="px-3 py-2 text-emerald-700">{c.differentiationOpportunity}</td>
                      <td className="px-3 py-2">{c.researchDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 11. BACKLINK PROSPECTS */}
      {activeTab === 'backlinks' && (
        <Card className="border-slate-200">
          <CardContent className="p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Link2 className="h-4 w-4 text-blue-600" />
                Backlink Prospect Tracker ({filteredBacklinks.length} / {backlinks.length})
              </div>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Filter backlink status"
                  value={backlinkStatusFilter}
                  onChange={(e) => setBacklinkStatusFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                >
                  <option value="all">All Statuses</option>
                  {BACKLINK_STATUSES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <Button variant="outline" size="sm" onClick={handleExportBacklinksJson} className="text-xs">
                  <Download className="h-3.5 w-3.5 mr-1.5" />
                  Export JSON
                </Button>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              Note: Status edits live in browser memory only and do not survive page refresh, browser restart, or Vercel redeployment; export JSON locally to persist changes.
            </p>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs text-left divide-y divide-slate-200">
                <thead className="bg-slate-50"><tr><th className="px-3 py-2">Website</th><th className="px-3 py-2">Category</th><th className="px-3 py-2">Method</th><th className="px-3 py-2">Priority</th><th className="px-3 py-2">Status</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBacklinks.map((b) => (
                    <tr key={b.id}>
                      <td className="px-3 py-2 font-medium">{b.websiteName}</td>
                      <td className="px-3 py-2">{b.category}</td>
                      <td className="px-3 py-2">{b.outreachMethod}</td>
                      <td className="px-3 py-2">{b.priority}</td>
                      <td className="px-3 py-2">
                        <select
                          aria-label={`Status for ${b.websiteName}`}
                          value={b.status}
                          onChange={(e) => {
                            const next = e.target.value as BacklinkStatus;
                            setBacklinks((prev) => prev.map((item) => (item.id === b.id ? { ...item, status: next } : item)));
                          }}
                          className="rounded border border-slate-200 px-2 py-1 text-[11px]"
                        >
                          {BACKLINK_STATUSES.map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 12. REPORTS & CONNECTION STATUS */}
      {activeTab === 'reports' && data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="border-slate-200">
            <CardContent className="p-6 space-y-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <BarChart3 className="h-4 w-4 text-blue-600" />
                Private SEO Report Exports (Formula-Safe CSV &amp; Markdown)
              </div>
              <p className="text-xs text-slate-600">
                All exports are served with <code>Cache-Control: no-store</code> and require HTTP Basic Authentication.
              </p>
              <div className="flex flex-wrap gap-2">
                <a href={`/api/seo/report?format=csv&range=${rangePreset}`}>
                  <Button variant="primary" size="sm" className="text-xs">
                    <Download className="h-3.5 w-3.5 mr-1.5" />
                    Download CSV ({rangePreset})
                  </Button>
                </a>
                <a href={`/api/seo/report?format=md&range=${rangePreset}`}>
                  <Button variant="outline" size="sm" className="text-xs">
                    <Download className="h-3.5 w-3.5 mr-1.5" />
                    Download Markdown ({rangePreset})
                  </Button>
                </a>
              </div>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardContent className="p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  Automated Monitoring &amp; GSC Connection Status
                </div>
                <Button variant="outline" size="sm" onClick={handleRunCronNow} disabled={cronRunning} className="text-xs">
                  <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${cronRunning ? 'animate-spin' : ''}`} />
                  {cronRunning ? 'Running Check...' : 'Run Daily Check Now'}
                </Button>
              </div>
              {cronMessage && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">{cronMessage}</div>
              )}
              <div className="text-xs space-y-1 text-slate-700">
                <div>GSC Connection: <strong>{data.connectionStatus}</strong> ({data.propertyUrl})</div>
                <div>Redis Connection Status: <strong>{data.monitoringStatus.redisConnectionStatus}</strong> | Persistent Storage: <strong>{data.monitoringStatus.storageStatus}</strong></div>
                <div>Schedule Configured: <strong>{data.monitoringStatus.schedulingConfigured ? `Yes (${data.monitoringStatus.schedule})` : 'No'}</strong> — {data.monitoringStatus.scheduleDescription}</div>
                <div>Last Attempted Execution: <strong>{data.monitoringStatus.lastAttemptedAt || 'Not yet recorded'}</strong>{data.monitoringStatus.lastAttemptStatus ? ` (${data.monitoringStatus.lastAttemptStatus})` : ''}</div>
                <div>Last Successful Persisted Execution: <strong>{data.monitoringStatus.lastSuccessAt || 'Not yet observed'}</strong></div>
                <div>Next Expected Execution: <strong>{data.monitoringStatus.nextExpectedRun}</strong></div>
                <div>Execution Duration: <strong>{data.monitoringStatus.lastDurationMs !== null ? `${data.monitoringStatus.lastDurationMs} ms` : 'N/A'}</strong> | Queue Cursor: <strong>{data.monitoringStatus.queueCursor}</strong></div>
                <div>URLs Inspected: <strong>{data.monitoringStatus.urlsInspected}</strong> | Confirmed Indexing Changes: <strong>{data.monitoringStatus.indexingChanges}</strong> (Improved: {data.monitoringStatus.confirmedImprovements}, Regressed: {data.monitoringStatus.confirmedRegressions}, Discovery State: {data.monitoringStatus.neutralDiscoveryChanges !== undefined ? data.monitoringStatus.neutralDiscoveryChanges : 'Not tracked'}, First Obs: {data.monitoringStatus.firstObservations}, Failed: {data.monitoringStatus.inspectionFailures})</div>
                <div>Technical Issues Detected: <strong>{data.monitoringStatus.technicalIssuesDetected !== null ? data.monitoringStatus.technicalIssuesDetected : 'N/A'}</strong></div>
                <div>Storage Details: {data.monitoringStatus.storageNote}</div>
                <div>Dec 3, 2026 Indexing Baseline (Historical): <strong>{data.historicalIndexingBaseline.indexed}/{data.historicalIndexingBaseline.totalUrls}</strong> indexed ({data.historicalIndexingBaseline.indexingRatePercent}%)</div>
                {data.monitoringStatus.storageError && (
                  <div className="text-red-700">
                    Storage Error{data.monitoringStatus.storageErrorCode ? ` (${data.monitoringStatus.storageErrorCode})` : ''}: {data.monitoringStatus.storageError}
                  </div>
                )}
                {data.monitoringStatus.sanitizedError && (
                  <div className="text-amber-700">Sanitized Error: {data.monitoringStatus.sanitizedError}</div>
                )}
                {data.missingCredentials.length > 0 && (
                  <div className="text-amber-700">Missing Env Vars: {data.missingCredentials.join(', ')}</div>
                )}
              </div>
              {data.credentialsSetupGuide && (
                <ul className="text-[11px] text-slate-600 space-y-1 list-disc pl-4">
                  {data.credentialsSetupGuide.setupSteps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {data.monitoringStatus.recentHistory.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <MiniTrendChart
                title="Rolling 28-Day Click Snapshots"
                subtitle="Persisted 28d rolling GSC clicks (not daily traffic)"
                points={[...data.monitoringStatus.recentHistory]
                  .reverse()
                  .map((h) => ({ label: h.date, value: h.gscMetrics?.clicks ?? 0 }))}
                valueFormatter={(v) => `${v} clicks`}
                barColor="bg-emerald-500"
              />
              <MiniTrendChart
                title="Rolling 28-Day Impression Snapshots"
                subtitle="Persisted 28d rolling GSC impressions (not daily traffic)"
                points={[...data.monitoringStatus.recentHistory]
                  .reverse()
                  .map((h) => ({ label: h.date, value: h.gscMetrics?.impressions ?? 0 }))}
                valueFormatter={(v) => `${v} impr`}
                barColor="bg-blue-500"
              />
              <MiniTrendChart
                title="Persisted Technical Issues Trend"
                subtitle="Daily bounded audit issues detected"
                points={[...data.monitoringStatus.recentHistory]
                  .reverse()
                  .map((h) => ({ label: h.date, value: h.technicalIssuesDetected }))}
                valueFormatter={(v) => `${v} issues`}
                barColor="bg-amber-500"
              />
            </div>
          )}

          <Card className="border-slate-200">
            <CardContent className="p-6 space-y-3">
              <div className="text-sm font-bold text-slate-900">Persisted Daily Monitoring History (Up to 30 Days)</div>
              {data.monitoringStatus.recentHistory.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 p-4 text-xs text-slate-500">
                  No persisted daily monitoring runs recorded yet. Unattended scheduling is only confirmed after an actual scheduled execution is persisted.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-3">Date</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Clicks / Impr</th>
                        <th className="py-2 pr-3">Inspected</th>
                        <th className="py-2 pr-3">Confirmed Changes</th>
                        <th className="py-2 pr-3">Tech Issues</th>
                        <th className="py-2">Duration</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.monitoringStatus.recentHistory.map((h) => (
                        <tr key={h.date} className="border-b border-slate-100 text-slate-700">
                          <td className="py-2 pr-3 font-medium">{h.date}</td>
                          <td className="py-2 pr-3">{h.status}</td>
                          <td className="py-2 pr-3">
                            {h.gscMetrics ? `${h.gscMetrics.clicks} / ${h.gscMetrics.impressions}` : 'N/A'}
                          </td>
                          <td className="py-2 pr-3">{h.urlsInspected}</td>
                          <td className="py-2 pr-3">
                            {h.indexingChanges} (+{h.confirmedImprovements} / -{h.confirmedRegressions})
                          </td>
                          <td className="py-2 pr-3">{h.technicalIssuesDetected}</td>
                          <td className="py-2">{h.durationMs} ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Footer note */}
      <div className="text-[11px] text-slate-400 flex items-center justify-between border-t border-slate-100 pt-4">
        <span className="flex items-center gap-1.5">
          <Layers className="h-3.5 w-3.5" /> ToolBox Administrative SEO Intelligence (Protected Route)
        </span>
        <span className="flex items-center gap-1.5">
          <TrendingUp className="h-3.5 w-3.5" /> Zero mock fallback in production
        </span>
      </div>
    </div>
  );
}
