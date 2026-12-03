import { randomUUID } from 'node:crypto';

export type RedisConnectionState = 'connected' | 'unconfigured' | 'unavailable';

export interface RedisConfigStatus {
  configured: boolean;
  validConfig: boolean;
  restUrl: string;
  restToken: string;
  missingEnvVars: string[];
  configError: string | null;
}

export interface RedisCommandResult<T = unknown> {
  ok: boolean;
  state: RedisConnectionState;
  data?: T;
  error?: string;
}

export interface DistributedLockResult {
  acquired: boolean;
  conflict?: boolean;
  unavailable?: boolean;
  token?: string;
  state: RedisConnectionState;
  error?: string;
}

const DEFAULT_REDIS_TIMEOUT_MS = 5000;

/**
 * Reads Upstash Redis REST configuration exclusively from server-side environment variables.
 * Enforces HTTPS-only endpoints.
 */
export function getRedisConfigStatus(): RedisConfigStatus {
  const restUrl = process.env.UPSTASH_REDIS_REST_URL?.trim() || '';
  const restToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim() || '';
  const missingEnvVars: string[] = [];

  if (!restUrl) missingEnvVars.push('UPSTASH_REDIS_REST_URL');
  if (!restToken) missingEnvVars.push('UPSTASH_REDIS_REST_TOKEN');

  if (missingEnvVars.length > 0) {
    return {
      configured: false,
      validConfig: false,
      restUrl: '',
      restToken: '',
      missingEnvVars,
      configError: null,
    };
  }

  try {
    const parsed = new URL(restUrl);
    if (parsed.protocol !== 'https:') {
      return {
        configured: true,
        validConfig: false,
        restUrl: '',
        restToken: '',
        missingEnvVars: [],
        configError: 'UPSTASH_REDIS_REST_URL must use HTTPS.',
      };
    }
  } catch {
    return {
      configured: true,
      validConfig: false,
      restUrl: '',
      restToken: '',
      missingEnvVars: [],
      configError: 'UPSTASH_REDIS_REST_URL is not a valid URL.',
    };
  }

  return {
    configured: true,
    validConfig: true,
    restUrl: restUrl.replace(/\/+$/, ''),
    restToken,
    missingEnvVars: [],
    configError: null,
  };
}

function sanitizeRedisError(message: string): string {
  return message
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/https?:\/\/[^\s)]+/gi, '[REDACTED_URL]')
    .slice(0, 240);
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

/**
 * Executes a single Upstash Redis REST command via POST [command, ...args].
 */
export async function executeRedisCommand<T = unknown>(
  command: (string | number)[],
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<RedisCommandResult<T>> {
  const config = getRedisConfigStatus();
  if (!config.configured) {
    return {
      ok: false,
      state: 'unconfigured',
      error: 'Upstash Redis environment variables are not configured.',
    };
  }
  if (!config.validConfig) {
    return {
      ok: false,
      state: 'unavailable',
      error: config.configError || 'Invalid Upstash Redis configuration.',
    };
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

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        state: 'unavailable',
        error: `Redis authentication failed (HTTP ${res.status}).`,
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        state: 'unavailable',
        error: `Redis REST request failed (HTTP ${res.status}).`,
      };
    }

    const body = (await res.json()) as unknown;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return {
        ok: false,
        state: 'unavailable',
        error: 'Malformed Redis REST response payload.',
      };
    }

    const record = body as { result?: T; error?: unknown };
    if (typeof record.error === 'string' && record.error.trim() !== '') {
      return {
        ok: false,
        state: 'unavailable',
        error: sanitizeRedisError(record.error),
      };
    }

    if (!('result' in record)) {
      return {
        ok: false,
        state: 'unavailable',
        error: 'Redis REST response missing result field.',
      };
    }

    return {
      ok: true,
      state: 'connected',
      data: record.result,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const rawMsg = err instanceof Error ? err.message : 'Redis request failed.';
    return {
      ok: false,
      state: 'unavailable',
      error: isAbort ? `Redis request timed out after ${timeoutMs}ms.` : sanitizeRedisError(rawMsg),
    };
  }
}

/**
 * Executes a batch of Upstash Redis commands in a single HTTP pipeline call.
 */
export async function executeRedisPipeline(
  commands: (string | number)[][],
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<RedisCommandResult<unknown[]>> {
  if (commands.length === 0) {
    return { ok: true, state: 'connected', data: [] };
  }

  const config = getRedisConfigStatus();
  if (!config.configured) {
    return {
      ok: false,
      state: 'unconfigured',
      error: 'Upstash Redis environment variables are not configured.',
    };
  }
  if (!config.validConfig) {
    return {
      ok: false,
      state: 'unavailable',
      error: config.configError || 'Invalid Upstash Redis configuration.',
    };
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

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        state: 'unavailable',
        error: `Redis authentication failed (HTTP ${res.status}).`,
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        state: 'unavailable',
        error: `Redis pipeline request failed (HTTP ${res.status}).`,
      };
    }

    const body = (await res.json()) as unknown;
    if (!Array.isArray(body) || body.length !== commands.length) {
      return {
        ok: false,
        state: 'unavailable',
        error: 'Malformed Redis pipeline response structure.',
      };
    }

    const results: unknown[] = [];
    for (const item of body) {
      if (!item || typeof item !== 'object') {
        return {
          ok: false,
          state: 'unavailable',
          error: 'Malformed entry in Redis pipeline response.',
        };
      }
      const entry = item as { result?: unknown; error?: unknown };
      if (typeof entry.error === 'string' && entry.error.trim() !== '') {
        return {
          ok: false,
          state: 'unavailable',
          error: sanitizeRedisError(entry.error),
        };
      }
      if (!('result' in entry)) {
        return {
          ok: false,
          state: 'unavailable',
          error: 'Redis pipeline entry missing result field.',
        };
      }
      results.push(entry.result);
    }

    return {
      ok: true,
      state: 'connected',
      data: results,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const rawMsg = err instanceof Error ? err.message : 'Redis pipeline request failed.';
    return {
      ok: false,
      state: 'unavailable',
      error: isAbort ? `Redis pipeline timed out after ${timeoutMs}ms.` : sanitizeRedisError(rawMsg),
    };
  }
}

/**
 * Verifies live Redis connectivity via PING.
 */
export async function verifyRedisConnection(
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<RedisCommandResult<boolean>> {
  const res = await executeRedisCommand<string>(['PING'], options);
  if (!res.ok) {
    return { ok: false, state: res.state, data: false, error: res.error };
  }
  if (res.data !== 'PONG') {
    return {
      ok: false,
      state: 'unavailable',
      data: false,
      error: 'Unexpected Redis PING response.',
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
    options
  );

  if (!res.ok) {
    return {
      acquired: false,
      unavailable: true,
      state: res.state,
      error: res.error || 'Redis lock service unavailable.',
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
    error: 'Distributed lock is already held by another execution.',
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
  const res = await executeRedisCommand<number>(['EVAL', lua, 1, lockKey, token], options);
  if (!res.ok) {
    return { ok: false, state: res.state, data: false, error: res.error };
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
  const res = await executeRedisCommand<string | null>(['GET', lockKey], options);
  if (!res.ok) {
    return { ok: false, state: res.state, data: false, error: res.error };
  }
  return { ok: true, state: 'connected', data: res.data === token };
}
