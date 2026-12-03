import { randomUUID } from 'node:crypto';
import {
  SafeMonitoringErrorCode,
  SafeMonitoringOperation,
  createSafeErrorDiagnostic,
  getSafeErrorMessage,
  logSafeMonitoringError,
} from '@/lib/seo-monitoring/safe-errors';

export type RedisConnectionState = 'connected' | 'unconfigured' | 'unavailable';

export interface RedisConfigStatus {
  configured: boolean;
  validConfig: boolean;
  restUrl: string;
  restToken: string;
  missingEnvVars: string[];
  configErrorCode: SafeMonitoringErrorCode | null;
  configError: string | null;
}

export interface RedisCommandResult<T = unknown> {
  ok: boolean;
  state: RedisConnectionState;
  data?: T;
  errorCode?: SafeMonitoringErrorCode;
  error?: string;
}

export interface DistributedLockResult {
  acquired: boolean;
  conflict?: boolean;
  unavailable?: boolean;
  token?: string;
  state: RedisConnectionState;
  errorCode?: SafeMonitoringErrorCode;
  error?: string;
}

const DEFAULT_REDIS_TIMEOUT_MS = 5000;
const CONTROL_CHAR_REGEX = /[\r\n\t\x00-\x1F\x7F]/;
const VISIBLE_ASCII_NO_SPACE_REGEX = /^[\x21-\x7E]+$/;
const ENV_ASSIGNMENT_REGEX = /^[A-Z0-9_]+\s*=/i;
const SURROUNDING_QUOTES_REGEX = /^['"`]|['"`]$/;

function validateRestUrl(rawUrl: string): boolean {
  if (!rawUrl || CONTROL_CHAR_REGEX.test(rawUrl)) return false;
  const trimmed = rawUrl.trim();
  if (rawUrl !== trimmed || trimmed.length === 0) return false;
  if (SURROUNDING_QUOTES_REGEX.test(trimmed)) return false;
  if (ENV_ASSIGNMENT_REGEX.test(trimmed)) return false;
  if (trimmed.includes('{') || trimmed.includes('}') || /\s/.test(trimmed)) return false;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username !== '' || parsed.password !== '') return false;
    if (parsed.search !== '' || parsed.hash !== '') return false;
    if (parsed.pathname !== '' && parsed.pathname !== '/') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host.endsWith('.upstash.io') || host.length <= '.upstash.io'.length) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function validateRestToken(rawToken: string): boolean {
  if (!rawToken || CONTROL_CHAR_REGEX.test(rawToken)) return false;
  const trimmed = rawToken.trim();
  if (rawToken !== trimmed || trimmed.length === 0) return false;
  if (SURROUNDING_QUOTES_REGEX.test(trimmed)) return false;
  if (ENV_ASSIGNMENT_REGEX.test(trimmed)) return false;
  if (/^bearer\s+/i.test(trimmed)) return false;
  if (
    trimmed.includes('{') ||
    trimmed.includes('}') ||
    /https?:\/\//i.test(trimmed) ||
    /\s/.test(trimmed)
  ) {
    return false;
  }
  return VISIBLE_ASCII_NO_SPACE_REGEX.test(trimmed);
}

/**
 * Reads and strictly validates Upstash Redis REST configuration from server-side env vars.
 * Never silently repairs malformed credentials.
 */
export function getRedisConfigStatus(): RedisConfigStatus {
  const rawUrl = process.env.UPSTASH_REDIS_REST_URL ?? '';
  const rawToken = process.env.UPSTASH_REDIS_REST_TOKEN ?? '';
  const missingEnvVars: string[] = [];

  if (rawUrl.trim() === '') missingEnvVars.push('UPSTASH_REDIS_REST_URL');
  if (rawToken.trim() === '') missingEnvVars.push('UPSTASH_REDIS_REST_TOKEN');

  if (missingEnvVars.length > 0) {
    return {
      configured: false,
      validConfig: false,
      restUrl: '',
      restToken: '',
      missingEnvVars,
      configErrorCode: 'REDIS_NOT_CONFIGURED',
      configError: null,
    };
  }

  if (!validateRestUrl(rawUrl) || !validateRestToken(rawToken)) {
    return {
      configured: true,
      validConfig: false,
      restUrl: '',
      restToken: '',
      missingEnvVars: [],
      configErrorCode: 'REDIS_INVALID_CONFIGURATION',
      configError: getSafeErrorMessage('REDIS_INVALID_CONFIGURATION'),
    };
  }

  return {
    configured: true,
    validConfig: true,
    restUrl: rawUrl.trim().replace(/\/+$/, ''),
    restToken: rawToken.trim(),
    missingEnvVars: [],
    configErrorCode: null,
    configError: null,
  };
}

function failWithSafeError<T>(
  state: RedisConnectionState,
  code: SafeMonitoringErrorCode,
  operation: SafeMonitoringOperation,
  startMs: number,
  httpStatus?: number
): RedisCommandResult<T> {
  const diag = createSafeErrorDiagnostic({
    code,
    operation,
    httpStatus,
    durationMs: Date.now() - startMs,
  });
  logSafeMonitoringError(diag);
  return {
    ok: false,
    state,
    errorCode: diag.code,
    error: diag.message,
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, redirect: 'error', signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function mapHttpStatusToErrorCode(status: number): SafeMonitoringErrorCode {
  if (status === 401 || status === 403) return 'REDIS_AUTH_ERROR';
  if (status === 429) return 'REDIS_RATE_LIMITED';
  return 'REDIS_UNAVAILABLE';
}

/**
 * Executes a single Upstash Redis REST command via POST [command, ...args].
 */
export async function executeRedisCommand<T = unknown>(
  command: (string | number)[],
  options: { fetchImpl?: typeof fetch; timeoutMs?: number; operation?: SafeMonitoringOperation } = {}
): Promise<RedisCommandResult<T>> {
  const startMs = Date.now();
  const operation = options.operation ?? 'redis-read';
  const config = getRedisConfigStatus();

  if (!config.configured) {
    return {
      ok: false,
      state: 'unconfigured',
      errorCode: 'REDIS_NOT_CONFIGURED',
      error: getSafeErrorMessage('REDIS_NOT_CONFIGURED'),
    };
  }
  if (!config.validConfig) {
    return failWithSafeError('unavailable', 'REDIS_INVALID_CONFIGURATION', 'redis-config', startMs);
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_REDIS_TIMEOUT_MS;

  try {
    const res = await fetchWithTimeout(
      config.restUrl,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.restToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(command),
        cache: 'no-store',
      },
      fetchImpl,
      timeoutMs
    );

    if (!res.ok) {
      return failWithSafeError('unavailable', mapHttpStatusToErrorCode(res.status), operation, startMs, res.status);
    }

    const body = (await res.json()) as unknown;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return failWithSafeError('unavailable', 'REDIS_INVALID_RESPONSE', operation, startMs);
    }

    const record = body as { result?: T; error?: unknown };
    if (typeof record.error === 'string' && record.error.trim() !== '') {
      return failWithSafeError('unavailable', 'REDIS_INVALID_RESPONSE', operation, startMs);
    }

    if (!('result' in record)) {
      return failWithSafeError('unavailable', 'REDIS_INVALID_RESPONSE', operation, startMs);
    }

    return {
      ok: true,
      state: 'connected',
      data: record.result,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
    return failWithSafeError(
      'unavailable',
      isTimeout ? 'REDIS_TIMEOUT' : 'REDIS_UNAVAILABLE',
      operation,
      startMs
    );
  }
}

/**
 * Executes a batch of Upstash Redis commands in a single HTTP pipeline call.
 */
export async function executeRedisPipeline(
  commands: (string | number)[][],
  options: { fetchImpl?: typeof fetch; timeoutMs?: number; operation?: SafeMonitoringOperation } = {}
): Promise<RedisCommandResult<unknown[]>> {
  if (commands.length === 0) {
    return { ok: true, state: 'connected', data: [] };
  }

  const startMs = Date.now();
  const operation = options.operation ?? 'redis-write';
  const config = getRedisConfigStatus();

  if (!config.configured) {
    return {
      ok: false,
      state: 'unconfigured',
      errorCode: 'REDIS_NOT_CONFIGURED',
      error: getSafeErrorMessage('REDIS_NOT_CONFIGURED'),
    };
  }
  if (!config.validConfig) {
    return failWithSafeError('unavailable', 'REDIS_INVALID_CONFIGURATION', 'redis-config', startMs);
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_REDIS_TIMEOUT_MS;

  try {
    const res = await fetchWithTimeout(
      `${config.restUrl}/pipeline`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.restToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(commands),
        cache: 'no-store',
      },
      fetchImpl,
      timeoutMs
    );

    if (!res.ok) {
      return failWithSafeError('unavailable', mapHttpStatusToErrorCode(res.status), operation, startMs, res.status);
    }

    const body = (await res.json()) as unknown;
    if (!Array.isArray(body) || body.length !== commands.length) {
      return failWithSafeError('unavailable', 'REDIS_INVALID_RESPONSE', operation, startMs);
    }

    const results: unknown[] = [];
    for (const item of body) {
      if (!item || typeof item !== 'object') {
        return failWithSafeError('unavailable', 'REDIS_INVALID_RESPONSE', operation, startMs);
      }
      const entry = item as { result?: unknown; error?: unknown };
      if (typeof entry.error === 'string' && entry.error.trim() !== '') {
        return failWithSafeError('unavailable', 'REDIS_INVALID_RESPONSE', operation, startMs);
      }
      if (!('result' in entry)) {
        return failWithSafeError('unavailable', 'REDIS_INVALID_RESPONSE', operation, startMs);
      }
      results.push(entry.result);
    }

    return {
      ok: true,
      state: 'connected',
      data: results,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
    return failWithSafeError(
      'unavailable',
      isTimeout ? 'REDIS_TIMEOUT' : 'REDIS_UNAVAILABLE',
      operation,
      startMs
    );
  }
}

/**
 * Verifies live Redis connectivity via PING.
 */
export async function verifyRedisConnection(
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<RedisCommandResult<boolean>> {
  const res = await executeRedisCommand<string>(['PING'], { ...options, operation: 'redis-read' });
  if (!res.ok) {
    return { ok: false, state: res.state, data: false, errorCode: res.errorCode, error: res.error };
  }
  if (res.data !== 'PONG') {
    return {
      ok: false,
      state: 'unavailable',
      data: false,
      errorCode: 'REDIS_INVALID_RESPONSE',
      error: getSafeErrorMessage('REDIS_INVALID_RESPONSE'),
    };
  }
  return { ok: true, state: 'connected', data: true };
}

/**
 * Acquires an atomic Redis distributed lock using SET key token NX EX ttlSeconds.
 * Fails closed (unavailable: true) if Redis is unconfigured or unreachable.
 */
export async function acquireDistributedLock(
  lockKey: string,
  ttlSeconds: number = 300,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<DistributedLockResult> {
  const token = randomUUID();
  const boundedTtl = Math.max(30, Math.min(900, Math.floor(ttlSeconds)));
  const res = await executeRedisCommand<string | null>(
    ['SET', lockKey, token, 'NX', 'EX', boundedTtl],
    { ...options, operation: 'redis-lock' }
  );

  if (!res.ok) {
    return {
      acquired: false,
      unavailable: true,
      state: res.state,
      errorCode: res.errorCode,
      error: res.error || getSafeErrorMessage('REDIS_UNAVAILABLE'),
    };
  }

  if (res.data === 'OK') {
    return {
      acquired: true,
      token,
      state: 'connected',
    };
  }

  return {
    acquired: false,
    conflict: true,
    state: 'connected',
    errorCode: 'MONITORING_LOCK_CONFLICT',
    error: getSafeErrorMessage('MONITORING_LOCK_CONFLICT'),
  };
}

/**
 * Atomically releases a distributed lock only if the caller still owns the lock token.
 */
export async function releaseDistributedLock(
  lockKey: string,
  token: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<RedisCommandResult<boolean>> {
  const lua = 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';
  const res = await executeRedisCommand<number>(['EVAL', lua, 1, lockKey, token], {
    ...options,
    operation: 'redis-lock',
  });
  if (!res.ok) {
    return { ok: false, state: res.state, data: false, errorCode: res.errorCode, error: res.error };
  }
  return { ok: true, state: 'connected', data: res.data === 1 };
}

/**
 * Verifies that the caller still owns the distributed lock before persisting state.
 */
export async function verifyDistributedLockOwnership(
  lockKey: string,
  token: string,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<RedisCommandResult<boolean>> {
  const res = await executeRedisCommand<string | null>(['GET', lockKey], {
    ...options,
    operation: 'redis-lock',
  });
  if (!res.ok) {
    return { ok: false, state: res.state, data: false, errorCode: res.errorCode, error: res.error };
  }
  return { ok: true, state: 'connected', data: res.data === token };
}
