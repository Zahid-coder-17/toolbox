import { GscRow, UrlInspectionResult } from './gsc-client';
import { TechnicalAuditSummary } from './technical-monitor';
import {
  ConfidenceLevel,
  QueryClassification,
  RankingBand,
  classifyEvidenceConfidence,
  classifyQuery,
  classifyRankingBand,
  computeOpportunityScores,
  normalizeQueryText,
} from './query-intelligence';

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
  queryClassification?: QueryClassification;
  currentClicks?: number;
  currentImpressions?: number;
  currentPosition?: number;
  prevClicks?: number | null;
  prevImpressions?: number | null;
  prevPosition?: number | null;
  rankingBand?: RankingBand;
  nearTermScore?: number;
  longTermScore?: number;
  confidenceLevel?: ConfidenceLevel;
  pageMappingSource?: 'Verified GSC' | 'Inferred' | 'Unmapped';
  evidenceLimitations?: string;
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

export interface ExcludedQueryRecord {
  query: string;
  classification: QueryClassification;
  impressions: number;
  clicks: number;
  position: number;
  exclusionReason: string;
}

export interface BrandedQueryRecord {
  query: string;
  impressions: number;
  clicks: number;
  ctr: number;
  position: number;
  rankingBand: RankingBand;
}

export interface RecommendationEngineInput {
  observationPeriod: string;
  minImpressions?: number;
  queries: GscRow[];
  prevQueries: GscRow[];
  pages: GscRow[];
  prevPages: GscRow[];
  queryPages?: { query: string; page: string; impressions: number }[];
  technicalAudit?: TechnicalAuditSummary | null;
  inspections?: UrlInspectionResult[];
}

function legacyConfidence(level: ConfidenceLevel): 'High' | 'Medium' | 'Low' {
  if (level === 'Higher confidence') return 'High';
  if (level === 'Moderate confidence') return 'Medium';
  return 'Low';
}

function buildVerifiedQueryPageMap(
  queryPages?: { query: string; page: string; impressions: number }[]
): Map<string, string> {
  const map = new Map<string, { page: string; impr: number }>();
  for (const row of queryPages || []) {
    const key = normalizeQueryText(row.query);
    const existing = map.get(key);
    if (!existing || row.impressions > existing.impr) {
      map.set(key, { page: row.page, impr: row.impressions });
    }
  }
  return new Map([...map.entries()].map(([k, v]) => [k, v.page]));
}

export function generateRefinedSeoRecommendations(input: RecommendationEngineInput): {
  recommendations: SeoRecommendation[];
  excludedQueries: ExcludedQueryRecord[];
  brandedQueries: BrandedQueryRecord[];
} {
  const minImpr = Math.max(1, input.minImpressions ?? 3);
  const generatedAt = new Date().toISOString();
  const recs: SeoRecommendation[] = [];
  const excludedQueries: ExcludedQueryRecord[] = [];
  const brandedQueries: BrandedQueryRecord[] = [];

  const prevQueryMap = new Map(input.prevQueries.map((q) => [q.keys[0], q]));
  const prevPageMap = new Map(input.prevPages.map((p) => [p.keys[0], p]));
  const verifiedPageMap = buildVerifiedQueryPageMap(input.queryPages);

  for (const q of input.queries) {
    const query = q.keys[0] || '';
    if (!query) continue;

    const cls = classifyQuery(query, q.impressions);
    const band = classifyRankingBand(q.position);

    if (cls.excludedFromActionable) {
      excludedQueries.push({
        query,
        classification: cls.classification,
        impressions: q.impressions,
        clicks: q.clicks,
        position: q.position,
        exclusionReason: cls.exclusionReason || 'Excluded by query classification policy.',
      });
      continue;
    }

    if (cls.classification === 'ToolBox branded query') {
      brandedQueries.push({
        query,
        impressions: q.impressions,
        clicks: q.clicks,
        ctr: q.ctr,
        position: q.position,
        rankingBand: band,
      });
      continue;
    }

    if (q.impressions < minImpr || cls.classification === 'Insufficient evidence') continue;

    const prev = prevQueryMap.get(query);
    const confLevel = classifyEvidenceConfidence(q.impressions);
    const legConf = legacyConfidence(confLevel);
    const verifiedPage = verifiedPageMap.get(cls.normalizedQuery);
    const associatedPage = verifiedPage || cls.matchedToolPath || 'Unmapped — review in Query-to-Page';
    const mappingSource: 'Verified GSC' | 'Inferred' | 'Unmapped' = verifiedPage
      ? 'Verified GSC'
      : cls.matchedToolPath
      ? 'Inferred'
      : 'Unmapped';
    const posImprovement = prev ? prev.position - q.position : null;

    const scores = computeOpportunityScores({
      classification: cls.classification,
      position: q.position,
      impressions: q.impressions,
      hasVerifiedPageMapping: Boolean(verifiedPage),
      hasInferredPageMapping: Boolean(cls.matchedToolPath),
      positionImprovement: posImprovement,
      confidence: confLevel,
    });

    const limitationsNote =
      confLevel === 'Very low confidence' || confLevel === 'Low confidence'
        ? `${confLevel} (${q.impressions} impr). Average-position bands are not guaranteed live SERP placements.`
        : 'Average-position bands reflect aggregated GSC averages, not guaranteed live SERP placements.';

    // A. Keyword opportunity: non-branded pos >10..30 (Top 20 or Top 30 opportunity)
    if (q.position > 10 && q.position <= 30) {
      const score = scores.nearTermScore;
      recs.push({
        id: `kw-opp-${query}`,
        category: 'Keyword opportunity',
        title: `${band}: "${query}"`,
        affectedPage: associatedPage,
        affectedQuery: query,
        queryClassification: cls.classification,
        currentClicks: q.clicks,
        currentImpressions: q.impressions,
        currentPosition: q.position,
        prevClicks: prev ? prev.clicks : null,
        prevImpressions: prev ? prev.impressions : null,
        prevPosition: prev ? prev.position : null,
        rankingBand: band,
        nearTermScore: scores.nearTermScore,
        longTermScore: scores.longTermScore,
        confidenceLevel: confLevel,
        pageMappingSource: mappingSource,
        evidenceLimitations: limitationsNote,
        supportingMetrics: `${q.impressions} impr, ${q.clicks} clicks, avg pos ${q.position.toFixed(1)} (${band})`,
        observationPeriod: input.observationPeriod,
        reason: `${cls.classification} in ${band} (unrounded avg position ${q.position.toFixed(2)}).`,
        priority: score >= 75 && confLevel !== 'Very low confidence' ? 'High' : score >= 50 ? 'Medium' : 'Low',
        priorityScore: score,
        confidence: legConf,
        evidenceType: verifiedPage ? 'Measured' : 'Inferred',
        suggestedAction:
          cls.classification === 'Ambiguous query'
            ? 'Manually review query intent before making page or internal-link updates.'
            : 'Advisory: review target page H1/FAQ alignment and internal links from related guides.',
        dataSource: 'GSC Search Analytics (query dimension)',
        generatedAt,
      });
    }

    // B. CTR opportunity: Top 3 or Top 10 with >= 20 impressions and CTR < 2%
    if (q.position > 0 && q.position <= 10 && q.impressions >= Math.max(20, minImpr) && q.ctr < 0.02) {
      recs.push({
        id: `ctr-opp-${query}`,
        category: 'CTR opportunity',
        title: `Low CTR in ${band} for "${query}"`,
        affectedPage: associatedPage,
        affectedQuery: query,
        queryClassification: cls.classification,
        currentClicks: q.clicks,
        currentImpressions: q.impressions,
        currentPosition: q.position,
        prevClicks: prev ? prev.clicks : null,
        prevImpressions: prev ? prev.impressions : null,
        prevPosition: prev ? prev.position : null,
        rankingBand: band,
        nearTermScore: scores.nearTermScore,
        longTermScore: scores.longTermScore,
        confidenceLevel: confLevel,
        pageMappingSource: mappingSource,
        evidenceLimitations: limitationsNote,
        supportingMetrics: `${q.impressions} impr, ${(q.ctr * 100).toFixed(2)}% CTR, avg pos ${q.position.toFixed(1)}`,
        observationPeriod: input.observationPeriod,
        reason: `Query ranks in ${band} with >= 20 impressions but CTR is below 2.0%.`,
        priority: 'High',
        priorityScore: Math.max(80, scores.nearTermScore),
        confidence: legConf,
        evidenceType: verifiedPage ? 'Measured' : 'Inferred',
        suggestedAction: 'Advisory: review snippet title and meta description clarity for human searchers.',
        dataSource: 'GSC Search Analytics (query dimension)',
        generatedAt,
      });
    }

    // C. Ranking decline: position worsened by >= 5.0 with sufficient evidence (>= minImpr in both periods)
    if (prev && prev.impressions >= Math.max(5, minImpr) && q.impressions >= Math.max(5, minImpr) && q.position - prev.position >= 5) {
      recs.push({
        id: `rank-drop-${query}`,
        category: 'Ranking decline',
        title: `Average position declined for "${query}"`,
        affectedPage: associatedPage,
        affectedQuery: query,
        queryClassification: cls.classification,
        currentClicks: q.clicks,
        currentImpressions: q.impressions,
        currentPosition: q.position,
        prevClicks: prev.clicks,
        prevImpressions: prev.impressions,
        prevPosition: prev.position,
        rankingBand: band,
        nearTermScore: scores.nearTermScore,
        longTermScore: scores.longTermScore,
        confidenceLevel: confLevel,
        pageMappingSource: mappingSource,
        evidenceLimitations: limitationsNote,
        supportingMetrics: `Pos ${prev.position.toFixed(1)} -> ${q.position.toFixed(1)} (+${(q.position - prev.position).toFixed(1)})`,
        observationPeriod: input.observationPeriod,
        reason: 'Average position worsened by at least 5.0 positions compared to the previous equal period.',
        priority: confLevel === 'Higher confidence' || confLevel === 'Moderate confidence' ? 'High' : 'Medium',
        priorityScore: Math.max(76, scores.nearTermScore),
        confidence: legConf,
        evidenceType: 'Measured',
        suggestedAction: 'Advisory: inspect landing page content freshness, internal links, and SERP changes.',
        dataSource: 'GSC Search Analytics (period-over-period)',
        generatedAt,
      });
    }

    // D. Impression growth: >= 50% growth and +10 absolute impressions
    if (prev && prev.impressions > 0 && q.impressions - prev.impressions >= 10 && q.impressions / prev.impressions >= 1.5) {
      recs.push({
        id: `impr-grow-${query}`,
        category: 'Impression growth',
        title: `Growing visibility for "${query}"`,
        affectedPage: associatedPage,
        affectedQuery: query,
        queryClassification: cls.classification,
        currentClicks: q.clicks,
        currentImpressions: q.impressions,
        currentPosition: q.position,
        prevClicks: prev.clicks,
        prevImpressions: prev.impressions,
        prevPosition: prev.position,
        rankingBand: band,
        nearTermScore: scores.nearTermScore,
        longTermScore: scores.longTermScore,
        confidenceLevel: confLevel,
        pageMappingSource: mappingSource,
        evidenceLimitations: limitationsNote,
        supportingMetrics: `${prev.impressions} -> ${q.impressions} impr (+${q.impressions - prev.impressions})`,
        observationPeriod: input.observationPeriod,
        reason: 'Impressions increased by >= 50% and at least +10 impressions over the previous equal period.',
        priority: 'Medium',
        priorityScore: Math.max(68, scores.longTermScore),
        confidence: legConf,
        evidenceType: 'Measured',
        suggestedAction: 'Advisory: verify landing page directly satisfies this query intent.',
        dataSource: 'GSC Search Analytics (period-over-period)',
        generatedAt,
      });
    }
  }

  // Page-level ranking decline
  for (const p of input.pages) {
    const pageUrl = p.keys[0] || '';
    if (!pageUrl || p.impressions < Math.max(5, minImpr)) continue;
    const prev = prevPageMap.get(pageUrl);
    if (prev && prev.impressions >= Math.max(5, minImpr) && p.position - prev.position >= 5) {
      const confLevel = classifyEvidenceConfidence(p.impressions);
      recs.push({
        id: `page-drop-${pageUrl}`,
        category: 'Ranking decline',
        title: `Page average position declined: ${pageUrl}`,
        affectedPage: pageUrl,
        currentClicks: p.clicks,
        currentImpressions: p.impressions,
        currentPosition: p.position,
        prevClicks: prev.clicks,
        prevImpressions: prev.impressions,
        prevPosition: prev.position,
        rankingBand: classifyRankingBand(p.position),
        confidenceLevel: confLevel,
        pageMappingSource: 'Verified GSC',
        supportingMetrics: `Pos ${prev.position.toFixed(1)} -> ${p.position.toFixed(1)} (${p.impressions} impr)`,
        observationPeriod: input.observationPeriod,
        reason: 'Page-level average position worsened by >= 5.0 positions vs. previous equal period.',
        priority: 'High',
        priorityScore: 80,
        confidence: legacyConfidence(confLevel),
        evidenceType: 'Measured',
        suggestedAction: 'Advisory: review on-page metadata, internal links, and URL Inspection status.',
        dataSource: 'GSC Search Analytics (page dimension)',
        generatedAt,
      });
    }
  }

  // Technical issues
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
        confidenceLevel: 'Higher confidence',
        evidenceType: 'Measured',
        suggestedAction: 'Fix the reported metadata, canonical, H1, or BreadcrumbList issue and re-verify.',
        dataSource: 'ToolBox Bounded Technical Monitor',
        generatedAt,
      });
    }
  }

  // Indexing issues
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
        confidenceLevel: 'Higher confidence',
        evidenceType: 'Measured',
        suggestedAction: 'Inspect canonical tags, internal links, and request manual indexing in GSC if appropriate.',
        dataSource: 'Google URL Inspection API',
        generatedAt,
      });
    }
  }

  return {
    recommendations: recs.sort((a, b) => b.priorityScore - a.priorityScore),
    excludedQueries: excludedQueries.sort((a, b) => b.impressions - a.impressions),
    brandedQueries: brandedQueries.sort((a, b) => b.impressions - a.impressions),
  };
}

/**
 * Backward-compatible wrapper returning actionable recommendations array.
 */
export function generateSeoRecommendations(input: RecommendationEngineInput): SeoRecommendation[] {
  return generateRefinedSeoRecommendations(input).recommendations;
}
