import { TOOLS, type ToolCategory } from '@/config/tools';

export const APPROVED_APPLICATION_EVENTS = [
  'tool_view',
  'tool_start',
  'tool_success',
  'tool_error',
  'tool_cancel',
  'file_download',
  'result_copy',
] as const;

export type ApprovedApplicationEvent = (typeof APPROVED_APPLICATION_EVENTS)[number];

export const ANALYTICS_FORMATS = [
  'jpg',
  'png',
  'webp',
  'heic',
  'pdf',
  'ico',
  'zip',
  'svg',
  'txt',
  'json',
  'csv',
  'bin',
] as const;

export type AnalyticsFormat = (typeof ANALYTICS_FORMATS)[number];

export const ANALYTICS_ERROR_CODES = [
  'invalid_input',
  'unsupported_format',
  'file_too_large',
  'decode_failed',
  'parse_failed',
  'processing_failed',
  'encoding_failed',
  'memory_limit',
  'worker_failed',
  'unknown_error',
] as const;

export type AnalyticsErrorCode = (typeof ANALYTICS_ERROR_CODES)[number];

export const ANALYTICS_OPERATIONS = [
  'compress',
  'resize',
  'convert',
  'merge',
  'split',
  'format',
  'validate',
  'encode',
  'decode',
  'diff',
  'generate',
  'calculate',
] as const;

export type AnalyticsOperation = (typeof ANALYTICS_OPERATIONS)[number];

export const DURATION_BUCKETS = [
  'under_100ms',
  '100ms_to_under_500ms',
  '500ms_to_under_1s',
  '1s_to_under_5s',
  '5s_to_under_15s',
  '15s_to_under_60s',
  '60s_or_more',
] as const;

export type DurationBucket = (typeof DURATION_BUCKETS)[number];

export const FILE_SIZE_BUCKETS = [
  'under_100kb',
  '100kb_to_under_1mb',
  '1mb_to_under_5mb',
  '5mb_to_under_10mb',
  '10mb_to_under_25mb',
  '25mb_or_more',
] as const;

export type FileSizeBucket = (typeof FILE_SIZE_BUCKETS)[number];

export interface CanonicalToolEntry {
  id: string;
  category: ToolCategory;
  name: string;
  href: string;
}

export const CANONICAL_TOOLS: readonly CanonicalToolEntry[] = TOOLS.map((t) => ({
  id: t.id,
  category: t.category,
  name: t.name,
  href: t.href,
}));

const CANONICAL_TOOL_MAP = new Map<string, CanonicalToolEntry>(
  CANONICAL_TOOLS.map((t) => [t.id, t])
);

export function getCanonicalTool(toolId: string): CanonicalToolEntry | undefined {
  return CANONICAL_TOOL_MAP.get(toolId);
}

export function isCanonicalToolId(toolId: unknown): toolId is string {
  return typeof toolId === 'string' && CANONICAL_TOOL_MAP.has(toolId);
}

export function toDurationBucket(durationMs: number): DurationBucket | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) {
    return null;
  }
  if (durationMs < 100) return 'under_100ms';
  if (durationMs < 500) return '100ms_to_under_500ms';
  if (durationMs < 1000) return '500ms_to_under_1s';
  if (durationMs < 5000) return '1s_to_under_5s';
  if (durationMs < 15000) return '5s_to_under_15s';
  if (durationMs < 60000) return '15s_to_under_60s';
  return '60s_or_more';
}

const KIB = 1024;
const MIB = 1024 * 1024;

export function toFileSizeBucket(bytes: number): FileSizeBucket | null {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return null;
  }
  if (bytes < 100 * KIB) return 'under_100kb';
  if (bytes < 1 * MIB) return '100kb_to_under_1mb';
  if (bytes < 5 * MIB) return '1mb_to_under_5mb';
  if (bytes < 10 * MIB) return '5mb_to_under_10mb';
  if (bytes < 25 * MIB) return '10mb_to_under_25mb';
  return '25mb_or_more';
}

export function inferSafeFormatFromMime(mimeType?: string): AnalyticsFormat | undefined {
  if (!mimeType) return undefined;
  const lower = mimeType.toLowerCase();
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('png')) return 'png';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('heic') || lower.includes('heif')) return 'heic';
  if (lower.includes('pdf')) return 'pdf';
  if (lower.includes('icon') || lower.includes('ico')) return 'ico';
  if (lower.includes('zip')) return 'zip';
  if (lower.includes('svg')) return 'svg';
  if (lower.includes('json')) return 'json';
  if (lower.includes('csv')) return 'csv';
  if (lower.includes('text/plain')) return 'txt';
  if (lower.includes('octet-stream')) return 'bin';
  return undefined;
}

const EVENT_PARAM_ALLOWLIST: Record<ApprovedApplicationEvent, readonly string[]> = {
  tool_view: ['tool_id', 'tool_category'],
  tool_start: ['tool_id', 'tool_category', 'operation', 'input_format', 'file_size_bucket'],
  tool_success: [
    'tool_id',
    'tool_category',
    'operation',
    'input_format',
    'output_format',
    'file_size_bucket',
    'duration_bucket',
  ],
  tool_error: [
    'tool_id',
    'tool_category',
    'operation',
    'input_format',
    'error_code',
    'duration_bucket',
  ],
  tool_cancel: ['tool_id', 'tool_category', 'operation', 'duration_bucket'],
  file_download: ['tool_id', 'tool_category', 'output_format', 'file_size_bucket'],
  result_copy: ['tool_id', 'tool_category'],
};

const FORMAT_SET = new Set<string>(ANALYTICS_FORMATS);
const ERROR_CODE_SET = new Set<string>(ANALYTICS_ERROR_CODES);
const OPERATION_SET = new Set<string>(ANALYTICS_OPERATIONS);
const DURATION_SET = new Set<string>(DURATION_BUCKETS);
const SIZE_SET = new Set<string>(FILE_SIZE_BUCKETS);
const EVENT_SET = new Set<string>(APPROVED_APPLICATION_EVENTS);

export type ValidatedAnalyticsParams = Record<string, string>;

export function validateAnalyticsEvent(
  eventName: string,
  rawParams: unknown
):
  | { ok: true; eventName: ApprovedApplicationEvent; params: ValidatedAnalyticsParams }
  | { ok: false; reason: string } {
  if (!EVENT_SET.has(eventName)) {
    return { ok: false, reason: 'unknown-event' };
  }
  if (typeof rawParams !== 'object' || rawParams === null || Array.isArray(rawParams)) {
    return { ok: false, reason: 'invalid-payload-shape' };
  }

  const input = rawParams as Record<string, unknown>;
  const tool = isCanonicalToolId(input.tool_id) ? getCanonicalTool(input.tool_id) : undefined;
  if (!tool) {
    return { ok: false, reason: 'invalid-tool-id' };
  }

  if (input.tool_category !== undefined && input.tool_category !== tool.category) {
    return { ok: false, reason: 'mismatched-tool-category' };
  }

  const allowedKeys = new Set(EVENT_PARAM_ALLOWLIST[eventName as ApprovedApplicationEvent]);
  const clean: ValidatedAnalyticsParams = {
    tool_id: tool.id,
    tool_category: tool.category,
  };

  for (const [key, val] of Object.entries(input)) {
    if (val === undefined) continue;
    if (!allowedKeys.has(key)) {
      return { ok: false, reason: 'disallowed-parameter' };
    }
    if (typeof val !== 'string') {
      return { ok: false, reason: 'non-string-parameter' };
    }
    if (key === 'tool_id' || key === 'tool_category') continue;

    if (key === 'operation' && !OPERATION_SET.has(val)) {
      return { ok: false, reason: 'invalid-operation' };
    }
    if ((key === 'input_format' || key === 'output_format') && !FORMAT_SET.has(val)) {
      return { ok: false, reason: 'invalid-format' };
    }
    if (key === 'error_code' && !ERROR_CODE_SET.has(val)) {
      return { ok: false, reason: 'invalid-error-code' };
    }
    if (key === 'duration_bucket' && !DURATION_SET.has(val)) {
      return { ok: false, reason: 'invalid-duration-bucket' };
    }
    if (key === 'file_size_bucket' && !SIZE_SET.has(val)) {
      return { ok: false, reason: 'invalid-size-bucket' };
    }

    clean[key] = val;
  }

  return {
    ok: true,
    eventName: eventName as ApprovedApplicationEvent,
    params: clean,
  };
}
