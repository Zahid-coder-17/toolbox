/**
 * Safe, Privacy-First Google Analytics 4 (GA4) Integration.
 *
 * CRITICAL PRIVACY RULE:
 * Never transmit user text inputs, file contents, passwords, or personal data.
 * Only sanitized metadata (e.g. tool ID, category, file extension, duration ms) is tracked.
 */

import {
  type AnalyticsErrorCode,
  type AnalyticsFormat,
  type AnalyticsOperation,
  toDurationBucket,
  toFileSizeBucket,
  validateAnalyticsEvent,
} from './analytics-contract';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

export const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;

export const INTERNAL_OPT_OUT_STORAGE_KEY = 'toolbox:analytics:internal-opt-out:v1';
export const INTERNAL_OPT_OUT_ENABLED_VALUE = '1';
export const INTERNAL_OPT_OUT_CHANGED_EVENT = 'toolbox:internal-opt-out-changed';

export const CONSENT_STORAGE_KEY = 'toolbox_consent_settings';
export const CONSENT_CHANGED_EVENT = 'toolbox:consent-updated';

export type InternalOptOutState = 'enabled' | 'disabled' | 'storage-error';

export type AnalyticsConsentState =
  | 'unresolved'
  | 'no-decision'
  | 'denied'
  | 'granted'
  | 'invalid'
  | 'storage-error';

export interface ValidConsentSettings {
  ad_storage: 'granted' | 'denied';
  ad_user_data: 'granted' | 'denied';
  ad_personalization: 'granted' | 'denied';
  analytics_storage: 'granted' | 'denied';
  timestamp?: number;
}

export type DeploymentEnvironment =
  | 'production'
  | 'preview'
  | 'development'
  | 'test'
  | 'unknown'
  | 'conflict';

export type AnalyticsEligibilityReason =
  | 'eligible'
  | 'ssr'
  | 'unconfigured'
  | 'invalid-id'
  | 'non-production-env'
  | 'admin-route'
  | 'internal-opt-out'
  | 'storage-unavailable'
  | 'consent-missing'
  | 'consent-denied'
  | 'consent-invalid'
  | 'consent-withdrawn-in-session';

let analyticsEligibilityGeneration = 0;

export function bumpAnalyticsEligibilityGeneration(): void {
  analyticsEligibilityGeneration += 1;
}

export function getAnalyticsEligibilityGeneration(): number {
  return analyticsEligibilityGeneration;
}

export const AUTHORIZED_SYNTHETIC_MEASUREMENT_ID = 'G-TEST123456';

export function resolveDeploymentEnvironment(): DeploymentEnvironment {
  const candidates = [
    process.env.NEXT_PUBLIC_VERCEL_ENV?.trim(),
    process.env.VERCEL_ENV?.trim(),
    process.env.NEXT_PUBLIC_APP_ENV?.trim(),
  ].filter((v): v is string => Boolean(v && v.length > 0));

  if (candidates.length > 0) {
    const unique = new Set(candidates);
    if (unique.size > 1) {
      return 'conflict';
    }
    const val = candidates[0];
    if (
      val === 'production' ||
      val === 'preview' ||
      val === 'development' ||
      val === 'test'
    ) {
      return val;
    }
    return 'unknown';
  }

  if (process.env.NODE_ENV === 'test') return 'test';
  if (process.env.NODE_ENV === 'development') return 'development';
  return 'unknown';
}

export function isReservedSyntheticMeasurementId(id?: string): boolean {
  if (!id) return false;
  return /^G-TEST/i.test(id.trim());
}

export function isAuthorizedSyntheticMeasurementId(id?: string): boolean {
  return id === AUTHORIZED_SYNTHETIC_MEASUREMENT_ID;
}

export function isSyntheticMeasurementId(id?: string): boolean {
  return isAuthorizedSyntheticMeasurementId(id);
}

export function isSyntheticVerificationActive(): boolean {
  const deploymentEnv = resolveDeploymentEnvironment();
  if (deploymentEnv !== 'development' && deploymentEnv !== 'test') {
    return false;
  }
  return process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE === '1';
}

let sessionWithdrawalBlocked = false;

export function markSessionAnalyticsWithdrawn(blocked: boolean): void {
  sessionWithdrawalBlocked = blocked;
  if (blocked) {
    bumpAnalyticsEligibilityGeneration();
  }
}

export function isValidConsentChoice(val: unknown): val is 'granted' | 'denied' {
  return val === 'granted' || val === 'denied';
}

export function parseValidatedConsentSettings(raw: string | null): {
  state: AnalyticsConsentState;
  ok: boolean;
  settings: ValidConsentSettings | null;
} {
  if (raw === null) {
    return { state: 'no-decision', ok: true, settings: null };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { state: 'invalid', ok: false, settings: null };
    }
    const rec = parsed as Record<string, unknown>;
    if (
      !isValidConsentChoice(rec.ad_storage) ||
      !isValidConsentChoice(rec.ad_user_data) ||
      !isValidConsentChoice(rec.ad_personalization) ||
      !isValidConsentChoice(rec.analytics_storage)
    ) {
      return { state: 'invalid', ok: false, settings: null };
    }
    const settings: ValidConsentSettings = {
      ad_storage: rec.ad_storage,
      ad_user_data: rec.ad_user_data,
      ad_personalization: rec.ad_personalization,
      analytics_storage: rec.analytics_storage,
      ...(typeof rec.timestamp === 'number' ? { timestamp: rec.timestamp } : {}),
    };
    return {
      state: settings.analytics_storage === 'granted' ? 'granted' : 'denied',
      ok: true,
      settings,
    };
  } catch {
    return { state: 'invalid', ok: false, settings: null };
  }
}

export function readAnalyticsConsentState(): {
  state: AnalyticsConsentState;
  ok: boolean;
  settings: ValidConsentSettings | null;
} {
  if (typeof window === 'undefined') {
    return { state: 'unresolved', ok: false, settings: null };
  }
  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    return parseValidatedConsentSettings(raw);
  } catch {
    return { state: 'storage-error', ok: false, settings: null };
  }
}

export function isValidGaMeasurementId(id?: string): boolean {
  if (!id) return false;
  return /^G-[A-Z0-9]{4,20}$/i.test(id.trim());
}

/**
 * Safely reads the browser-local internal testing exclusion preference.
 * Fail-closed privacy fallback: if localStorage is unavailable, throws, or
 * holds an unexpected non-null value, returns 'storage-error' so analytics
 * will not initialize when the owner preference cannot be safely determined.
 */
export function readInternalOptOutState(): { state: InternalOptOutState; ok: boolean } {
  if (typeof window === 'undefined') {
    return { state: 'storage-error', ok: false };
  }
  try {
    const raw = window.localStorage.getItem(INTERNAL_OPT_OUT_STORAGE_KEY);
    if (raw === null) {
      return { state: 'disabled', ok: true };
    }
    if (raw === INTERNAL_OPT_OUT_ENABLED_VALUE) {
      return { state: 'enabled', ok: true };
    }
    return { state: 'storage-error', ok: false };
  } catch {
    return { state: 'storage-error', ok: false };
  }
}

/**
 * Persists or removes the browser-local internal testing exclusion preference.
 * Never stores PII, fingerprints, IP addresses, or timestamps.
 */
export function setInternalOptOutEnabled(enabled: boolean): {
  ok: boolean;
  state: InternalOptOutState;
  error?: string;
} {
  if (typeof window === 'undefined') {
    return {
      ok: false,
      state: 'storage-error',
      error: 'Browser storage is unavailable during server rendering.',
    };
  }
  try {
    if (enabled) {
      window.localStorage.setItem(
        INTERNAL_OPT_OUT_STORAGE_KEY,
        INTERNAL_OPT_OUT_ENABLED_VALUE
      );
      const verified = window.localStorage.getItem(INTERNAL_OPT_OUT_STORAGE_KEY);
      if (verified !== INTERNAL_OPT_OUT_ENABLED_VALUE) {
        return {
          ok: false,
          state: 'storage-error',
          error: 'Preference could not be verified after writing to browser storage.',
        };
      }
    } else {
      window.localStorage.removeItem(INTERNAL_OPT_OUT_STORAGE_KEY);
    }

    window.dispatchEvent(
      new CustomEvent(INTERNAL_OPT_OUT_CHANGED_EVENT, {
        detail: { enabled },
      })
    );
    if (enabled) {
      bumpAnalyticsEligibilityGeneration();
    }

    return {
      ok: true,
      state: enabled ? 'enabled' : 'disabled',
    };
  } catch {
    return {
      ok: false,
      state: 'storage-error',
      error: 'Browser storage is blocked or unavailable in this context.',
    };
  }
}

/**
 * Centralized analytics eligibility check evaluated before GA4 initialization
 * and before every custom event dispatch.
 */
export function resolvePublicAnalyticsEligibility(): {
  eligible: boolean;
  reason: AnalyticsEligibilityReason;
} {
  if (typeof window === 'undefined') {
    return { eligible: false, reason: 'ssr' };
  }
  if (sessionWithdrawalBlocked) {
    return { eligible: false, reason: 'consent-withdrawn-in-session' };
  }
  const rawMeasurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  const measurementId = rawMeasurementId?.trim();
  if (!measurementId) {
    return { eligible: false, reason: 'unconfigured' };
  }

  const deploymentEnv = resolveDeploymentEnvironment();
  const isReservedSynthetic = isReservedSyntheticMeasurementId(rawMeasurementId);

  if (isReservedSynthetic) {
    if (deploymentEnv === 'production' || !isAuthorizedSyntheticMeasurementId(rawMeasurementId)) {
      return { eligible: false, reason: 'invalid-id' };
    }
    if (!isSyntheticVerificationActive()) {
      return { eligible: false, reason: 'non-production-env' };
    }
  } else {
    if (!isValidGaMeasurementId(rawMeasurementId) || rawMeasurementId !== measurementId) {
      return { eligible: false, reason: 'invalid-id' };
    }
    if (
      deploymentEnv !== 'production' ||
      process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE === '1'
    ) {
      return { eligible: false, reason: 'non-production-env' };
    }
  }

  if (window.location?.pathname?.startsWith('/admin')) {
    return { eligible: false, reason: 'admin-route' };
  }

  const optOut = readInternalOptOutState();
  if (optOut.state === 'enabled') {
    return { eligible: false, reason: 'internal-opt-out' };
  }
  if (optOut.state === 'storage-error') {
    return { eligible: false, reason: 'storage-unavailable' };
  }

  const consent = readAnalyticsConsentState();
  if (consent.state === 'no-decision') {
    return { eligible: false, reason: 'consent-missing' };
  }
  if (consent.state === 'denied') {
    return { eligible: false, reason: 'consent-denied' };
  }
  if (consent.state === 'invalid') {
    return { eligible: false, reason: 'consent-invalid' };
  }
  if (consent.state === 'storage-error' || consent.state === 'unresolved') {
    return { eligible: false, reason: 'storage-unavailable' };
  }

  return { eligible: true, reason: 'eligible' };
}

export function isAnalyticsActive(): boolean {
  return (
    resolvePublicAnalyticsEligibility().eligible &&
    typeof window.gtag === 'function'
  );
}

/**
 * Base generic safe event dispatcher.
 * Enforces runtime schema allowlist validation AND centralized eligibility before dispatching to window.gtag.
 */
export function trackEvent(
  eventName: string,
  params: Record<string, unknown>
) {
  if (typeof window === 'undefined') return;
  const validated = validateAnalyticsEvent(eventName, params);
  if (!validated.ok) return;
  if (!resolvePublicAnalyticsEligibility().eligible) return;

  try {
    if (typeof window.gtag === 'function') {
      window.gtag('event', validated.eventName, validated.params);
    }
  } catch {
    // Gracefully ignore tracking errors (e.g., ad blockers)
  }
}

export interface TrackedOperationHandle {
  toolId: string;
  operation: AnalyticsOperation;
  inputFormat?: AnalyticsFormat;
  startGeneration: number;
  startedEligible: boolean;
  startTimeMs: number;
  settled: boolean;
}

export function trackToolView(toolId: string): void {
  trackEvent('tool_view', { tool_id: toolId });
}

export function trackToolStart(
  toolId: string,
  opts?: {
    operation?: AnalyticsOperation;
    input_format?: AnalyticsFormat;
    fileSizeBytes?: number;
  }
): void {
  const sizeBucket =
    opts?.fileSizeBytes !== undefined ? toFileSizeBucket(opts.fileSizeBytes) : null;
  trackEvent('tool_start', {
    tool_id: toolId,
    ...(opts?.operation ? { operation: opts.operation } : {}),
    ...(opts?.input_format ? { input_format: opts.input_format } : {}),
    ...(sizeBucket ? { file_size_bucket: sizeBucket } : {}),
  });
}

export function trackToolSuccess(
  toolId: string,
  opts?: {
    operation?: AnalyticsOperation;
    input_format?: AnalyticsFormat;
    output_format?: AnalyticsFormat;
    fileSizeBytes?: number;
    durationMs?: number;
  }
): void {
  const sizeBucket =
    opts?.fileSizeBytes !== undefined ? toFileSizeBucket(opts.fileSizeBytes) : null;
  const durationBucket =
    opts?.durationMs !== undefined ? toDurationBucket(opts.durationMs) : null;
  trackEvent('tool_success', {
    tool_id: toolId,
    ...(opts?.operation ? { operation: opts.operation } : {}),
    ...(opts?.input_format ? { input_format: opts.input_format } : {}),
    ...(opts?.output_format ? { output_format: opts.output_format } : {}),
    ...(sizeBucket ? { file_size_bucket: sizeBucket } : {}),
    ...(durationBucket ? { duration_bucket: durationBucket } : {}),
  });
}

export function trackToolError(
  toolId: string,
  errorCode: AnalyticsErrorCode,
  opts?: {
    operation?: AnalyticsOperation;
    input_format?: AnalyticsFormat;
    durationMs?: number;
  }
): void {
  const durationBucket =
    opts?.durationMs !== undefined ? toDurationBucket(opts.durationMs) : null;
  trackEvent('tool_error', {
    tool_id: toolId,
    error_code: errorCode,
    ...(opts?.operation ? { operation: opts.operation } : {}),
    ...(opts?.input_format ? { input_format: opts.input_format } : {}),
    ...(durationBucket ? { duration_bucket: durationBucket } : {}),
  });
}

export function trackToolCancel(
  toolId: string,
  opts?: {
    operation?: AnalyticsOperation;
    durationMs?: number;
  }
): void {
  const durationBucket =
    opts?.durationMs !== undefined ? toDurationBucket(opts.durationMs) : null;
  trackEvent('tool_cancel', {
    tool_id: toolId,
    ...(opts?.operation ? { operation: opts.operation } : {}),
    ...(durationBucket ? { duration_bucket: durationBucket } : {}),
  });
}

export function trackFileDownload(
  toolId: string,
  outputFormat?: AnalyticsFormat,
  fileSizeBytes?: number
): void {
  const sizeBucket =
    fileSizeBytes !== undefined ? toFileSizeBucket(fileSizeBytes) : null;
  trackEvent('file_download', {
    tool_id: toolId,
    ...(outputFormat ? { output_format: outputFormat } : {}),
    ...(sizeBucket ? { file_size_bucket: sizeBucket } : {}),
  });
}

export function trackResultCopy(toolId: string): void {
  trackEvent('result_copy', { tool_id: toolId });
}

export function beginTrackedOperation(
  toolId: string,
  operation: AnalyticsOperation,
  opts?: {
    input_format?: AnalyticsFormat;
    fileSizeBytes?: number;
  }
): TrackedOperationHandle {
  const startedEligible = resolvePublicAnalyticsEligibility().eligible;
  const startGeneration = getAnalyticsEligibilityGeneration();
  const startTimeMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (startedEligible) {
    trackToolStart(toolId, {
      operation,
      input_format: opts?.input_format,
      fileSizeBytes: opts?.fileSizeBytes,
    });
  }
  return {
    toolId,
    operation,
    inputFormat: opts?.input_format,
    startGeneration,
    startedEligible,
    startTimeMs,
    settled: false,
  };
}

function canSettleTrackedOperation(handle: TrackedOperationHandle): boolean {
  if (handle.settled) return false;
  handle.settled = true;
  if (!handle.startedEligible) return false;
  if (getAnalyticsEligibilityGeneration() !== handle.startGeneration) return false;
  return resolvePublicAnalyticsEligibility().eligible;
}

export function completeTrackedOperation(
  handle: TrackedOperationHandle,
  opts?: { output_format?: AnalyticsFormat; fileSizeBytes?: number }
): void {
  if (!canSettleTrackedOperation(handle)) return;
  const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  trackToolSuccess(handle.toolId, {
    operation: handle.operation,
    input_format: handle.inputFormat,
    output_format: opts?.output_format,
    fileSizeBytes: opts?.fileSizeBytes,
    durationMs: Math.max(0, endMs - handle.startTimeMs),
  });
}

export function failTrackedOperation(
  handle: TrackedOperationHandle,
  errorCode: AnalyticsErrorCode
): void {
  if (!canSettleTrackedOperation(handle)) return;
  const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  trackToolError(handle.toolId, errorCode, {
    operation: handle.operation,
    input_format: handle.inputFormat,
    durationMs: Math.max(0, endMs - handle.startTimeMs),
  });
}

export function cancelTrackedOperation(handle: TrackedOperationHandle): void {
  if (!canSettleTrackedOperation(handle)) return;
  const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  trackToolCancel(handle.toolId, {
    operation: handle.operation,
    durationMs: Math.max(0, endMs - handle.startTimeMs),
  });
}
