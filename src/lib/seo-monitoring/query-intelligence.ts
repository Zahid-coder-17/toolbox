import { GscRow } from '@/lib/seo-monitoring/gsc-client';
import { PHASE2_INFERRED_MAPPINGS } from '@/lib/seo-monitoring/baseline-and-inventories';

export type QueryClassification =
  | 'Relevant generic query'
  | 'Relevant long-tail query'
  | 'Relevant task-specific query'
  | 'ToolBox branded query'
  | 'Competitor branded query'
  | 'External site-restricted query'
  | 'Irrelevant query'
  | 'Ambiguous query'
  | 'Insufficient evidence';

export type RankingBand =
  | 'Top 3'
  | 'Top 10'
  | 'Top 20 opportunity'
  | 'Top 30 opportunity'
  | 'Developing visibility'
  | 'Early visibility'
  | 'Beyond top 100'
  | 'Unknown';

export type ConfidenceLevel =
  | 'Very low confidence'
  | 'Low confidence'
  | 'Moderate confidence'
  | 'Higher confidence'
  | 'Insufficient evidence';

export interface QueryClassificationResult {
  originalQuery: string;
  normalizedQuery: string;
  classification: QueryClassification;
  excludedFromActionable: boolean;
  exclusionReason: string | null;
  matchedToolPath: string | null;
}

export interface ConfidenceThresholds {
  veryLowMax: number; // 1..2
  lowMax: number; // 3..9
  moderateMax: number; // 10..29
}

export const DEFAULT_CONFIDENCE_THRESHOLDS: ConfidenceThresholds = {
  veryLowMax: 2,
  lowMax: 9,
  moderateMax: 29,
};

export const COMPETITOR_BRAND_ALIASES: string[] = [
  'adobe',
  'acrobat',
  'smallpdf',
  'ilovepdf',
  'i love pdf',
  'iloveimg',
  'i love img',
  'resizepixel',
  'tinypng',
  'tinyjpg',
  'diffchecker',
  'pdf24',
  'sejda',
  'sodapdf',
  'foxit',
  'canva',
  'wordcounter.net',
  'charactercountonline',
  'rapidtables',
  'calculator.net',
  'online-convert',
];

const RELEVANT_DOMAIN_TERMS = [
  'image',
  'photo',
  'picture',
  'pixel',
  'pixels',
  'resize',
  'resizer',
  'compress',
  'compressor',
  'compression',
  'pdf',
  'merge',
  'merger',
  'split',
  'splitter',
  'jpg',
  'jpeg',
  'png',
  'webp',
  'favicon',
  'qr',
  'color',
  'colour',
  'picker',
  'hex',
  'rgb',
  'word',
  'words',
  'character',
  'characters',
  'char',
  'counter',
  'count',
  'case',
  'uppercase',
  'lowercase',
  'json',
  'formatter',
  'format',
  'base64',
  'encode',
  'decode',
  'diff',
  'compare',
  'comparison',
  'slug',
  'uuid',
  'guid',
  'age',
  'percentage',
  'percent',
  'emi',
  'loan',
  'amortization',
  'compound',
  'interest',
  'calculator',
  'speaking',
  'reading',
  'wpm',
];

const TASK_SPECIFIC_MARKERS = [
  'how to',
  'without',
  'with spaces',
  'without spaces',
  'online',
  'free',
  '100x100',
  '1080x1080',
  'kb',
  'mb',
  'unicode',
  'emoji',
  'line by line',
  'ignore case',
  'lossless',
  'lossy',
  'step by step',
  'formula',
  'schedule',
  'words per minute',
];

const IRRELEVANT_MARKERS = [
  'apk',
  'mod apk',
  'crack',
  'keygen',
  'torrent',
  'login',
  'sign in',
  'customer service',
  'phone number',
  'stock price',
  'careers',
  'salary',
];

export function normalizeQueryText(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholeTokenOrPhrase(normalized: string, phrase: string): boolean {
  const re = new RegExp(`(^|\\s)${escapeRegExp(phrase)}(\\s|$)`, 'i');
  return re.test(normalized);
}

/**
 * Deterministic, configurable query classifier.
 * Preserves original query text while normalizing safely for rule matching.
 */
export function classifyQuery(
  rawQuery: string,
  impressions: number = 1,
  competitorAliases: string[] = COMPETITOR_BRAND_ALIASES
): QueryClassificationResult {
  const normalized = normalizeQueryText(rawQuery);
  if (!normalized || impressions < 1) {
    return {
      originalQuery: rawQuery,
      normalizedQuery: normalized,
      classification: 'Insufficient evidence',
      excludedFromActionable: false,
      exclusionReason: null,
      matchedToolPath: null,
    };
  }

  // 1. External site-restricted query (e.g. site:adobe.com pdf compressor)
  const siteMatch = normalized.match(/\bsite:\s*([^\s]+)/i);
  if (siteMatch) {
    const targetHost = siteMatch[1].toLowerCase();
    if (!targetHost.includes('toolbox-1llw.vercel.app')) {
      return {
        originalQuery: rawQuery,
        normalizedQuery: normalized,
        classification: 'External site-restricted query',
        excludedFromActionable: true,
        exclusionReason: `Restricted to external domain (${siteMatch[1]}).`,
        matchedToolPath: null,
      };
    }
  }

  // 2. Competitor branded query (explicit brand token matching; preserves generic spaced phrases like "resize pixel" / "diff checker")
  for (const alias of competitorAliases) {
    const cleanAlias = normalizeQueryText(alias);
    if (!cleanAlias) continue;
    if (containsWholeTokenOrPhrase(normalized, cleanAlias)) {
      return {
        originalQuery: rawQuery,
        normalizedQuery: normalized,
        classification: 'Competitor branded query',
        excludedFromActionable: true,
        exclusionReason: `Matches competitor brand "${cleanAlias}".`,
        matchedToolPath: null,
      };
    }
  }

  // 3. ToolBox branded query (must reflect ToolBox site/brand, not generic "tool box" alone)
  const hasDomainBrand =
    normalized.includes('toolbox-1llw') ||
    normalized.includes('toolbox1llw') ||
    (containsWholeTokenOrPhrase(normalized, 'toolbox') &&
      (normalized.includes('vercel') ||
        RELEVANT_DOMAIN_TERMS.some((t) => containsWholeTokenOrPhrase(normalized, t))));
  if (hasDomainBrand) {
    return {
      originalQuery: rawQuery,
      normalizedQuery: normalized,
      classification: 'ToolBox branded query',
      excludedFromActionable: false,
      exclusionReason: null,
      matchedToolPath: null,
    };
  }

  // Infer tool path if matching Phase 2 mapping or obvious domain terms
  const inferred = PHASE2_INFERRED_MAPPINGS.find((m) => normalizeQueryText(m.query) === normalized);
  const matchedToolPath = inferred ? inferred.inferredTargetPath : null;
  const hasDomainTerm = RELEVANT_DOMAIN_TERMS.some((t) => containsWholeTokenOrPhrase(normalized, t));

  // 4. Irrelevant query (only exclude if no legitimate ToolBox domain/developer term is present)
  if (!hasDomainTerm && IRRELEVANT_MARKERS.some((m) => containsWholeTokenOrPhrase(normalized, m))) {
    return {
      originalQuery: rawQuery,
      normalizedQuery: normalized,
      classification: 'Irrelevant query',
      excludedFromActionable: true,
      exclusionReason: 'Matches non-utility or unrelated search intent.',
      matchedToolPath: null,
    };
  }

  if (!hasDomainTerm) {
    return {
      originalQuery: rawQuery,
      normalizedQuery: normalized,
      classification: 'Ambiguous query',
      excludedFromActionable: false,
      exclusionReason: null,
      matchedToolPath,
    };
  }

  const wordCount = normalized.split(' ').length;
  const isTaskSpecific = TASK_SPECIFIC_MARKERS.some((m) => normalized.includes(m));
  if (isTaskSpecific) {
    return {
      originalQuery: rawQuery,
      normalizedQuery: normalized,
      classification: 'Relevant task-specific query',
      excludedFromActionable: false,
      exclusionReason: null,
      matchedToolPath,
    };
  }

  if (wordCount >= 4) {
    return {
      originalQuery: rawQuery,
      normalizedQuery: normalized,
      classification: 'Relevant long-tail query',
      excludedFromActionable: false,
      exclusionReason: null,
      matchedToolPath,
    };
  }

  return {
    originalQuery: rawQuery,
    normalizedQuery: normalized,
    classification: 'Relevant generic query',
    excludedFromActionable: false,
    exclusionReason: null,
    matchedToolPath,
  };
}

/**
 * Unrounded GSC average-position ranking band classification.
 */
export function classifyRankingBand(position: number | null | undefined): RankingBand {
  if (position === null || position === undefined || !Number.isFinite(position) || position <= 0) {
    return 'Unknown';
  }
  if (position <= 3) return 'Top 3';
  if (position <= 10) return 'Top 10';
  if (position <= 20) return 'Top 20 opportunity';
  if (position <= 30) return 'Top 30 opportunity';
  if (position <= 50) return 'Developing visibility';
  if (position <= 100) return 'Early visibility';
  return 'Beyond top 100';
}

/**
 * Internal analytical confidence heuristic based on impression count.
 * Not a statistical confidence interval or Google standard.
 */
export function classifyEvidenceConfidence(
  impressions: number,
  thresholds: ConfidenceThresholds = DEFAULT_CONFIDENCE_THRESHOLDS
): ConfidenceLevel {
  if (!Number.isFinite(impressions) || impressions <= 0) return 'Insufficient evidence';
  if (impressions <= thresholds.veryLowMax) return 'Very low confidence';
  if (impressions <= thresholds.lowMax) return 'Low confidence';
  if (impressions <= thresholds.moderateMax) return 'Moderate confidence';
  return 'Higher confidence';
}

export interface OpportunityScoreBreakdown {
  nearTermScore: number; // 0..100
  longTermScore: number; // 0..100
  weightsNote: string;
}

/**
 * Computes two independent, deterministic, bounded (0..100) opportunity scores:
 * - Near-Term Ranking Opportunity: prioritizes relevant pos 10..30 queries with sufficient evidence.
 * - Long-Term Growth Opportunity: prioritizes broader visibility headroom, tool/guide alignment, and impressions.
 */
export function computeOpportunityScores(params: {
  classification: QueryClassification;
  position: number;
  impressions: number;
  hasVerifiedPageMapping: boolean;
  hasInferredPageMapping: boolean;
  positionImprovement: number | null;
  confidence: ConfidenceLevel;
}): OpportunityScoreBreakdown {
  if (
    params.classification === 'Competitor branded query' ||
    params.classification === 'External site-restricted query' ||
    params.classification === 'Irrelevant query' ||
    params.classification === 'Insufficient evidence'
  ) {
    return {
      nearTermScore: 0,
      longTermScore: 0,
      weightsNote: 'Excluded or insufficient-evidence queries receive 0 opportunity score.',
    };
  }

  // Near-Term (0..100): PosBand(35) + Relevance(25) + Impressions(20) + PageMapping(10) + Movement/Conf(10)
  let posPts = 0;
  if (params.position > 10 && params.position <= 20) posPts = 35;
  else if (params.position > 20 && params.position <= 30) posPts = 28;
  else if (params.position > 3 && params.position <= 10) posPts = 18;
  else if (params.position > 30 && params.position <= 50) posPts = 10;
  else if (params.position > 0 && params.position <= 3) posPts = 8;

  const relPts =
    params.classification === 'Relevant task-specific query'
      ? 25
      : params.classification === 'Relevant long-tail query'
      ? 22
      : params.classification === 'Relevant generic query'
      ? 18
      : params.classification === 'ToolBox branded query'
      ? 12
      : 8;

  const imprPts = Math.min(20, Math.round(Math.log10(Math.max(1, params.impressions) + 1) * 10));
  const mapPts = params.hasVerifiedPageMapping ? 10 : params.hasInferredPageMapping ? 5 : 0;
  const confPtsNear =
    params.confidence === 'Higher confidence'
      ? 6
      : params.confidence === 'Moderate confidence'
      ? 4
      : params.confidence === 'Low confidence'
      ? 2
      : 0;
  const movePtsNear = params.positionImprovement !== null && params.positionImprovement > 0.5 ? 4 : 0;

  const nearTermScore = Math.max(0, Math.min(100, posPts + relPts + imprPts + mapPts + confPtsNear + movePtsNear));

  // Long-Term (0..100): Impressions(25) + Relevance(25) + Tool/ContentFit(20) + Headroom/Move(15) + Confidence(15)
  const ltImprPts = Math.min(25, Math.round(Math.log10(Math.max(1, params.impressions) + 1) * 12.5));
  const ltRelPts = relPts;
  const ltFitPts = params.hasVerifiedPageMapping ? 20 : params.hasInferredPageMapping ? 14 : 6;
  const ltHeadroomPts =
    params.position > 20 && params.position <= 80
      ? 12
      : params.position > 10 && params.position <= 20
      ? 10
      : 6;
  const ltMoveBonus = params.positionImprovement !== null && params.positionImprovement > 0.5 ? 3 : 0;
  const ltConfPts =
    params.confidence === 'Higher confidence'
      ? 15
      : params.confidence === 'Moderate confidence'
      ? 11
      : params.confidence === 'Low confidence'
      ? 6
      : 2;

  const longTermScore = Math.max(
    0,
    Math.min(100, ltImprPts + ltRelPts + ltFitPts + Math.min(15, ltHeadroomPts + ltMoveBonus) + ltConfPts)
  );

  return {
    nearTermScore,
    longTermScore,
    weightsNote:
      'Near-Term: PositionBand(35)+Relevance(25)+Impr(20)+Mapping(10)+Conf/Move(10). Long-Term: Impr(25)+Relevance(25)+Fit(20)+Headroom(15)+Conf(15).',
  };
}

export interface RankingDistributionBand {
  band: RankingBand;
  queryCount: number;
  impressions: number;
  clicks: number;
  ctr: number;
  impressionSharePercent: number;
}

export type DistributionFilter =
  | 'all'
  | 'relevant-non-branded'
  | 'toolbox-branded'
  | 'excluded';

const BAND_ORDER: RankingBand[] = [
  'Top 3',
  'Top 10',
  'Top 20 opportunity',
  'Top 30 opportunity',
  'Developing visibility',
  'Early visibility',
  'Beyond top 100',
  'Unknown',
];

export function computeRankingDistribution(
  queries: GscRow[],
  filter: DistributionFilter = 'all'
): RankingDistributionBand[] {
  const filtered = queries.filter((q) => {
    const cls = classifyQuery(q.keys[0] || '', q.impressions);
    if (filter === 'all') return true;
    if (filter === 'excluded') return cls.excludedFromActionable;
    if (filter === 'toolbox-branded') return cls.classification === 'ToolBox branded query';
    return !cls.excludedFromActionable && cls.classification !== 'ToolBox branded query';
  });

  const totalImpr = filtered.reduce((acc, q) => acc + (Number.isFinite(q.impressions) ? q.impressions : 0), 0);
  const buckets = new Map<RankingBand, { count: number; impr: number; clicks: number }>();
  for (const b of BAND_ORDER) buckets.set(b, { count: 0, impr: 0, clicks: 0 });

  for (const q of filtered) {
    const band = classifyRankingBand(q.position);
    const cur = buckets.get(band)!;
    cur.count += 1;
    cur.impr += q.impressions;
    cur.clicks += q.clicks;
  }

  return BAND_ORDER.map((band) => {
    const b = buckets.get(band)!;
    return {
      band,
      queryCount: b.count,
      impressions: b.impr,
      clicks: b.clicks,
      ctr: b.impr > 0 ? b.clicks / b.impr : 0,
      impressionSharePercent: totalImpr > 0 ? (b.impr / totalImpr) * 100 : 0,
    };
  });
}
