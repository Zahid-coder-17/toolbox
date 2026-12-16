import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  INTERNAL_OPT_OUT_STORAGE_KEY,
  INTERNAL_OPT_OUT_ENABLED_VALUE,
  readInternalOptOutState,
  setInternalOptOutEnabled,
  resolvePublicAnalyticsEligibility,
  trackEvent,
  trackToolView,
  trackFileDownload,
  isAnalyticsActive,
} from '@/lib/analytics';
import { GoogleAnalyticsScript } from '@/components/analytics/GoogleAnalytics';
import { InternalTestingModeControl } from '@/components/admin/InternalTestingModeControl';

vi.mock('next/script', () => ({
  default: (props: Record<string, unknown>) => (
    <div data-testid="mock-ga-script" id={props.id as string} data-src={props.src as string} />
  ),
}));

describe('PL-8.3: OWNER AND INTERNAL TRAFFIC EXCLUSION SUITE', () => {
  const origGaId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  const origSynthMode = process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE;

  beforeEach(() => {
    localStorage.clear();
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = 'G-TEST123456';
    process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE = '1';
    window.gtag = vi.fn();
  });

  afterEach(() => {
    if (origGaId === undefined) delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    else process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = origGaId;
    if (origSynthMode === undefined) delete process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE;
    else process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE = origSynthMode;
    vi.restoreAllMocks();
  });

  describe('Browser-Local Preference Contract', () => {
    it('defaults to disabled when storage key is absent and requires explicit analytics consent under Basic Consent Mode', () => {
      expect(readInternalOptOutState()).toEqual({ state: 'disabled', ok: true });
      expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'consent-missing' });
      localStorage.setItem(
        'toolbox_consent_settings',
        JSON.stringify({
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
          analytics_storage: 'granted',
        })
      );
      expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: true, reason: 'eligible' });
    });

    it('enables and disables reversibly without storing PII', () => {
      localStorage.setItem(
        'toolbox_consent_settings',
        JSON.stringify({
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
          analytics_storage: 'granted',
        })
      );
      const en = setInternalOptOutEnabled(true);
      expect(en).toEqual({ ok: true, state: 'enabled' });
      expect(localStorage.getItem(INTERNAL_OPT_OUT_STORAGE_KEY)).toBe(INTERNAL_OPT_OUT_ENABLED_VALUE);
      expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'internal-opt-out' });

      const dis = setInternalOptOutEnabled(false);
      expect(dis).toEqual({ ok: true, state: 'disabled' });
      expect(localStorage.getItem(INTERNAL_OPT_OUT_STORAGE_KEY)).toBeNull();
      expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: true, reason: 'eligible' });
    });

    it('uses privacy-preserving fallback on invalid preference values or storage read/write errors', () => {
      localStorage.setItem(INTERNAL_OPT_OUT_STORAGE_KEY, 'corrupt-value');
      expect(readInternalOptOutState()).toEqual({ state: 'storage-error', ok: false });
      expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'storage-unavailable' });

      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('SecurityError');
      });
      expect(readInternalOptOutState()).toEqual({ state: 'storage-error', ok: false });
      expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'storage-unavailable' });

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
      const res = setInternalOptOutEnabled(true);
      expect(res.ok).toBe(false);
      expect(res.state).toBe('storage-error');
    });
  });

  describe('Pre-Initialization Timing & Custom Event Exclusion', () => {
    it('renders empty SSR output so preference resolves before GA4 scripts mount', () => {
      expect(renderToString(<GoogleAnalyticsScript />)).toBe('');
    });

    it('mounts GA4 scripts for ordinary eligible visitors with analytics consent and suppresses for excluded owners', () => {
      localStorage.setItem(
        'toolbox_consent_settings',
        JSON.stringify({
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
          analytics_storage: 'granted',
        })
      );
      const { queryAllByTestId, rerender } = render(<GoogleAnalyticsScript />);
      expect(queryAllByTestId('mock-ga-script')).toHaveLength(2);
      expect(isAnalyticsActive()).toBe(true);

      const reloadSpy = vi.fn();
      const origLoc = window.location;
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...origLoc, reload: reloadSpy },
      });

      setInternalOptOutEnabled(true);
      rerender(<GoogleAnalyticsScript />);
      expect(queryAllByTestId('mock-ga-script')).toHaveLength(0);
      expect(isAnalyticsActive()).toBe(false);
      expect(reloadSpy).toHaveBeenCalledTimes(1);

      Object.defineProperty(window, 'location', {
        configurable: true,
        value: origLoc,
      });
    });

    it('suppresses all custom analytics and sentinel values when excluded', () => {
      setInternalOptOutEnabled(true);
      trackToolView('character-counter');
      trackFileDownload('pdf-compressor', 'pdf', 1024);
      trackEvent('tool_view', { tool_id: 'character-counter' });

      expect(window.gtag).not.toHaveBeenCalled();
    });
  });

  describe('Admin Owner Settings UI (InternalTestingModeControl)', () => {
    it('toggles Internal testing mode cleanly and reports storage errors without falsely showing Enabled', () => {
      render(<InternalTestingModeControl />);
      const statusBadge = screen.getByTestId('internal-testing-status');
      expect(statusBadge).toHaveTextContent('Disabled');

      fireEvent.click(screen.getByRole('button', { name: 'Enable' }));
      expect(statusBadge).toHaveTextContent('Enabled');
      expect(screen.getByRole('status')).toHaveTextContent(/enabled for this browser/i);

      fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
      expect(statusBadge).toHaveTextContent('Disabled');
      expect(screen.getByRole('status')).toHaveTextContent(/disabled/i);

      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('Blocked');
      });
      fireEvent.click(screen.getByRole('button', { name: 'Enable' }));
      expect(statusBadge).not.toHaveTextContent('Enabled');
      expect(screen.getByRole('status')).toHaveTextContent(/blocked|unavailable/i);
    });
  });
});
