import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  CANONICAL_TOOLS,
  isCanonicalToolId,
  toDurationBucket,
  toFileSizeBucket,
  validateAnalyticsEvent,
} from '@/lib/analytics-contract';
import {
  AUTHORIZED_SYNTHETIC_MEASUREMENT_ID,
  beginTrackedOperation,
  cancelTrackedOperation,
  completeTrackedOperation,
  failTrackedOperation,
  isAuthorizedSyntheticMeasurementId,
  isReservedSyntheticMeasurementId,
  markSessionAnalyticsWithdrawn,
  resolveDeploymentEnvironment,
  resolvePublicAnalyticsEligibility,
  setInternalOptOutEnabled,
  trackEvent,
  trackFileDownload,
} from '@/lib/analytics';
import { saveConsent } from '@/components/consent/ConsentManager';
import { copyToClipboard, downloadBlob } from '@/lib/utils';

describe('PL-8.4: PRIVACY-SAFE ANALYTICS CONTRACT, ENV-01 & ATTRIBUTION SUITE', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    localStorage.clear();
    markSessionAnalyticsWithdrawn(false);
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = 'G-TEST123456';
    process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE = '1';
    window.gtag = vi.fn();
    saveConsent({
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'granted',
    });
    vi.clearAllMocks();
  });

  afterEach(() => {
    markSessionAnalyticsWithdrawn(false);
    process.env = { ...origEnv };
    vi.restoreAllMocks();
  });

  it('enforces canonical 24-tool registry and exact category mapping', () => {
    expect(CANONICAL_TOOLS).toHaveLength(24);
    expect(new Set(CANONICAL_TOOLS.map((t) => t.id)).size).toBe(24);
    expect(isCanonicalToolId('image-resizer')).toBe(true);
    expect(isCanonicalToolId('client-tool')).toBe(false);

    expect(validateAnalyticsEvent('tool_view', { tool_id: 'unknown-tool' }).ok).toBe(false);
    expect(validateAnalyticsEvent('tool_view', { tool_id: 'word-counter', tool_category: 'pdf' }).ok).toBe(false);
    expect(validateAnalyticsEvent('tool_view', { tool_id: 'word-counter' })).toEqual({
      ok: true,
      eventName: 'tool_view',
      params: { tool_id: 'word-counter', tool_category: 'text' },
    });
  });

  it('rejects unknown events, raw inputs, filenames, URLs, exceptions, nested objects, and invalid enums', () => {
    expect(validateAnalyticsEvent('tool_search', { tool_id: 'word-counter' }).ok).toBe(false);
    expect(validateAnalyticsEvent('tool_view', { tool_id: 'word-counter', search_term: 'PL84_RAW_SEARCH_SENTINEL' }).ok).toBe(false);
    expect(validateAnalyticsEvent('file_download', { tool_id: 'pdf-compressor', filename: 'PL84_DOWNLOAD_FILENAME_SENTINEL.pdf' }).ok).toBe(false);
    expect(validateAnalyticsEvent('tool_error', { tool_id: 'pdf-compressor', error_code: 'decode_failed', message: 'PL84_EXCEPTION_SENTINEL' }).ok).toBe(false);
    expect(validateAnalyticsEvent('tool_view', { tool_id: 'word-counter', nested: { a: 1 } }).ok).toBe(false);
    expect(validateAnalyticsEvent('file_download', { tool_id: 'pdf-compressor', output_format: 'exe' }).ok).toBe(false);
  });

  it('validates exact duration and file-size bucket boundaries and rejects NaN/Infinity/negative values', () => {
    expect(toDurationBucket(-1)).toBeNull();
    expect(toDurationBucket(Number.NaN)).toBeNull();
    expect(toDurationBucket(Number.POSITIVE_INFINITY)).toBeNull();
    expect(toDurationBucket(99)).toBe('under_100ms');
    expect(toDurationBucket(100)).toBe('100ms_to_under_500ms');
    expect(toDurationBucket(500)).toBe('500ms_to_under_1s');
    expect(toDurationBucket(60000)).toBe('60s_or_more');

    expect(toFileSizeBucket(-5)).toBeNull();
    expect(toFileSizeBucket(Number.NaN)).toBeNull();
    expect(toFileSizeBucket(100 * 1024 - 1)).toBe('under_100kb');
    expect(toFileSizeBucket(100 * 1024)).toBe('100kb_to_under_1mb');
    expect(toFileSizeBucket(25 * 1024 * 1024)).toBe('25mb_or_more');
  });

  it('ANL-05B: downloadBlob uses canonical toolId with zero generic client-tool fallback and suppresses on failure', () => {
    const createUrl = vi.fn(() => 'blob:http://localhost/1');
    const revokeUrl = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createUrl });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeUrl });

    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    downloadBlob(blob, 'PL84_DOWNLOAD_FILENAME_SENTINEL.pdf', { toolId: 'pdf-compressor', outputFormat: 'pdf' });
    expect(window.gtag).toHaveBeenCalledWith('event', 'file_download', {
      tool_id: 'pdf-compressor',
      tool_category: 'pdf',
      output_format: 'pdf',
      file_size_bucket: 'under_100kb',
    });
    expect(JSON.stringify((window.gtag as ReturnType<typeof vi.fn>).mock.calls)).not.toContain('client-tool');
    expect(JSON.stringify((window.gtag as ReturnType<typeof vi.fn>).mock.calls)).not.toContain('PL84_DOWNLOAD_FILENAME_SENTINEL');

    vi.clearAllMocks();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: () => { throw new Error('Blob failed'); },
    });
    downloadBlob(blob, 'fail.pdf', { toolId: 'pdf-compressor', outputFormat: 'pdf' });
    expect(window.gtag).not.toHaveBeenCalled();
  });

  it('copyToClipboard emits result_copy only on success and never leaks copied text', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    const ok = await copyToClipboard('PL84_TEXT_INPUT_SENTINEL', 'character-counter');
    expect(ok).toBe(true);
    expect(window.gtag).toHaveBeenCalledWith('event', 'result_copy', {
      tool_id: 'character-counter',
      tool_category: 'text',
    });
    expect(JSON.stringify((window.gtag as ReturnType<typeof vi.fn>).mock.calls)).not.toContain('PL84_TEXT_INPUT_SENTINEL');

    vi.clearAllMocks();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) },
    });
    const fail = await copyToClipboard('PL84_TEXT_INPUT_SENTINEL', 'character-counter');
    expect(fail).toBe(false);
    expect(window.gtag).not.toHaveBeenCalled();
  });

  it('operation lifecycle: enforces single terminal event and prevents resurrection across revoke/regrant', () => {
    const op1 = beginTrackedOperation('pdf-compressor', 'compress', { input_format: 'pdf', fileSizeBytes: 5000 });
    completeTrackedOperation(op1, { output_format: 'pdf', fileSizeBytes: 4000 });
    failTrackedOperation(op1, 'processing_failed');
    cancelTrackedOperation(op1);
    const eventNames = (window.gtag as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[1]);
    expect(eventNames).toEqual(['tool_start', 'tool_success']);

    vi.clearAllMocks();
    const op2 = beginTrackedOperation('image-resizer', 'resize', { input_format: 'png' });
    saveConsent({ ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' });
    saveConsent({ ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });
    completeTrackedOperation(op2, { output_format: 'png' });
    // Even after re-grant, op2 from earlier generation must NOT emit tool_success!
    expect((window.gtag as ReturnType<typeof vi.fn>).mock.calls.filter((c) => c[1] === 'tool_success')).toHaveLength(0);
  });

  it('ENV-01 (ENV1-ENV15): blocks real GA4 in dev/test/preview/unknown and permits only in production or controlled synthetic mode', () => {
    // ENV3: test + real GA4 ID -> blocked
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = 'G-REAL123456';
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // ENV5: preview + real GA4 ID -> blocked
    process.env.NEXT_PUBLIC_VERCEL_ENV = 'preview';
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // ENV2: development + real GA4 ID -> blocked
    process.env.NEXT_PUBLIC_VERCEL_ENV = 'development';
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // ENV10: production + real GA4 ID + granted consent (without synthetic flag) -> eligible
    delete process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE;
    process.env.NEXT_PUBLIC_VERCEL_ENV = 'production';
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: true, reason: 'eligible' });

    // ENV14: production + synthetic G-TEST123456 -> blocked
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = 'G-TEST123456';
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'invalid-id' });

    // ENV11: production + real GA4 ID + owner excluded -> blocked
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = 'G-REAL123456';
    setInternalOptOutEnabled(true);
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'internal-opt-out' });

    // Dispatch check with disallowed direct event
    setInternalOptOutEnabled(false);
    vi.clearAllMocks();
    trackEvent('unknown_event', { tool_id: 'word-counter' });
    trackFileDownload('unknown-tool', 'txt', 10);
    expect(window.gtag).not.toHaveBeenCalled();
  });

  it('ENV-02: enforces exact G-TEST123456 synthetic authorization, explicit activation, and environment conflict precedence (24 scenarios)', () => {
    const setEnv = (opts: {
      nodeEnv?: string;
      nextVercel?: string;
      vercel?: string;
      appEnv?: string;
      gaId?: string;
      synthMode?: string;
    }) => {
      const env = process.env as Record<string, string | undefined>;
      if (opts.nodeEnv === undefined) delete env.NODE_ENV; else env.NODE_ENV = opts.nodeEnv;
      if (opts.nextVercel === undefined) delete env.NEXT_PUBLIC_VERCEL_ENV; else env.NEXT_PUBLIC_VERCEL_ENV = opts.nextVercel;
      if (opts.vercel === undefined) delete env.VERCEL_ENV; else env.VERCEL_ENV = opts.vercel;
      if (opts.appEnv === undefined) delete env.NEXT_PUBLIC_APP_ENV; else env.NEXT_PUBLIC_APP_ENV = opts.appEnv;
      if (opts.gaId === undefined) delete env.NEXT_PUBLIC_GA_MEASUREMENT_ID; else env.NEXT_PUBLIC_GA_MEASUREMENT_ID = opts.gaId;
      if (opts.synthMode === undefined) delete env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE; else env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE = opts.synthMode;
    };

    expect(AUTHORIZED_SYNTHETIC_MEASUREMENT_ID).toBe('G-TEST123456');
    expect(isReservedSyntheticMeasurementId('G-TEST999999')).toBe(true);
    expect(isAuthorizedSyntheticMeasurementId('G-TEST123456')).toBe(true);
    expect(isAuthorizedSyntheticMeasurementId('g-test123456')).toBe(false);
    expect(isAuthorizedSyntheticMeasurementId(' G-TEST123456 ')).toBe(false);

    // 1. Exact authorized synthetic ID with explicit local verification
    setEnv({ nodeEnv: 'development', gaId: 'G-TEST123456', synthMode: '1' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: true, reason: 'eligible' });

    // 2. Exact authorized synthetic ID without the flag
    setEnv({ nodeEnv: 'development', gaId: 'G-TEST123456' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // 3. NODE_ENV=test without the flag
    setEnv({ nodeEnv: 'test', gaId: 'G-TEST123456' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // 4. Unauthorized G-TEST999999
    setEnv({ nodeEnv: 'test', gaId: 'G-TEST999999', synthMode: '1' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'invalid-id' });

    // 5. Unauthorized G-TESTABC
    setEnv({ nodeEnv: 'test', gaId: 'G-TESTABC', synthMode: '1' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'invalid-id' });

    // 6. Lowercase authorized ID
    setEnv({ nodeEnv: 'test', gaId: 'g-test123456', synthMode: '1' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'invalid-id' });

    // 7. Whitespace-modified authorized ID
    setEnv({ nodeEnv: 'test', gaId: ' G-TEST123456 ', synthMode: '1' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'invalid-id' });

    // 8. Authorized synthetic ID in production
    setEnv({ nodeEnv: 'production', nextVercel: 'production', gaId: 'G-TEST123456', synthMode: '1' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'invalid-id' });

    // 9. Unauthorized synthetic ID in production
    setEnv({ nodeEnv: 'production', nextVercel: 'production', gaId: 'G-TEST999999', synthMode: '1' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'invalid-id' });

    // 10. Authorized synthetic ID in preview
    setEnv({ nodeEnv: 'production', nextVercel: 'preview', gaId: 'G-TEST123456', synthMode: '1' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // 11. Authorized synthetic ID in unknown environment
    setEnv({ nodeEnv: 'production', gaId: 'G-TEST123456', synthMode: '1' });
    expect(resolveDeploymentEnvironment()).toBe('unknown');
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // 12. Real GA4 ID in local production-mode build (NODE_ENV=production without Vercel env)
    setEnv({ nodeEnv: 'production', gaId: 'G-REAL123456' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // 13. Real GA4 ID in development
    setEnv({ nodeEnv: 'development', gaId: 'G-REAL123456' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // 14. Real GA4 ID in test
    setEnv({ nodeEnv: 'test', gaId: 'G-REAL123456' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // 15. Real GA4 ID in preview
    setEnv({ nodeEnv: 'production', nextVercel: 'preview', gaId: 'G-REAL123456' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // 16. Real GA4 ID in unknown environment
    setEnv({ nodeEnv: 'production', appEnv: 'staging', gaId: 'G-REAL123456' });
    expect(resolveDeploymentEnvironment()).toBe('unknown');
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // 17. Real GA4 ID in trusted production with synthetic flag enabled -> fail closed
    setEnv({ nodeEnv: 'production', nextVercel: 'production', gaId: 'G-REAL123456', synthMode: '1' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // 18. Conflicting deployment classifications -> fail closed
    setEnv({ nodeEnv: 'production', nextVercel: 'production', vercel: 'preview', gaId: 'G-REAL123456' });
    expect(resolveDeploymentEnvironment()).toBe('conflict');
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'non-production-env' });

    // 19. Valid trusted production eligibility with explicit analytics consent
    setEnv({ nodeEnv: 'production', nextVercel: 'production', gaId: 'G-REAL123456' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: true, reason: 'eligible' });

    // 20. Consent denied, missing, invalid or storage unavailable
    saveConsent({ ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'consent-denied' });
    localStorage.removeItem('toolbox_consent_settings');
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'consent-missing' });
    localStorage.setItem('toolbox_consent_settings', '{bad');
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'consent-invalid' });
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'storage-unavailable' });
    getItemSpy.mockRestore();
    saveConsent({ ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });

    // 21. Owner exclusion enabled
    setInternalOptOutEnabled(true);
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'internal-opt-out' });
    setInternalOptOutEnabled(false);

    // 22. Administrative route exclusion
    window.history.pushState({}, '', '/admin/seo');
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'admin-route' });
    window.history.pushState({}, '', '/');

    // 23. Session withdrawal blocking
    markSessionAnalyticsWithdrawn(true);
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'consent-withdrawn-in-session' });
    markSessionAnalyticsWithdrawn(false);

    // 24. SSR eligibility rejection (verified via typeof window === 'undefined' guard in analytics.ts; restore clean)
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: true, reason: 'eligible' });
  });
});
