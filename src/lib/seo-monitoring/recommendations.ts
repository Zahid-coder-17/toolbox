import { GscRow, UrlInspectionResult } from './gsc-client';
import { TechnicalAuditSummary } from './technical-monitor';

export type RecommendationCategory =
  | 'Keyword opportunity'
  | 'CTR opportunity'
  | 'Ranking decline'
  | 'Impression growth'
  | 'Content opportunity'
  | 'Technical issue'
  | 'Indexing issue';

export interface SeoRecommendation {
  id: string;
  category: RecommendationCategory;
  title: string;
  affectedPage: string;
  affectedQuery?: string;
  supportingMetrics: string;
  observationPeriod: string;
  reason: string;
  priority: 'High' | 'Medium' | 'Low';
  priorityScore: number;
  confidence: 'High' | 'Medium' | 'Low';
  evidenceType: 'Measured' | 'Inferred';
  suggestedAction: string;
  dataSource: string;
  generatedAt: string;
}

export interface RecommendationEngineInput {
  observationPeriod: string;
  minImpressions?: number;
  queries: GscRow[];
  prevQueries: GscRow[];
  pages: GscRow[];
  prevPages: GscRow[];
  technicalAudit?: TechnicalAuditSummary | null;
  inspections?: UrlInspectionResult[];
}

function confidenceFromImpressions(impressions: number): 'High' | 'Medium' | 'Low' {
  if (impressions >= 50) return 'High';
  if (impressions >= 15) return 'Medium';
  return 'Low';
}

/**
 * Deterministic, explainable rules-based SEO recommendation engine.
 * Never auto-modifies code or content; requires human review for every action.
 */
export function generateSeoRecommendations(input: RecommendationEngineInput): SeoRecommendation[] {
  const minImpr = Math.max(1, input.minImpressions ?? 5);
  const generatedAt = new Date().toISOString();
  const recs: SeoRecommendation[] = [];

  const prevQueryMap = new Map(input.prevQueries.map((q) => [q.keys[0], q]));
  const prevPageMap = new Map(input.prevPages.map((p) => [p.keys[0], p]));

  // A, B, C, D: Query-level rules
  for (const q of input.queries) {
    const query = q.keys[0] || '';
    if (!query || q.impressions < minImpr) continue;
    const prev = prevQueryMap.get(query);
    const conf = confidenceFromImpressions(q.impressions);

    // A. Keyword opportunity: approaching Page 1 (pos 10.01–25.00)
    if (q.position > 10 && q.position <= 25) {
      const score = Math.min(95, Math.round(60 + Math.min(20, q.impressions / 2) + (25 - q.position)));
      recs.push({
        id: `kw-opp-${query}`,
        category: 'Keyword opportunity',
        title: `Query approaching Page 1: "${query}"`,
        affectedPage: 'Verify in Query-to-Page mapping',
        affectedQuery: query,
        supportingMetrics: `${q.impressions} impr, ${q.clicks} clicks, avg pos ${q.position.toFixed(1)}`,
        observationPeriod: input.observationPeriod,
        reason: 'Relevant query has meaningful impressions in positions 10.01–25.00.',
        priority: score >= 80 ? 'High' : 'Medium',
        priorityScore: score,
        confidence: conf,
        evidenceType: 'Measured',
        suggestedAction: 'Review target page H1/FAQ alignment and add supporting internal links from related guides.',
        dataSource: 'GSC Search Analytics (query dimension)',
        generatedAt,
      });
    }

    // B. CTR opportunity: strong top-10 visibility with low CTR (< 2%) and >= 20 impressions
    if (q.position <= 10 && q.impressions >= Math.max(20, minImpr) && q.ctr < 0.02) {
      recs.push({
        id: `ctr-opp-${query}`,
        category: 'CTR opportunity',
        title: `Low CTR in Top 10 for "${query}"`,
        affectedPage: 'Verify in Query-to-Page mapping',
        affectedQuery: query,
        supportingMetrics: `${q.impressions} impr, ${(q.ctr * 100).toFixed(2)}% CTR, avg pos ${q.position.toFixed(1)}`,
        observationPeriod: input.observationPeriod,
        reason: 'Query ranks in Top 10 on average with >= 20 impressions but CTR is below 2.0%.',
        priority: 'High',
        priorityScore: 84,
        confidence: conf,
        evidenceType: 'Measured',
        suggestedAction: 'Review snippet title/meta description clarity against competing SERP results.',
        dataSource: 'GSC Search Analytics (query dimension)',
        generatedAt,
      });
    }

    // C. Ranking decline: position worsened by >= 5.0 vs previous equal period
    if (prev && prev.impressions >= minImpr && q.position - prev.position >= 5) {
      recs.push({
        id: `rank-drop-${query}`,
        category: 'Ranking decline',
        title: `Average position declined for "${query}"`,
        affectedPage: 'Verify in Query-to-Page mapping',
        affectedQuery: query,
        supportingMetrics: `Pos ${prev.position.toFixed(1)} -> ${q.position.toFixed(1)} (+${(q.position - prev.position).toFixed(1)})`,
        observationPeriod: input.observationPeriod,
        reason: 'Average position worsened by at least 5 positions compared to the previous equal period.',
        priority: 'High',
        priorityScore: 82,
        confidence: conf,
        evidenceType: 'Measured',
        suggestedAction: 'Inspect target page content freshness, internal links, and competitor changes.',
        dataSource: 'GSC Search Analytics (period-over-period)',
        generatedAt,
      });
    }

    // D. Impression growth: >= 50% impression growth and +10 absolute impressions
    if (prev && prev.impressions > 0 && q.impressions - prev.impressions >= 10 && q.impressions / prev.impressions >= 1.5) {
      recs.push({
        id: `impr-grow-${query}`,
        category: 'Impression growth',
        title: `Growing visibility for "${query}"`,
        affectedPage: 'Verify in Query-to-Page mapping',
        affectedQuery: query,
        supportingMetrics: `${prev.impressions} -> ${q.impressions} impr (+${q.impressions - prev.impressions})`,
        observationPeriod: input.observationPeriod,
        reason: 'Impressions increased by >= 50% and at least +10 impressions over the previous period.',
        priority: 'Medium',
        priorityScore: 72,
        confidence: conf,
        evidenceType: 'Measured',
        suggestedAction: 'Confirm the landing page directly satisfies this query intent and add a clear FAQ if missing.',
        dataSource: 'GSC Search Analytics (period-over-period)',
        generatedAt,
      });
    }
  }

  // Page-level impression growth / decline
  for (const p of input.pages) {
    const pageUrl = p.keys[0] || '';
    if (!pageUrl || p.impressions < minImpr) continue;
    const prev = prevPageMap.get(pageUrl);
    if (prev && prev.impressions >= minImpr && p.position - prev.position >= 5) {
      recs.push({
        id: `page-drop-${pageUrl}`,
        category: 'Ranking decline',
        title: `Page average position declined: ${pageUrl}`,
        affectedPage: pageUrl,
        supportingMetrics: `Pos ${prev.position.toFixed(1)} -> ${p.position.toFixed(1)} (${p.impressions} impr)`,
        observationPeriod: input.observationPeriod,
        reason: 'Page-level average position worsened by >= 5.0 positions vs. previous equal period.',
        priority: 'High',
        priorityScore: 80,
        confidence: confidenceFromImpressions(p.impressions),
        evidenceType: 'Measured',
        suggestedAction: 'Review on-page metadata, internal links, and URL Inspection status.',
        dataSource: 'GSC Search Analytics (page dimension)',
        generatedAt,
      });
    }
  }

  // F. Technical issues
  if (input.technicalAudit) {
    for (const issue of input.technicalAudit.issues) {
      recs.push({
        id: `tech-${issue.path}-${issue.type}`,
        category: 'Technical issue',
        title: `${issue.type} on ${issue.path}`,
        affectedPage: issue.path,
        supportingMetrics: issue.detail,
        observationPeriod: input.technicalAudit.checkedAt.slice(0, 10),
        reason: `Bounded technical crawl detected ${issue.type}.`,
        priority: issue.severity === 'High' ? 'High' : 'Medium',
        priorityScore: issue.severity === 'High' ? 92 : 70,
        confidence: 'High',
        evidenceType: 'Measured',
        suggestedAction: 'Fix the reported metadata, canonical, H1, or BreadcrumbList issue and re-verify.',
        dataSource: 'ToolBox Bounded Technical Monitor',
        generatedAt,
      });
    }
  }

  // G. Indexing issues
  for (const insp of input.inspections || []) {
    if (insp.ok && insp.verdict && insp.verdict !== 'PASS') {
      recs.push({
        id: `idx-${insp.url}`,
        category: 'Indexing issue',
        title: `URL Inspection verdict "${insp.verdict}" for ${insp.url}`,
        affectedPage: insp.url,
        supportingMetrics: `Coverage: ${insp.coverageState || 'Unknown'} | Robots: ${insp.robotsTxtState || 'Unknown'}`,
        observationPeriod: insp.inspectedAt.slice(0, 10),
        reason: 'Google URL Inspection API reported a non-PASS indexing verdict.',
        priority: 'High',
        priorityScore: 90,
        confidence: 'High',
        evidenceType: 'Measured',
        suggestedAction: 'Inspect canonical tags, internal links, and request manual indexing in GSC if appropriate.',
        dataSource: 'Google URL Inspection API',
        generatedAt,
      });
    }
  }

  return recs.sort((a, b) => b.priorityScore - a.priorityScore);
}
