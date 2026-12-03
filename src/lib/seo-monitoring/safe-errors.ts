import { randomBytes } from 'node:crypto';

export type SafeMonitoringErrorCode =
  | 'REDIS_NOT_CONFIGURED'
  | 'REDIS_INVALID_CONFIGURATION'
  | 'REDIS_AUTH_ERROR'
  | 'REDIS_TIMEOUT'
  | 'REDIS_UNAVAILABLE'
  | 'REDIS_RATE_LIMITED'
  | 'REDIS_INVALID_RESPONSE'
  | 'REDIS_PERSISTENCE_FAILED'
  | 'MONITORING_LOCK_CONFLICT'
  | 'MONITORING_DEADLINE_EXCEEDED'
  | 'GSC_NOT_CONFIGURED'
  | 'GSC_AUTH_ERROR'
  | 'GSC_PERMISSION_DENIED'
  | 'GSC_QUOTA_EXCEEDED'
  | 'GSC_UNAVAILABLE'
  | 'INTERNAL_MONITORING_ERROR';

export type SafeMonitoringOperation =
  | 'redis-config'
  | 'redis-read'
  | 'redis-write'
  | 'redis-lock'
  | 'gsc-auth'
  | 'gsc-query'
  | 'gsc-inspect'
  | 'cron-run';

export interface SafeErrorDiagnostic {
  code: SafeMonitoringErrorCode;
  message: string;
  operation: SafeMonitoringOperation;
  httpStatus?: number;
  timestamp: string;
  durationMs?: number;
  correlationId: string;
}

/**
 * Strict allowlist of safe, static, user/operator-facing error messages.
 * Raw upstream exceptions, stack traces, headers, URLs, and tokens are never included.
 */
export const SAFE_ERROR_MESSAGES: Record<SafeMonitoringErrorCode, string> = {
  REDIS_NOT_CONFIGURED:
    'Upstash Redis credentials are not configured. Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN in Vercel.',
  REDIS_INVALID_CONFIGURATION:
    'Redis configuration is invalid. Verify the server-side environment variables in Vercel.',
  REDIS_AUTH_ERROR:
    'Redis authentication failed. Verify UPSTASH_REDIS_REST_TOKEN in Vercel.',
  REDIS_TIMEOUT:
    'Redis request timed out before completing.',
  REDIS_UNAVAILABLE:
    'Upstash Redis service is currently unavailable.',
  REDIS_RATE_LIMITED:
    'Upstash Redis rate limit reached (HTTP 429). Retry later.',
  REDIS_INVALID_RESPONSE:
    'Redis returned an unexpected response structure.',
  REDIS_PERSISTENCE_FAILED:
    'Monitoring executed, but persisting results to Redis failed.',
  MONITORING_LOCK_CONFLICT:
    'A scheduled monitoring run is already in progress.',
  MONITORING_DEADLINE_EXCEEDED:
    'Monitoring execution deadline reached; partial inspection batch completed.',
  GSC_NOT_CONFIGURED:
    'Google Search Console credentials are not configured.',
  GSC_AUTH_ERROR:
    'Google Search Console authentication failed. Verify GSC_CLIENT_EMAIL and GSC_PRIVATE_KEY.',
  GSC_PERMISSION_DENIED:
    'Service account lacks permission for the configured Google Search Console property.',
  GSC_QUOTA_EXCEEDED:
    'Google Search Console API quota exceeded (HTTP 429).',
  GSC_UNAVAILABLE:
    'Google Search Console API is currently unavailable.',
  INTERNAL_MONITORING_ERROR:
    'An internal monitoring error occurred. Check server logs with the correlation ID.',
};

export function createCorrelationId(): string {
  return `mon_${randomBytes(4).toString('hex')}`;
}

export function getSafeErrorMessage(code: SafeMonitoringErrorCode): string {
  return SAFE_ERROR_MESSAGES[code] ?? SAFE_ERROR_MESSAGES.INTERNAL_MONITORING_ERROR;
}

export function createSafeErrorDiagnostic(params: {
  code: SafeMonitoringErrorCode;
  operation: SafeMonitoringOperation;
  httpStatus?: number;
  durationMs?: number;
  correlationId?: string;
}): SafeErrorDiagnostic {
  const code = params.code in SAFE_ERROR_MESSAGES ? params.code : 'INTERNAL_MONITORING_ERROR';
  return {
    code,
    message: SAFE_ERROR_MESSAGES[code],
    operation: params.operation,
    httpStatus: params.httpStatus,
    timestamp: new Date().toISOString(),
    durationMs: params.durationMs,
    correlationId: params.correlationId || createCorrelationId(),
  };
}

/**
 * Logs only allowlisted, non-sensitive structured diagnostic fields.
 */
export function logSafeMonitoringError(diag: SafeErrorDiagnostic): void {
  const parts = [
    `[SEO-MONITORING]`,
    `code=${diag.code}`,
    `op=${diag.operation}`,
    `corr=${diag.correlationId}`,
    `ts=${diag.timestamp}`,
  ];
  if (diag.httpStatus !== undefined) parts.push(`http=${diag.httpStatus}`);
  if (diag.durationMs !== undefined) parts.push(`durMs=${diag.durationMs}`);
  console.error(parts.join(' '));
}
