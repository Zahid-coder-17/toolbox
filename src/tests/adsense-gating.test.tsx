import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import {
  AdSenseScript,
  AdSlot,
  isAdSenseEnabled,
  getAdSenseClientId,
  hasAdvertisingConsent,
} from '@/components/ads/AdSense';
import { saveConsent } from '@/components/consent/ConsentManager';

vi.mock('next/script', () => ({
  default: (props: Record<string, unknown>) => (
    <div
      data-testid="mock-next-script"
      id={props.id as string}
      data-src={props.src as string}
      data-strategy={props.strategy as string}
    />
  ),
}));

describe('PL-4.1: ADSENSE GATING, CONSENT & DEDUPLICATION SUITE', () => {
  const originalEnabled = process.env.NEXT_PUBLIC_ADSENSE_ENABLED;
  const originalClient = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID;

  beforeEach(() => {
    localStorage.clear();
    delete process.env.NEXT_PUBLIC_ADSENSE_ENABLED;
    delete process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID;
    window.gtag = vi.fn();
    delete (window as unknown as Record<string, unknown>).adsbygoogle;
  });

  afterEach(() => {
    if (originalEnabled === undefined) delete process.env.NEXT_PUBLIC_ADSENSE_ENABLED;
    else process.env.NEXT_PUBLIC_ADSENSE_ENABLED = originalEnabled;
    if (originalClient === undefined) delete process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID;
    else process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID = originalClient;
    vi.restoreAllMocks();
  });

  describe('Activation Flag (Disabled by Default)', () => {
    it.each([undefined, '', 'false', '0', '1', 'yes', 'TRUE', ' true ', 'enabled'])(
      'disables advertising for flag value: %j',
      (val) => {
        if (val === undefined) delete process.env.NEXT_PUBLIC_ADSENSE_ENABLED;
        else process.env.NEXT_PUBLIC_ADSENSE_ENABLED = val;
        expect(isAdSenseEnabled()).toBe(false);
      }
    );

    it('permits eligibility only for exact string "true"', () => {
      process.env.NEXT_PUBLIC_ADSENSE_ENABLED = 'true';
      expect(isAdSenseEnabled()).toBe(true);
    });

    it('fails closed for invalid publisher IDs', () => {
      expect(getAdSenseClientId('invalid')).toBeNull();
      expect(getAdSenseClientId('')).toBeNull();
      expect(getAdSenseClientId('ca-pub-abc')).toBeNull();
      expect(getAdSenseClientId('ca-pub-6319866397206659')).toBe('ca-pub-6319866397206659');
    });
  });

  describe('Consent Gating Matrix', () => {
    it('blocks AdSenseScript and AdSlot when disabled even if all consent is granted', () => {
      saveConsent({
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'granted',
        analytics_storage: 'granted',
      });
      const { container: s } = render(<AdSenseScript />);
      const { container: a } = render(<AdSlot slotId="1234567890" />);
      expect(s.firstChild).toBeNull();
      expect(a.firstChild).toBeNull();
      expect((window as unknown as Record<string, unknown>).adsbygoogle).toBeUndefined();
    });

    it('blocks AdSenseScript and AdSlot when enabled without consent choice', () => {
      process.env.NEXT_PUBLIC_ADSENSE_ENABLED = 'true';
      const { container: s } = render(<AdSenseScript />);
      const { container: a } = render(<AdSlot slotId="1234567890" />);
      expect(s.firstChild).toBeNull();
      expect(a.firstChild).toBeNull();
    });

    it('blocks advertising when consent is rejected or analytics-only', () => {
      process.env.NEXT_PUBLIC_ADSENSE_ENABLED = 'true';
      expect(
        hasAdvertisingConsent({
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
          analytics_storage: 'granted',
        })
      ).toBe(false);

      saveConsent({
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      });

      const { container: s } = render(<AdSenseScript />);
      const { container: a } = render(<AdSlot slotId="1234567890" />);
      expect(s.firstChild).toBeNull();
      expect(a.firstChild).toBeNull();
    });

    it('renders exactly one canonical script when enabled and all ad consents granted, and unmounts on withdrawal', () => {
      process.env.NEXT_PUBLIC_ADSENSE_ENABLED = 'true';
      saveConsent({
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'granted',
        analytics_storage: 'granted',
      });

      const { queryAllByTestId, rerender } = render(
        <React.StrictMode>
          <AdSenseScript />
        </React.StrictMode>
      );
      expect(queryAllByTestId('mock-next-script')).toHaveLength(1);
      expect(queryAllByTestId('mock-next-script')[0]).toHaveAttribute('id', 'adsense-init');

      // Rerender must not duplicate
      rerender(
        <React.StrictMode>
          <AdSenseScript />
        </React.StrictMode>
      );
      expect(queryAllByTestId('mock-next-script')).toHaveLength(1);

      // Withdraw consent -> unmounts script node immediately
      act(() => {
        saveConsent({
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
          analytics_storage: 'granted',
        });
      });
      expect(queryAllByTestId('mock-next-script')).toHaveLength(0);
    });

    it('produces deterministic empty SSR output (no hydration mismatch)', () => {
      process.env.NEXT_PUBLIC_ADSENSE_ENABLED = 'true';
      expect(renderToString(<AdSenseScript />)).toBe('');
      expect(renderToString(<AdSlot slotId="1234567890" />)).toBe('');
    });
  });

  describe('Root Layout Canonical Loader Check', () => {
    it('removes the duplicate unconditional AdSense <head> script from layout.tsx', () => {
      const layoutPath = path.join(process.cwd(), 'src', 'app', '(public)', 'layout.tsx');
      const layoutSrc = fs.readFileSync(layoutPath, 'utf8');
      expect(layoutSrc).not.toContain('pagead2.googlesyndication.com');
      expect(layoutSrc).toContain('<AdSenseScript />');
    });
  });
});
