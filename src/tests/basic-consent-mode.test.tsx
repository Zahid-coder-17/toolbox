import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, screen, act } from '@testing-library/react';
import {
  CONSENT_STORAGE_KEY,
  markSessionAnalyticsWithdrawn,
  parseValidatedConsentSettings,
  readAnalyticsConsentState,
  resolvePublicAnalyticsEligibility,
  setInternalOptOutEnabled,
  trackEvent,
  trackToolView,
  trackFileDownload,
  isAnalyticsActive,
} from '@/lib/analytics';
import { GoogleAnalyticsScript } from '@/components/analytics/GoogleAnalytics';
import { ConsentManager, saveConsent, getStoredConsent } from '@/components/consent/ConsentManager';

vi.mock('next/script', () => ({
  default: (props: Record<string, unknown>) => (
    <div data-testid="mock-ga-script" id={props.id as string} data-src={props.src as string} />
  ),
}));

describe('PL-8.3A: BASIC CONSENT MODE SUITE', () => {
  const origGaId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  const origSynthMode = process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE;

  beforeEach(() => {
    localStorage.clear();
    markSessionAnalyticsWithdrawn(false);
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = 'G-TEST123456';
    process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE = '1';
    delete window.gtag;
    delete window.dataLayer;
    delete window['ga-disable-G-TEST123456'];
  });

  afterEach(() => {
    markSessionAnalyticsWithdrawn(false);
    if (origGaId === undefined) delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    else process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = origGaId;
    if (origSynthMode === undefined) delete process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE;
    else process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE = origSynthMode;
    vi.restoreAllMocks();
  });

  it('1. validates consent state strictly and fails closed on invalid or inaccessible storage', () => {
    expect(readAnalyticsConsentState()).toEqual({ state: 'no-decision', ok: true, settings: null });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'consent-missing' });

    localStorage.setItem(CONSENT_STORAGE_KEY, '{bad-json');
    expect(readAnalyticsConsentState().state).toBe('invalid');
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'consent-invalid' });
    expect(getStoredConsent()).toBeNull();

    localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify({ ad_storage: 'granted' }));
    expect(parseValidatedConsentSettings(localStorage.getItem(CONSENT_STORAGE_KEY)).state).toBe('invalid');
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'consent-invalid' });

    localStorage.setItem(CONSENT_STORAGE_KEY, 'true');
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'consent-invalid' });

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'storage-unavailable' });
  });

  it('2. blocks GA4 scripts and custom events before explicit analytics consent and never replays pre-consent events', () => {
    expect(renderToString(<GoogleAnalyticsScript />)).toBe('');
    const { queryAllByTestId, rerender } = render(<GoogleAnalyticsScript />);
    expect(queryAllByTestId('mock-ga-script')).toHaveLength(0);
    expect(isAnalyticsActive()).toBe(false);

    trackToolView('character-counter');
    trackEvent('tool_search', { tool_id: 'character-counter', search_term: 'PL83A_PRECONSENT_SEARCH_SENTINEL' });
    trackFileDownload('pdf-compressor', 'pdf', 512);
    expect(window.dataLayer).toBeUndefined();

    let res!: { ok: boolean; error?: string };
    act(() => {
      res = saveConsent({
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      });
    });
    expect(res.ok).toBe(true);
    rerender(<GoogleAnalyticsScript />);

    expect(queryAllByTestId('mock-ga-script')).toHaveLength(2);
    expect(isAnalyticsActive()).toBe(true);
    const dlString = JSON.stringify(window.dataLayer || []);
    expect(dlString).not.toContain('PL83A_PRECONSENT_SEARCH_SENTINEL');
    expect(dlString).not.toContain('PL83A_PRECONSENT_EVENT_SENTINEL');
  });

  it('3. enforces owner exclusion precedence over granted consent and missing/invalid measurement IDs', () => {
    saveConsent({
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      analytics_storage: 'granted',
    });
    setInternalOptOutEnabled(true);
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'internal-opt-out' });

    const { queryAllByTestId } = render(<GoogleAnalyticsScript />);
    expect(queryAllByTestId('mock-ga-script')).toHaveLength(0);
    trackEvent('custom_test', { sentinel: 'PL83A_OWNER_EXCLUDED_SENTINEL' });
    expect(window.dataLayer).toBeUndefined();

    setInternalOptOutEnabled(false);
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = '';
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'unconfigured' });
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = 'INVALID-ID';
    expect(resolvePublicAnalyticsEligibility()).toEqual({ eligible: false, reason: 'invalid-id' });
  });

  it('4. suppresses dispatch and reloads safely on persisted withdrawal, but avoids reload loop if persistence fails', () => {
    saveConsent({
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      analytics_storage: 'granted',
    });

    const reloadSpy = vi.fn();
    const origLoc = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...origLoc, reload: reloadSpy },
    });

    const { rerender } = render(<GoogleAnalyticsScript />);
    expect(isAnalyticsActive()).toBe(true);

    // Simulate failed persistence during withdrawal
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceeded');
    });
    let failed!: { ok: boolean; error?: string };
    act(() => {
      failed = saveConsent({
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
      });
    });
    expect(failed.ok).toBe(false);
    expect(window['ga-disable-G-TEST123456']).toBe(true);
    rerender(<GoogleAnalyticsScript />);
    expect(isAnalyticsActive()).toBe(false);
    // Must NOT reload into the older granted-consent record in localStorage!
    expect(reloadSpy).toHaveBeenCalledTimes(0);

    // Restore storage and perform durable withdrawal
    vi.restoreAllMocks();
    let okWithdraw!: { ok: boolean; error?: string };
    act(() => {
      okWithdraw = saveConsent({
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
      });
    });
    expect(okWithdraw.ok).toBe(true);
    rerender(<GoogleAnalyticsScript />);
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    Object.defineProperty(window, 'location', {
      configurable: true,
      value: origLoc,
    });
  });

  it('5. displays storage failure alert in ConsentManager when saveConsent fails', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('StorageBlocked');
    });
    render(<ConsentManager />);
    fireEvent.click(screen.getByRole('button', { name: /reject non-essential/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/browser storage is unavailable/i);
  });

  it('6. reacts to cross-tab storage removal of consent settings', () => {
    saveConsent({
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'granted',
    });

    const reloadSpy = vi.fn();
    const origLoc = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...origLoc, reload: reloadSpy },
    });

    const { queryAllByTestId } = render(<GoogleAnalyticsScript />);
    expect(queryAllByTestId('mock-ga-script')).toHaveLength(2);

    localStorage.removeItem(CONSENT_STORAGE_KEY);
    fireEvent(window, new StorageEvent('storage', { key: CONSENT_STORAGE_KEY }));

    expect(queryAllByTestId('mock-ga-script')).toHaveLength(0);
    expect(window['ga-disable-G-TEST123456']).toBe(true);
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    Object.defineProperty(window, 'location', {
      configurable: true,
      value: origLoc,
    });
  });

  it('7. CUI-01..CUI-08: renders advertising-disabled wording, non-interactive ad status, and persists denied ad signals', () => {
    delete process.env.NEXT_PUBLIC_ADSENSE_ENABLED;
    render(<ConsentManager />);

    expect(screen.getByText(/Advertising is currently disabled on ToolBox\./i)).toBeInTheDocument();
    expect(screen.queryByText(/support our free services via Google AdSense/i)).not.toBeInTheDocument();

    // CUI-05: Accept Analytics
    fireEvent.click(screen.getByRole('button', { name: 'Accept Analytics' }));
    expect(getStoredConsent()).toMatchObject({
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });

    // CUI-03, CUI-04, CUI-07, CUI-08: Customize Options when advertising is disabled
    localStorage.clear();
    render(<ConsentManager />);
    fireEvent.click(screen.getAllByRole('button', { name: /Customize Options/i })[0]);
    expect(screen.getByText('Advertising (Currently Disabled)')).toBeInTheDocument();
    expect(screen.getByText('Advertising is not currently active on ToolBox.')).toBeInTheDocument();
    expect(screen.getByText('Disabled')).toBeInTheDocument();
    // Only 1 checkbox (Analytics), no interactive advertising checkbox
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);

    // Save with analytics enabled
    fireEvent.click(screen.getByRole('button', { name: 'Save Preferences' }));
    expect(getStoredConsent()).toMatchObject({
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });

    // Save with analytics disabled
    localStorage.clear();
    render(<ConsentManager />);
    fireEvent.click(screen.getAllByRole('button', { name: /Customize Options/i })[0]);
    const analyticsCheckbox = screen.getAllByRole('checkbox')[0] as HTMLInputElement;
    if (analyticsCheckbox.checked) fireEvent.click(analyticsCheckbox);
    fireEvent.click(screen.getAllByRole('button', { name: 'Save Preferences' })[0]);
    expect(getStoredConsent()).toMatchObject({
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    });
  });

  it('8. CUI-09..CUI-11 & CUI-18: preserves existing stored consent without rewriting and preserves AdSense UI when mocked enabled', () => {
    // CUI-11: Existing stored ad_storage='granted' is NOT silently rewritten on load
    saveConsent({
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      analytics_storage: 'granted',
    });
    const before = localStorage.getItem(CONSENT_STORAGE_KEY);
    render(<ConsentManager />);
    expect(screen.queryByRole('region', { name: 'Cookie & Privacy Consent' })).not.toBeInTheDocument();
    expect(localStorage.getItem(CONSENT_STORAGE_KEY)).toBe(before);

    // CUI-18: Mocked advertising-enabled configuration preserves AdSense controls
    localStorage.clear();
    const origAd = process.env.NEXT_PUBLIC_ADSENSE_ENABLED;
    process.env.NEXT_PUBLIC_ADSENSE_ENABLED = 'true';
    try {
      render(<ConsentManager />);
      expect(screen.getByRole('button', { name: 'Accept All' })).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Customize Options/i }));
      expect(screen.getByText('Personalized Advertising (Google AdSense)')).toBeInTheDocument();
      expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    } finally {
      if (origAd === undefined) delete process.env.NEXT_PUBLIC_ADSENSE_ENABLED;
      else process.env.NEXT_PUBLIC_ADSENSE_ENABLED = origAd;
    }
  });
});
