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
    return NextResponse.json(
      { error: 'Invalid export format. Expected csv or md.' },
      { status: 400, headers: ADMIN_CACHE_HEADERS }
    );
  }

  const { status, payload } = await buildGscDashboardPayload({
    preset,
    customStart,
    customEnd,
  });

  if (status !== 200 || 'error' in payload) {
    return NextResponse.json(payload, { status, headers: ADMIN_CACHE_HEADERS });
  }

  const period = `${payload.dateWindow.startDate}_to_${payload.dateWindow.endDate}`;

  if (format === 'csv') {
    const headers = [
      'section',
      'key_or_page',
      'clicks',
      'impressions',
      'ctr_percent',
      'avg_position',
      'period',
      'notes',
    ];
    const rows: unknown[][] = [];

    if (payload.liveMetrics.available) {
      for (const d of payload.liveMetrics.daily) {
        rows.push([
          'actual_daily_gsc',
          d.keys[0],
          d.clicks,
          d.impressions,
          (d.ctr * 100).toFixed(2),
          d.position.toFixed(2),
          d.keys[0],
          'GSC date dimension',
        ]);
      }
      for (const q of payload.liveMetrics.queries) {
        rows.push([
          'live_query',
          q.keys[0],
          q.clicks,
          q.impressions,
          (q.ctr * 100).toFixed(2),
          q.position.toFixed(2),
          period,
          q.positionBucket,
        ]);
      }
      for (const m of payload.keywordMovements) {
        rows.push([
          `keyword_movement (${m.movement})`,
          m.query,
          m.currentClicks ?? 0,
          m.currentImpressions ?? 0,
          m.currentCtr !== null ? (m.currentCtr * 100).toFixed(2) : '0.00',
          m.currentPosition !== null ? m.currentPosition.toFixed(2) : 'N/A',
          period,
          `prevPos=${m.prevPosition !== null ? m.prevPosition.toFixed(2) : 'N/A'};delta=${m.positionImprovement !== null ? m.positionImprovement.toFixed(2) : 'N/A'};conf=${m.confidence}`,
        ]);
      }
      for (const b of payload.rankingDistribution.all) {
        rows.push([
          'ranking_distribution_all',
          b.band,
          b.clicks,
          b.impressions,
          (b.ctr * 100).toFixed(2),
          'N/A',
          period,
          `queries=${b.queryCount};share=${b.impressionSharePercent.toFixed(1)}%`,
        ]);
      }
      for (const ex of payload.excludedQueries) {
        rows.push([
          `excluded_query (${ex.classification})`,
          ex.query,
          ex.clicks,
          ex.impressions,
          ex.impressions > 0 ? ((ex.clicks / ex.impressions) * 100).toFixed(2) : '0.00',
          ex.position.toFixed(2),
          period,
          ex.exclusionReason,
        ]);
      }
      for (const p of payload.liveMetrics.pages) {
        rows.push([
          'live_page',
          p.keys[0],
          p.clicks,
          p.impressions,
          (p.ctr * 100).toFixed(2),
          p.position.toFixed(2),
          period,
          p.pageType,
        ]);
      }
      for (const qp of payload.liveMetrics.queryPages) {
        rows.push([
          'verified_query_page',
          `${qp.query} -> ${qp.page}`,
          qp.clicks,
          qp.impressions,
          (qp.ctr * 100).toFixed(2),
          qp.position.toFixed(2),
          period,
          qp.verification,
        ]);
      }
      for (const c of payload.liveMetrics.countries) {
        rows.push([
          'country_gsc',
          c.keys[0],
          c.clicks,
          c.impressions,
          (c.ctr * 100).toFixed(2),
          c.position.toFixed(2),
          period,
          'GSC country dimension',
        ]);
      }
      for (const dev of payload.liveMetrics.devices) {
        rows.push([
          'device_gsc',
          dev.keys[0],
          dev.clicks,
          dev.impressions,
          (dev.ctr * 100).toFixed(2),
          dev.position.toFixed(2),
          period,
          'GSC device dimension',
        ]);
      }
      for (const pt of payload.priorityToolsPerformance) {
        rows.push([
          'priority_tool',
          pt.path,
          pt.clicks,
          pt.impressions,
          (pt.ctr * 100).toFixed(2),
          pt.position !== null ? pt.position.toFixed(2) : 'N/A',
          period,
          pt.name,
        ]);
      }
    } else {
      for (const p of payload.historicalBaseline.priorityPages) {
        rows.push([
          'historical_baseline_page',
          p.path,
          p.clicks,
          p.impressions,
          '0.00',
          p.averagePosition.toFixed(2),
          payload.historicalBaseline.periodLabel,
          'Dated historical baseline',
        ]);
      }
    }

    for (const snap of payload.monitoringStatus.recentHistory) {
      const m = snap.gscMetrics;
      rows.push([
        `persisted_rolling_28d_snapshot (${snap.status})`,
        `inspected:${snap.urlsInspected};changes:${snap.indexingChanges};discovery:${snap.neutralDiscoveryChanges ?? 'not_tracked'};issues:${snap.technicalIssuesDetected}`,
        m ? m.clicks : 0,
        m ? m.impressions : 0,
        m ? (m.ctr * 100).toFixed(2) : '0.00',
        m && m.position !== null ? m.position.toFixed(2) : 'N/A',
        snap.date,
        'Rolling 28-day snapshot (not daily traffic)',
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
        obs.error || 'OK',
      ]);
    }

    for (const rec of payload.recommendations) {
      rows.push([
        `recommendation (${rec.category})`,
        rec.affectedQuery || rec.affectedPage,
        rec.currentClicks ?? 0,
        rec.currentImpressions ?? 0,
        '0.00',
        rec.currentPosition !== undefined ? rec.currentPosition.toFixed(2) : 'N/A',
        rec.observationPeriod,
        `score=${rec.priorityScore};conf=${rec.confidenceLevel || rec.confidence};${rec.suggestedAction}`,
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

  // Markdown report (17 structured sections)
  const cur = payload.liveMetrics.current;
  const prev = payload.liveMetrics.previous;
  const topPages = [...payload.liveMetrics.pages].sort((a, b) => b.impressions - a.impressions).slice(0, 15);
  const topQueries = [...payload.liveMetrics.queries].sort((a, b) => b.impressions - a.impressions).slice(0, 20);
  const topRecs = payload.recommendations.slice(0, 15);
  const totalCountryImpr = payload.liveMetrics.countries.reduce((a, c) => a + c.impressions, 0);
  const totalDeviceImpr = payload.liveMetrics.devices.reduce((a, d) => a + d.impressions, 0);

  const mdLines = [
    `# ToolBox SEO Monitoring Report (${payload.dateWindow.startDate} to ${payload.dateWindow.endDate})`,
    '',
    '## 1. Report Metadata & Reporting Dates',
    `- **Connection Status**: ${payload.connectionStatus}`,
    `- **Property**: ${payload.propertyUrl} (${payload.propertyType})`,
    `- **Current Period**: ${payload.dateWindow.startDate} to ${payload.dateWindow.endDate} (${payload.dateWindow.days} days; ${payload.dateWindow.reportingDelayDays}-day lag assumption)`,
    `- **Previous Equal Period**: ${payload.dateWindow.prevStartDate} to ${payload.dateWindow.prevEndDate}`,
    `- **Generated**: ${payload.lastSyncedAt}`,
    `- **Cron Schedule**: ${payload.monitoringStatus.schedule} (${payload.monitoringStatus.scheduleDescription})`,
    `- **Redis Connection Status**: ${payload.monitoringStatus.redisConnectionStatus} | **Storage**: ${payload.monitoringStatus.storageStatus}`,
    `- **Last Successful Persisted Run**: ${payload.monitoringStatus.lastSuccessAt || 'Not yet recorded'}`,
    payload.monitoringStatus.storageError ? `- **Storage Error**: ${payload.monitoringStatus.storageError}` : '',
    '',
    '## 2. Current & Previous Equal-Period Performance',
    cur
      ? `- **Current (${payload.dateWindow.startDate} to ${payload.dateWindow.endDate})**: Clicks: **${cur.clicks}** | Impressions: **${cur.impressions}** | CTR: **${(cur.ctr * 100).toFixed(2)}%** | Weighted Avg Position: **${cur.position !== null ? cur.position.toFixed(2) : 'N/A'}**`
      : `- Live GSC API not available (${payload.errorMessage || 'Credentials not configured'}).`,
    prev
      ? `- **Previous (${payload.dateWindow.prevStartDate} to ${payload.dateWindow.prevEndDate})**: Clicks: **${prev.clicks}** | Impressions: **${prev.impressions}** | CTR: **${(prev.ctr * 100).toFixed(2)}%** | Weighted Avg Position: **${prev.position !== null ? prev.position.toFixed(2) : 'N/A'}**`
      : '',
    '',
    '## 3. Actual Daily GSC Performance (date dimension)',
    ...(payload.liveMetrics.daily.length > 0
      ? payload.liveMetrics.daily.map(
          (d) => `- ${d.keys[0]}: ${d.clicks} clicks | ${d.impressions} impr | ${(d.ctr * 100).toFixed(2)}% CTR | pos ${d.position.toFixed(2)}`
        )
      : ['- No live daily GSC rows available.']),
    '',
    '## 4. Keyword Performance (Top 20 Reported)',
    ...(topQueries.length > 0
      ? topQueries.map(
          (q) => `- "${q.keys[0]}": ${q.clicks} clicks, ${q.impressions} impr, ${(q.ctr * 100).toFixed(2)}% CTR, pos ${q.position.toFixed(2)} (${q.positionBucket})`
        )
      : ['- No live keyword rows available.']),
    '',
    '## 5. Keyword Ranking Movements',
    ...(payload.keywordMovements.length > 0
      ? payload.keywordMovements.slice(0, 20).map(
          (m) =>
            `- "${m.query}" [${m.movement} | ${m.confidence}]: curPos=${m.currentPosition !== null ? m.currentPosition.toFixed(2) : 'N/A'}, prevPos=${m.prevPosition !== null ? m.prevPosition.toFixed(2) : 'N/A'}, delta=${m.positionImprovement !== null ? m.positionImprovement.toFixed(2) : 'N/A'}`
        )
      : ['- No keyword movement comparisons available.']),
    '',
    '## 6. Keyword Ranking Distribution (All Reported Queries)',
    ...payload.rankingDistribution.all.map(
      (b) => `- **${b.band}**: ${b.queryCount} queries | ${b.impressions} impr (${b.impressionSharePercent.toFixed(1)}%) | ${b.clicks} clicks | ${(b.ctr * 100).toFixed(2)}% CTR`
    ),
    '',
    '## 7. Relevant Keyword Opportunities',
    ...(topRecs.filter((r) => r.category === 'Keyword opportunity' || r.category === 'CTR opportunity').length > 0
      ? topRecs
          .filter((r) => r.category === 'Keyword opportunity' || r.category === 'CTR opportunity')
          .map(
            (r) => `- [${r.priority}] "${r.affectedQuery}" (${r.rankingBand || 'N/A'}, Near=${r.nearTermScore ?? r.priorityScore}, Long=${r.longTermScore ?? r.priorityScore}, ${r.confidenceLevel || r.confidence}): ${r.supportingMetrics} -> ${r.affectedPage} (${r.pageMappingSource || 'N/A'})`
          )
      : ['- No relevant non-branded keyword opportunities identified for this threshold.']),
    '',
    '## 8. Excluded Query Classifications',
    ...(payload.excludedQueries.length > 0
      ? payload.excludedQueries.slice(0, 20).map(
          (ex) => `- "${ex.query}" [${ex.classification}]: ${ex.impressions} impr, ${ex.clicks} clicks, pos ${ex.position.toFixed(2)} — ${ex.exclusionReason}`
        )
      : ['- No excluded competitor, site-restricted, or irrelevant queries in this period.']),
    '',
    '## 9. Page-Level Performance',
    ...(topPages.length > 0
      ? topPages.map((p) => `- ${p.keys[0]} (${p.pageType}): ${p.clicks} clicks, ${p.impressions} impr, pos ${p.position.toFixed(2)}`)
      : ['- No live page rows available.']),
    '',
    '## 10. Verified Query-to-Page Relationships',
    ...(payload.liveMetrics.queryPages.length > 0
      ? payload.liveMetrics.queryPages.slice(0, 20).map(
          (qp) => `- "${qp.query}" -> ${qp.page}: ${qp.clicks} clicks, ${qp.impressions} impr, pos ${qp.position.toFixed(2)}`
        )
      : ['- No verified query-page rows available.']),
    '',
    '## 11. Country Performance',
    ...(payload.liveMetrics.countries.length > 0
      ? payload.liveMetrics.countries.slice(0, 15).map(
          (c) => `- ${c.keys[0]}: ${c.clicks} clicks, ${c.impressions} impr (${totalCountryImpr > 0 ? ((c.impressions / totalCountryImpr) * 100).toFixed(1) : '0.0'}% share), pos ${c.position.toFixed(2)}`
        )
      : ['- No country rows available.']),
    '',
    '## 12. Device Performance',
    ...(payload.liveMetrics.devices.length > 0
      ? payload.liveMetrics.devices.map(
          (d) => `- ${d.keys[0]}: ${d.clicks} clicks, ${d.impressions} impr (${totalDeviceImpr > 0 ? ((d.impressions / totalDeviceImpr) * 100).toFixed(1) : '0.0'}% share), pos ${d.position.toFixed(2)}`
        )
      : ['- No device rows available.']),
    '',
    '## 13. Priority Tool Performance',
    ...(payload.priorityToolsPerformance.length > 0
      ? payload.priorityToolsPerformance.map(
          (pt) => `- **${pt.name}** (${pt.path}): ${pt.clicks} clicks, ${pt.impressions} impr, ${(pt.ctr * 100).toFixed(2)}% CTR, pos ${pt.position !== null ? pt.position.toFixed(2) : 'N/A'}`
        )
      : ['- Priority tool live metrics unavailable.']),
    '',
    '## 14. Indexing Observations & Transitions',
    `- **Dated Historical Indexing Baseline (${payload.historicalIndexingBaseline.snapshotDate})**: **${payload.historicalIndexingBaseline.indexed} / ${payload.historicalIndexingBaseline.totalUrls}** indexed (**${payload.historicalIndexingBaseline.indexingRatePercent}%**).`,
    ...(payload.monitoringStatus.latestInspections.length > 0
      ? payload.monitoringStatus.latestInspections.map(
          (obs) => `- **${obs.path}** (${obs.inspectedAt}): \`${obs.changeType}\` — Prev: ${obs.previousState ?? 'None'} -> Current: ${obs.currentCoverageState} (${obs.currentVerdict})`
        )
      : ['- No persisted URL inspection observations available yet.']),
    '',
    '## 15. Technical Monitoring & Rolling 28-Day Snapshots',
    ...(payload.monitoringStatus.recentHistory.length > 0
      ? payload.monitoringStatus.recentHistory.slice(0, 14).map(
          (h) =>
            `- **${h.date}** (${h.status}): ${h.gscMetrics ? `${h.gscMetrics.clicks} clicks, ${h.gscMetrics.impressions} impr (rolling 28d)` : 'GSC N/A'} | Inspected: ${h.urlsInspected} (Improved: ${h.confirmedImprovements}, Regressed: ${h.confirmedRegressions}, Discovery: ${h.neutralDiscoveryChanges !== undefined ? h.neutralDiscoveryChanges : 'Not tracked'}, First: ${h.firstObservations}, Failed: ${h.inspectionFailures}) | Tech Issues: ${h.technicalIssuesDetected} | ${h.durationMs}ms`
        )
      : [`- No persisted monitoring snapshots available (${payload.monitoringStatus.storageError || payload.monitoringStatus.storageNote}).`]),
    '',
    '## 16. Prioritized Recommendations (Advisory Only)',
    ...(topRecs.length > 0
      ? topRecs.map((r) => `- [${r.priority}] ${r.title}: ${r.supportingMetrics} — ${r.suggestedAction}`)
      : ['- No automated recommendations generated for this period.']),
    '',
    '## 17. Data Limitations & Aggregation Integrity',
    `- **Dated GSC Historical Baseline (${payload.historicalBaseline.periodLabel})**: ${payload.historicalBaseline.chartSummary.clicks} clicks, ${payload.historicalBaseline.chartSummary.impressions} impressions, 1.75% CTR, avg pos ${payload.historicalBaseline.chartSummary.averagePosition}.`,
    '- Google Search Console reporting typically lags 2–3 days (conservative assumption).',
    '- Property-level (date), query-level, and page-level aggregations can differ due to GSC privacy/anonymized query filtering and 500-row API limits.',
    payload.liveMetrics.dataCompleteness?.anyPotentiallyTruncated
      ? `- **Potentially Truncated Data**: One or more GSC dimensions reached the ${payload.liveMetrics.dataCompleteness.rowLimit}-row limit (queries=${payload.liveMetrics.dataCompleteness.queriesPotentiallyTruncated}, pages=${payload.liveMetrics.dataCompleteness.pagesPotentiallyTruncated}, queryPages=${payload.liveMetrics.dataCompleteness.queryPagesPotentiallyTruncated}).`
      : '- Returned GSC row counts were below the 500-row API cap for this reporting period.',
    '- Rolling 28-day snapshots in Redis are distinct from actual daily GSC date-dimension traffic.',
    '- Reported query counts reflect GSC-returned rows, not all keywords known to Google.',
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
