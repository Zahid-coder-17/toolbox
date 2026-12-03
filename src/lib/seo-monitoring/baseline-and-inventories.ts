export interface CompetitorSnapshot {
  id: string;
  priorityTool: string;
  relatedToolHref: string;
  domain: string;
  exactUrl: string;
  competitorType: string;
  verifiedObservations: string;
  differentiationOpportunity: string;
  researchDate: string;
  reviewStatus: 'Verified Snapshot' | 'Needs Re-check';
}

export type BacklinkStatus =
  | 'Research required'
  | 'Verified prospect'
  | 'Ready for owner review'
  | 'Approved for outreach'
  | 'Outreach sent'
  | 'Response received'
  | 'Accepted'
  | 'Live backlink verified'
  | 'Rejected'
  | 'Not suitable';

export interface BacklinkProspectItem {
  id: string;
  websiteName: string;
  relevantPageUrl: string;
  targetToolboxUrl: string;
  category: string;
  outreachMethod: string;
  freeOrPaid: string;
  linkAttribute: string;
  priority: 'High' | 'Medium' | 'Low';
  status: BacklinkStatus;
  lastVerifiedDate: string;
  ownerNotes: string;
}

export interface InferredKeywordMapping {
  query: string;
  inferredTargetPath: string;
  historicalImpressions: number;
  historicalPosition: number;
  mappingConfidence: 'High' | 'Medium' | 'Low';
}

/**
 * Preserved verified historical Google Search Console baseline (Nov 15 – Dec 2, 2026).
 * Kept strictly separate from live GSC API data and aggregation dimensions.
 */
export const HISTORICAL_GSC_BASELINE = {
  periodLabel: '2026-11-15 to 2026-12-02',
  isHistoricalBaseline: true,
  note: 'Original verified GSC Excel export baseline. Chart, Page, and Query aggregations are preserved separately.',
  chartSummary: {
    clicks: 12,
    impressions: 686,
    ctr: 0.01749271137026239, // 1.75%
    averagePosition: 49.81,
  },
  priorityPages: [
    { path: '/tools/text/text-diff-checker', name: 'Text Diff Checker', clicks: 0, impressions: 187, averagePosition: 62.07 },
    { path: '/tools/image/image-resizer', name: 'Image Resizer', clicks: 0, impressions: 163, averagePosition: 48.41 },
    { path: '/tools/pdf/pdf-compressor', name: 'PDF Compressor', clicks: 0, impressions: 110, averagePosition: 38.84 },
    { path: '/tools/text/character-counter', name: 'Character Counter', clicks: 0, impressions: 20, averagePosition: 27.45 },
  ],
  supportingArticles: [
    { path: '/blog/calculating-reading-time-and-speaking-speed', clicks: 0, impressions: 77, averagePosition: 64.06 },
    { path: '/blog/how-to-compress-images-without-losing-quality', clicks: 0, impressions: 31, averagePosition: 57.55 },
    { path: '/blog/guide-to-merging-pdfs-securely', clicks: 0, impressions: 24, averagePosition: 49.58 },
    { path: '/blog/understanding-loan-emi-amortization', clicks: 0, impressions: 4, averagePosition: 18.25 },
  ],
} as const;

export const HISTORICAL_INDEXING_BASELINE_2026_12_03 = {
  snapshotDate: '2026-12-03',
  isHistoricalSnapshot: true,
  totalUrls: 43,
  indexed: 29,
  discoveredNotIndexed: 10,
  unknownToGoogle: 4,
  indexingRatePercent: 67.44,
  note: 'Dated historical indexing baseline from December 3, 2026. Not a live metric.',
} as const;

export interface PrioritizedIndexingTarget {
  path: string;
  baselineState: 'Unknown to Google' | 'Discovered — currently not indexed';
  priority: 1 | 2;
}

export const PRIORITIZED_INDEXING_URLS: PrioritizedIndexingTarget[] = [
  // Priority 1: Unknown to Google (4)
  { path: '/tools/image/qr-code-generator', baselineState: 'Unknown to Google', priority: 1 },
  { path: '/tools/pdf/pdf-merger', baselineState: 'Unknown to Google', priority: 1 },
  { path: '/tools/calculators/percentage-calculator', baselineState: 'Unknown to Google', priority: 1 },
  { path: '/tools/calculators/emi-calculator', baselineState: 'Unknown to Google', priority: 1 },
  // Priority 2: Discovered — currently not indexed (10)
  { path: '/tools/text/json-formatter', baselineState: 'Discovered — currently not indexed', priority: 2 },
  { path: '/tools/text/slug-generator', baselineState: 'Discovered — currently not indexed', priority: 2 },
  { path: '/tools/image/favicon-generator', baselineState: 'Discovered — currently not indexed', priority: 2 },
  { path: '/tools/image/color-picker', baselineState: 'Discovered — currently not indexed', priority: 2 },
  { path: '/tools/pdf/pdf-splitter', baselineState: 'Discovered — currently not indexed', priority: 2 },
  { path: '/tools/calculators/compound-interest-calculator', baselineState: 'Discovered — currently not indexed', priority: 2 },
  { path: '/category/image', baselineState: 'Discovered — currently not indexed', priority: 2 },
  { path: '/category/pdf', baselineState: 'Discovered — currently not indexed', priority: 2 },
  { path: '/blog/how-to-count-characters-with-and-without-spaces', baselineState: 'Discovered — currently not indexed', priority: 2 },
  { path: '/terms', baselineState: 'Discovered — currently not indexed', priority: 2 },
];

export const PHASE2_INFERRED_MAPPINGS: InferredKeywordMapping[] = [
  { query: 'resize image in pixels', inferredTargetPath: '/tools/image/image-resizer', historicalImpressions: 14, historicalPosition: 80.86, mappingConfidence: 'High' },
  { query: 'decrease pixel size', inferredTargetPath: '/tools/image/image-resizer', historicalImpressions: 3, historicalPosition: 22.33, mappingConfidence: 'High' },
  { query: 'diff checker', inferredTargetPath: '/tools/text/text-diff-checker', historicalImpressions: 18, historicalPosition: 83.17, mappingConfidence: 'High' },
  { query: 'config compare', inferredTargetPath: '/tools/text/text-diff-checker', historicalImpressions: 8, historicalPosition: 33.12, mappingConfidence: 'High' },
  { query: 'character limit counter', inferredTargetPath: '/tools/text/character-counter', historicalImpressions: 2, historicalPosition: 18.5, mappingConfidence: 'Medium' },
  { query: 'speaking words per minute', inferredTargetPath: '/blog/calculating-reading-time-and-speaking-speed', historicalImpressions: 10, historicalPosition: 87.8, mappingConfidence: 'High' },
  { query: 'convert png to webp', inferredTargetPath: '/tools/image/png-to-webp', historicalImpressions: 2, historicalPosition: 21.0, mappingConfidence: 'High' },
];

export const COMPETITOR_SNAPSHOTS: CompetitorSnapshot[] = [
  {
    id: 'comp-resizepixel',
    priorityTool: 'Image Resizer',
    relatedToolHref: '/tools/image/image-resizer',
    domain: 'resizepixel.com',
    exactUrl: 'https://www.resizepixel.com/',
    competitorType: 'Direct niche tool',
    verifiedObservations: 'Server-side image processing; offers pixel resize and target-KB compression.',
    differentiationOpportunity: 'ToolBox runs 100% locally in browser RAM via HTML5 Canvas with 6 quick presets.',
    researchDate: '2026-12-03',
    reviewStatus: 'Verified Snapshot',
  },
  {
    id: 'comp-iloveimg',
    priorityTool: 'Image Resizer',
    relatedToolHref: '/tools/image/image-resizer',
    domain: 'iloveimg.com',
    exactUrl: 'https://www.iloveimg.com/resize-image',
    competitorType: 'Multi-category image suite',
    verifiedObservations: 'Supports batch multi-image ZIP resize on server with freemium limits.',
    differentiationOpportunity: 'Zero server uploads and instant single-image Fit Inside / Center Crop / Stretch.',
    researchDate: '2026-12-03',
    reviewStatus: 'Verified Snapshot',
  },
  {
    id: 'comp-imageresizer',
    priorityTool: 'Image Resizer',
    relatedToolHref: '/tools/image/image-resizer',
    domain: 'imageresizer.com',
    exactUrl: 'https://imageresizer.com/',
    competitorType: 'Direct niche tool',
    verifiedObservations: 'Server-side processing with auto-delete claims and ad/rate limits.',
    differentiationOpportunity: 'Browser-only privacy and dedicated step-by-step pixel guide.',
    researchDate: '2026-12-03',
    reviewStatus: 'Verified Snapshot',
  },
  {
    id: 'comp-charactercountonline',
    priorityTool: 'Character Counter',
    relatedToolHref: '/tools/text/character-counter',
    domain: 'charactercountonline.com',
    exactUrl: 'https://www.charactercountonline.com/',
    competitorType: 'Direct niche tool',
    verifiedObservations: 'Simple browser counter; rendered HTML lacks an H1 tag and grapheme breakdown.',
    differentiationOpportunity: 'Clean H1 + Intl.Segmenter grapheme clusters + non-truncating custom limits.',
    researchDate: '2026-12-03',
    reviewStatus: 'Verified Snapshot',
  },
  {
    id: 'comp-wordcounternet',
    priorityTool: 'Character Counter',
    relatedToolHref: '/tools/text/character-counter',
    domain: 'wordcounter.net',
    exactUrl: 'https://wordcounter.net/character-count',
    competitorType: 'Multi-tool writing suite',
    verifiedObservations: 'Strong brand & platform limits; heavy ad layout.',
    differentiationOpportunity: 'Unicode code-point vs. grapheme clarity + custom limit up to 10M.',
    researchDate: '2026-12-03',
    reviewStatus: 'Verified Snapshot',
  },
  {
    id: 'comp-lettercount',
    priorityTool: 'Character Counter',
    relatedToolHref: '/tools/text/character-counter',
    domain: 'lettercount.com',
    exactUrl: 'https://www.lettercount.com/',
    competitorType: 'Direct niche tool',
    verifiedObservations: 'Older UI focused primarily on X/Twitter counts.',
    differentiationOpportunity: 'Modern responsive UI + 6 platform meters + sentence counting.',
    researchDate: '2026-12-03',
    reviewStatus: 'Verified Snapshot',
  },
  {
    id: 'comp-ilovepdf',
    priorityTool: 'PDF Compressor',
    relatedToolHref: '/tools/pdf/pdf-compressor',
    domain: 'ilovepdf.com',
    exactUrl: 'https://www.ilovepdf.com/compress_pdf',
    competitorType: 'Large PDF suite',
    verifiedObservations: 'Server-side compression with 3 levels and freemium batch/size caps.',
    differentiationOpportunity: 'Zero-upload local RAM processing + explicit Structure vs. Balanced/Compact modes.',
    researchDate: '2026-12-03',
    reviewStatus: 'Verified Snapshot',
  },
  {
    id: 'comp-smallpdf',
    priorityTool: 'PDF Compressor',
    relatedToolHref: '/tools/pdf/pdf-compressor',
    domain: 'smallpdf.com',
    exactUrl: 'https://smallpdf.com/compress-pdf',
    competitorType: 'Large PDF suite',
    verifiedObservations: 'Strong compression gated behind paid Pro tier; server-side upload.',
    differentiationOpportunity: 'Free Compact (1.0x/55%) rasterization + mid-run Cancel + honest size reporting.',
    researchDate: '2026-12-03',
    reviewStatus: 'Verified Snapshot',
  },
  {
    id: 'comp-pdf24',
    priorityTool: 'PDF Compressor',
    relatedToolHref: '/tools/pdf/pdf-compressor',
    domain: 'tools.pdf24.org',
    exactUrl: 'https://tools.pdf24.org/en/compress-pdf',
    competitorType: 'Large PDF suite',
    verifiedObservations: 'Free web compressor (server-based) plus offline desktop app.',
    differentiationOpportunity: 'Zero-install browser privacy without uploading confidential PDFs.',
    researchDate: '2026-12-03',
    reviewStatus: 'Verified Snapshot',
  },
  {
    id: 'comp-diffchecker',
    priorityTool: 'Text Diff Checker',
    relatedToolHref: '/tools/text/text-diff-checker',
    domain: 'diffchecker.com',
    exactUrl: 'https://www.diffchecker.com/',
    competitorType: 'Direct diff platform',
    verifiedObservations: 'Supports non-text files & syntax highlighting; offline desktop app is paid.',
    differentiationOpportunity: '100% browser-side comparison for sensitive configs without paid desktop app.',
    researchDate: '2026-12-03',
    reviewStatus: 'Verified Snapshot',
  },
  {
    id: 'comp-textcompare',
    priorityTool: 'Text Diff Checker',
    relatedToolHref: '/tools/text/text-diff-checker',
    domain: 'textcompare.org',
    exactUrl: 'https://www.textcompare.org/',
    competitorType: 'Direct niche tool',
    verifiedObservations: 'Client-side side-by-side comparison; minimal developer controls.',
    differentiationOpportunity: 'Split/Unified views + Lines/Words + Ignore Case + Copy Diff.',
    researchDate: '2026-12-03',
    reviewStatus: 'Verified Snapshot',
  },
  {
    id: 'comp-mergely',
    priorityTool: 'Text Diff Checker',
    relatedToolHref: '/tools/text/text-diff-checker',
    domain: 'editor.mergely.com',
    exactUrl: 'https://editor.mergely.com/',
    competitorType: 'Developer diff editor',
    verifiedObservations: 'Two-way merge editor; lacks H1 and beginner-friendly layout.',
    differentiationOpportunity: 'Clean responsive UI paired with JSON Formatter & comparison guide.',
    researchDate: '2026-12-03',
    reviewStatus: 'Verified Snapshot',
  },
];

export const BACKLINK_PROSPECTS: BacklinkProspectItem[] = [
  { id: 'bl-1', websiteName: 'AlternativeTo', relevantPageUrl: 'https://alternativeto.net/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Software Directory', outreachMethod: 'On-site submission form', freeOrPaid: 'Free (optional paid fast-track)', linkAttribute: 'Nofollow/UGC', priority: 'High', status: 'Ready for owner review', lastVerifiedDate: '2026-12-03', ownerNotes: 'Position as free privacy-first alternative to iLovePDF / Smallpdf / Diffchecker.' },
  { id: 'bl-2', websiteName: 'SaaSHub', relevantPageUrl: 'https://www.saashub.com/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Software Directory', outreachMethod: 'On-site submission form', freeOrPaid: 'Free', linkAttribute: 'Varies', priority: 'High', status: 'Ready for owner review', lastVerifiedDate: '2026-12-03', ownerNotes: 'Verify domain email during submission.' },
  { id: 'bl-3', websiteName: 'Product Hunt', relevantPageUrl: 'https://www.producthunt.com/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Product Launch Directory', outreachMethod: 'Maker dashboard launch', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'High', status: 'Ready for owner review', lastVerifiedDate: '2026-12-03', ownerNotes: 'Prepare screenshots & maker comment before scheduling.' },
  { id: 'bl-4', websiteName: 'Uneed', relevantPageUrl: 'https://www.uneed.best/submit-a-tool', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Tool Directory', outreachMethod: 'Waiting line form', freeOrPaid: 'Free (queue)', linkAttribute: 'Varies', priority: 'High', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Free queue.' },
  { id: 'bl-5', websiteName: 'Productivity Directory', relevantPageUrl: 'https://productivity.directory/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Productivity Directory', outreachMethod: 'On-site review form', freeOrPaid: 'Free', linkAttribute: 'Followed (reported)', priority: 'High', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Requires square logo + screenshots.' },
  { id: 'bl-6', websiteName: 'Indie Hackers', relevantPageUrl: 'https://www.indiehackers.com/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Maker Community', outreachMethod: 'Product profile + Build in Public post', freeOrPaid: 'Free', linkAttribute: 'Nofollow/UGC', priority: 'High', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Focus on zero-upload architecture.' },
  { id: 'bl-7', websiteName: 'Hacker News (Show HN)', relevantPageUrl: 'https://news.ycombinator.com/show', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Tech Community', outreachMethod: 'Show HN post', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'Medium', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Honest technical post.' },
  { id: 'bl-8', websiteName: 'DEV Community', relevantPageUrl: 'https://dev.to/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app/tools/text/text-diff-checker', category: 'Developer Blogging', outreachMethod: 'Original technical article', freeOrPaid: 'Free', linkAttribute: 'Nofollow/Canonical', priority: 'High', status: 'Ready for owner review', lastVerifiedDate: '2026-12-03', ownerNotes: 'Write deep dive on lazy-loading pdf-lib / Intl.Segmenter.' },
  { id: 'bl-9', websiteName: 'Hashnode', relevantPageUrl: 'https://hashnode.com/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app/tools/text/json-formatter', category: 'Developer Blogging', outreachMethod: 'Original engineering post', freeOrPaid: 'Free', linkAttribute: 'Dofollow/Canonical', priority: 'High', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Engineering focus.' },
  { id: 'bl-10', websiteName: 'GitHub awesome-web-tools', relevantPageUrl: 'https://github.com/NwabKhan/awesome-web-tools', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'GitHub Resource List', outreachMethod: 'GitHub Pull Request', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'High', status: 'Ready for owner review', lastVerifiedDate: '2026-12-03', ownerNotes: 'Follow repo CONTRIBUTING rules.' },
  { id: 'bl-11', websiteName: 'GitHub awesome-dev-tools', relevantPageUrl: 'https://github.com/t18n/awesome-dev-tools', targetToolboxUrl: 'https://toolbox-1llw.vercel.app/category/text', category: 'GitHub Resource List', outreachMethod: 'GitHub Pull Request', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'Medium', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Target developer text utilities.' },
  { id: 'bl-12', websiteName: 'DevResources.info', relevantPageUrl: 'https://devresources.info/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app/category/text', category: 'Developer Directory', outreachMethod: 'GitHub Pull Request', freeOrPaid: 'Free', linkAttribute: 'Dofollow (typical)', priority: 'High', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Verify category placement.' },
  { id: 'bl-13', websiteName: 'Free-for.dev', relevantPageUrl: 'https://free-for.dev/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Developer Resource List', outreachMethod: 'GitHub Pull Request', freeOrPaid: 'Free', linkAttribute: 'Varies', priority: 'Medium', status: 'Research required', lastVerifiedDate: '2026-12-03', ownerNotes: 'Strict editorial criteria.' },
  { id: 'bl-14', websiteName: 'Frontend Focus', relevantPageUrl: 'https://frontendfoc.us/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app/tools/image/favicon-generator', category: 'Developer Newsletter', outreachMethod: 'Editorial tip submission', freeOrPaid: 'Free', linkAttribute: 'Dofollow (if featured)', priority: 'Medium', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Pitch browser-first favicon/image tools.' },
  { id: 'bl-15', websiteName: 'StackShare', relevantPageUrl: 'https://stackshare.io/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Developer Tech Directory', outreachMethod: 'On-site form', freeOrPaid: 'Free', linkAttribute: 'Varies', priority: 'Medium', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'List ToolBox stack.' },
  { id: 'bl-16', websiteName: 'Peerlist Launchpad', relevantPageUrl: 'https://peerlist.io/launchpad', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Maker Launchpad', outreachMethod: 'On-site launchpad', freeOrPaid: 'Free', linkAttribute: 'Varies', priority: 'Medium', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Weekly tech launchpad.' },
  { id: 'bl-17', websiteName: 'MicroLaunch', relevantPageUrl: 'https://microlaunch.net/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Maker Directory', outreachMethod: 'On-site form', freeOrPaid: 'Free', linkAttribute: 'Varies', priority: 'Medium', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Independent web tools.' },
  { id: 'bl-18', websiteName: 'Slant', relevantPageUrl: 'https://www.slant.co/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Comparison Q&A', outreachMethod: 'Objective comparison entry', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'Medium', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Pros/cons comparison.' },
  { id: 'bl-19', websiteName: 'Reddit r/SideProject', relevantPageUrl: 'https://www.reddit.com/r/SideProject/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Maker Community', outreachMethod: 'Feedback post', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'Medium', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Follow subreddit rules.' },
  { id: 'bl-20', websiteName: 'Reddit r/webdev', relevantPageUrl: 'https://www.reddit.com/r/webdev/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app/tools/text/text-diff-checker', category: 'Developer Community', outreachMethod: 'Showoff Saturday post', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'Medium', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Showoff Saturday only.' },
  { id: 'bl-21', websiteName: 'Reddit r/InternetIsBeautiful', relevantPageUrl: 'https://www.reddit.com/r/InternetIsBeautiful/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Utility Discovery', outreachMethod: 'Community submission', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'Medium', status: 'Research required', lastVerifiedDate: '2026-12-03', ownerNotes: 'Strict moderation.' },
  { id: 'bl-22', websiteName: 'Reddit r/productivity', relevantPageUrl: 'https://www.reddit.com/r/productivity/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app/blog/calculating-reading-time-and-speaking-speed', category: 'Productivity Community', outreachMethod: 'Helpful workflow reply', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'Low', status: 'Research required', lastVerifiedDate: '2026-12-03', ownerNotes: 'No blatant self-promo.' },
  { id: 'bl-23', websiteName: 'LinkedIn', relevantPageUrl: 'https://www.linkedin.com/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app/blog/guide-to-merging-pdfs-securely', category: 'Professional Network', outreachMethod: 'Native post', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'High', status: 'Ready for owner review', lastVerifiedDate: '2026-12-03', ownerNotes: 'PDF privacy angle.' },
  { id: 'bl-24', websiteName: 'X (Twitter)', relevantPageUrl: 'https://x.com/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Social Network', outreachMethod: '#buildinpublic demo thread', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'High', status: 'Ready for owner review', lastVerifiedDate: '2026-12-03', ownerNotes: 'Short screen-capture demos.' },
  { id: 'bl-25', websiteName: 'YouTube', relevantPageUrl: 'https://www.youtube.com/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app/tools/pdf/pdf-compressor', category: 'Video Platform', outreachMethod: '60-90s tutorial video', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'Medium', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'How-to walkthrough.' },
  { id: 'bl-26', websiteName: 'Medium', relevantPageUrl: 'https://medium.com/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app/blog/how-to-compress-images-without-losing-quality', category: 'Publishing Platform', outreachMethod: 'Original web-perf article', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'Medium', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Summarize & link canonical.' },
  { id: 'bl-27', websiteName: 'GitHub Topics (#developer-tools)', relevantPageUrl: 'https://github.com/topics/developer-tools', targetToolboxUrl: 'https://github.com/Zahid-coder-17/toolbox', category: 'Open-Source Discovery', outreachMethod: 'Repo topic tags', freeOrPaid: 'Free', linkAttribute: 'Nofollow', priority: 'Medium', status: 'Verified prospect', lastVerifiedDate: '2026-12-03', ownerNotes: 'Repo metadata.' },
  { id: 'bl-28', websiteName: 'Smashing Magazine', relevantPageUrl: 'https://www.smashingmagazine.com/contact/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app/blog/how-to-compress-images-without-losing-quality', category: 'Web Design Publication', outreachMethod: 'Editorial contact form', freeOrPaid: 'Free', linkAttribute: 'Dofollow (if featured)', priority: 'Low', status: 'Research required', lastVerifiedDate: '2026-12-03', ownerNotes: 'High editorial bar.' },
  { id: 'bl-29', websiteName: 'Fazier', relevantPageUrl: 'https://fazier.com/submit', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Tool Directory', outreachMethod: 'On-site form', freeOrPaid: 'Free (requires badge)', linkAttribute: 'Varies', priority: 'Low', status: 'Not suitable', lastVerifiedDate: '2026-12-03', ownerNotes: 'Free tier requires reciprocal badge.' },
  { id: 'bl-30', websiteName: 'BetaList', relevantPageUrl: 'https://betalist.com/', targetToolboxUrl: 'https://toolbox-1llw.vercel.app', category: 'Startup Directory', outreachMethod: 'On-site form', freeOrPaid: 'Paid standard', linkAttribute: 'Varies', priority: 'Low', status: 'Not suitable', lastVerifiedDate: '2026-12-03', ownerNotes: 'Skip paid tiers under zero-budget policy.' },
];
