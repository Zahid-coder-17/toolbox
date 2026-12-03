import { NextResponse } from 'next/server';
import { verifyAdminRequest, ADMIN_CACHE_HEADERS } from '@/lib/seo-monitoring/auth';
import { buildGscDashboardPayload } from '@/lib/seo-monitoring/dashboard-service';
import { DateRangePreset } from '@/lib/seo-monitoring/gsc-client';
import { buildCsvDocument } from '@/lib/seo-monitoring/technical-monitor';

export async function GET(request: Request) {
  const authError = verifyAdminRequest(request);
  if (authError) return authError;

  const { searchParams } = new URL(request.url);
  const format = (searchParams.get('format') || 'md').toLowerCase();
  const preset = (searchParams.get('range') || '28d') as DateRangePreset;
  const customStart = searchParams.get('startDate');
  const customEnd = searchParams.get('endDate');

  if (format !== 'csv' && format !== 'md') {
    return NextResponse.json({ error: 'Invalid export format. Expected csv or md.' }, { status: 400, headers: ADMIN_CACHE_HEADERS });
  }

  const { status, payload } = await buildGscDashboardPayload({
    preset,
    customStart,
    customEnd,
  });

  if (status !== 200 || 'error' in payload) {
    return NextResponse.json(payload, { status, headers: ADMIN_CACHE_HEADERS });
  }

  if (format === 'csv') {
    const headers = ['type', 'key_or_page', 'clicks', 'impressions', 'ctr_percent', 'avg_position', 'period'];
    const period = `${payload.dateWindow.startDate}_to_${payload.dateWindow.endDate}`;
    const rows: unknown[][] = [];

    if (payload.liveMetrics.available) {
      for (const q of payload.liveMetrics.queries) {
        rows.push(['live_query', q.keys[0], q.clicks, q.impressions, (q.ctr * 100).toFixed(2), q.position.toFixed(2), period]);
      }
      for (const p of payload.liveMetrics.pages) {
        rows.push(['live_page', p.keys[0], p.clicks, p.impressions, (p.ctr * 100).toFixed(2), p.position.toFixed(2), period]);
      }
    } else {
      for (const p of payload.historicalBaseline.priorityPages) {
        rows.push(['historical_baseline_page', p.path, p.clicks, p.impressions, '0.00', p.averagePosition.toFixed(2), payload.historicalBaseline.periodLabel]);
      }
    }

    for (const snap of payload.monitoringStatus.recentHistory) {
      const m = snap.gscMetrics;
      rows.push([
        `persisted_daily_snapshot (${snap.status})`,
        `inspected:${snap.urlsInspected};changes:${snap.indexingChanges};issues:${snap.technicalIssuesDetected}`,
        m ? m.clicks : 0,
        m ? m.impressions : 0,
        m ? (m.ctr * 100).toFixed(2) : '0.00',
        m && m.position !== null ? m.position.toFixed(2) : 'N/A',
        snap.date,
      ]);
    }

    for (const obs of payload.monitoringStatus.latestInspections) {
      rows.push([
        `persisted_url_inspection (${obs.changeType})`,
        `${obs.path} [${obs.previousState ?? 'none'} -> ${obs.currentCoverageState}]`,
        0,
        0,
        '0.00',
        obs.currentVerdict,
        obs.inspectedAt,
      ]);
    }

    const csv = buildCsvDocument(headers, rows);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="toolbox-seo-report-${preset}.csv"`,
        ...ADMIN_CACHE_HEADERS,
      },
    });
  }

  // Markdown report
  const cur = payload.liveMetrics.current;
  const prev = payload.liveMetrics.previous;
  const topPages = [...payload.liveMetrics.pages]
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 10);
  const topRecs = payload.recommendations.slice(0, 10);

  const mdLines = [
    `# ToolBox SEO Monitoring Report (${payload.dateWindow.startDate} to ${payload.dateWindow.endDate})`,
    '',
    `- **Connection Status**: ${payload.connectionStatus}`,
    `- **Property**: ${payload.propertyUrl} (${payload.propertyType})`,
    `- **Generated**: ${payload.lastSyncedAt}`,
    `- **Cron Schedule**: ${payload.monitoringStatus.schedule} (${payload.monitoringStatus.scheduleDescription})`,
    `- **Redis Connection Status**: ${payload.monitoringStatus.redisConnectionStatus}`,
    `- **Persistent Storage Status**: ${payload.monitoringStatus.storageStatus}`,
    `- **Last Successful Persisted Run**: ${payload.monitoringStatus.lastSuccessAt || 'Not yet recorded'}`,
    payload.monitoringStatus.storageError ? `- **Storage Error**: ${payload.monitoringStatus.storageError}` : '',
    '',
    '## Organic Performance Comparison',
    cur
      ? `- **Current (${payload.dateWindow.startDate} to ${payload.dateWindow.endDate})**: Clicks: **${cur.clicks}** | Impressions: **${cur.impressions}** | CTR: **${(cur.ctr * 100).toFixed(2)}%** | Weighted Avg Position: **${cur.position !== null ? cur.position.toFixed(2) : 'N/A'}**`
      : `- Live GSC API not available (${payload.errorMessage || 'Credentials not configured'}).`,
    prev
      ? `- **Previous Equal Period (${payload.dateWindow.prevStartDate} to ${payload.dateWindow.prevEndDate})**: Clicks: **${prev.clicks}** | Impressions: **${prev.impressions}** | CTR: **${(prev.ctr * 100).toFixed(2)}%** | Weighted Avg Position: **${prev.position !== null ? prev.position.toFixed(2) : 'N/A'}**`
      : '',
    '',
    '## Top-Performing Pages (Live)',
    ...(topPages.length > 0
      ? topPages.map((p) => `- ${p.keys[0]}: ${p.clicks} clicks, ${p.impressions} impr, pos ${p.position.toFixed(1)}`)
      : ['- No live page rows available for this period.']),
    '',
    '## Prioritized Recommendations',
    ...(topRecs.length > 0
      ? topRecs.map((r) => `- [${r.priority}] ${r.title}: ${r.supportingMetrics} — ${r.suggestedAction}`)
      : ['- No automated recommendations generated for this period.']),
    '',
    `## Historical Baselines (Dated Snapshots)`,
    `- **GSC Performance (${payload.historicalBaseline.periodLabel})**: **${payload.historicalBaseline.chartSummary.clicks}** clicks | **${payload.historicalBaseline.chartSummary.impressions}** impressions | **1.75%** CTR | Avg Position **${payload.historicalBaseline.chartSummary.averagePosition}**`,
    `- **Indexing Baseline (${payload.historicalIndexingBaseline.snapshotDate})**: **${payload.historicalIndexingBaseline.indexed} / ${payload.historicalIndexingBaseline.totalUrls}** indexed (**${payload.historicalIndexingBaseline.indexingRatePercent}%**), **${payload.historicalIndexingBaseline.discoveredNotIndexed}** discovered-not-indexed, **${payload.historicalIndexingBaseline.unknownToGoogle}** unknown to Google.`,
    '',
    '## Persisted Daily Monitoring History',
    ...(payload.monitoringStatus.recentHistory.length > 0
      ? payload.monitoringStatus.recentHistory.slice(0, 14).map(
          (h) =>
            `- **${h.date}** (${h.status}): ${h.gscMetrics ? `${h.gscMetrics.clicks} clicks, ${h.gscMetrics.impressions} impr` : 'GSC N/A'} | Inspected: ${h.urlsInspected} (Changes: ${h.indexingChanges}, First Obs: ${h.firstObservations}, Failed: ${h.inspectionFailures}) | Tech Issues: ${h.technicalIssuesDetected} | ${h.durationMs}ms`
        )
      : [`- No persisted daily monitoring snapshots available (${payload.monitoringStatus.storageError || payload.monitoringStatus.storageNote}).`]),
    '',
    '## Latest Persisted URL Indexing Observations',
    ...(payload.monitoringStatus.latestInspections.length > 0
      ? payload.monitoringStatus.latestInspections.map(
          (obs) =>
            `- **${obs.path}** (${obs.inspectedAt}): \`${obs.changeType}\` — Prev: ${obs.previousState ?? 'None'} -> Current: ${obs.currentCoverageState} (${obs.currentVerdict})`
        )
      : ['- No persisted URL inspection observations available yet.']),
    '',
    '## Data Limitations',
    '- Google Search Console reporting typically lags 2–3 days (conservative assumption).',
    '- Page, Query, Country, and Device aggregations are preserved separately.',
    '- Email delivery and automated competitor scraping are not active.',
  ].filter((l) => l !== undefined);

  return new NextResponse(mdLines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename="toolbox-seo-report-${preset}.md"`,
      ...ADMIN_CACHE_HEADERS,
    },
  });
}
