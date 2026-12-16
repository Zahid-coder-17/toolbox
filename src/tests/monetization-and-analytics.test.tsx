import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AdSlot } from '@/components/ads/AdSense';
import {
  ConsentManager,
  saveConsent,
  getStoredConsent,
} from '@/components/consent/ConsentManager';
import {
  trackToolView,
  trackToolStart,
  trackToolSuccess,
  trackToolError,
  trackToolCancel,
  trackFileDownload,
  trackResultCopy,
  trackEvent,
} from '@/lib/analytics';
import DisclaimerPage from '@/app/(public)/disclaimer/page';
import PrivacyPage from '@/app/(public)/privacy/page';
import TermsPage from '@/app/(public)/terms/page';
import ContactPage from '@/app/(public)/contact/page';

describe('MONETIZATION, CONSENT & GA4 ANALYTICS SUITE', () => {
  beforeEach(() => {
    localStorage.clear();
    window.gtag = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('AdSlot Component & AdSense Readiness', () => {
    it('does not render fake advertisement placeholders when client or slot ID is missing', () => {
      const { container } = render(<AdSlot slotId={undefined} />);
      expect(container.firstChild).toBeNull();
      expect(screen.queryByLabelText(/advertisement/i)).not.toBeInTheDocument();
    });

    it('renders with clear visual separation and reserved dimensions when enabled, consented, and IDs are configured', () => {
      const originalClient = process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID;
      const originalEnabled = process.env.NEXT_PUBLIC_ADSENSE_ENABLED;
      process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID = 'ca-pub-9999999999999999';
      process.env.NEXT_PUBLIC_ADSENSE_ENABLED = 'true';
      saveConsent({
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'granted',
        analytics_storage: 'granted',
      });

      try {
        render(
          <AdSlot
            slotId="1234567890"
            layout="banner"
            className="test-ad-class"
          />
        );

        const aside = screen.getByLabelText(/advertisement/i);
        expect(aside).toBeInTheDocument();
        expect(aside.tagName).toBe('ASIDE');
        expect(screen.getByText(/ADVERTISEMENT/i)).toBeInTheDocument();

        const ins = aside.querySelector('ins.adsbygoogle');
        expect(ins).toBeInTheDocument();
        expect(ins).toHaveAttribute('data-ad-client', 'ca-pub-9999999999999999');
        expect(ins).toHaveAttribute('data-ad-slot', '1234567890');
      } finally {
        process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID = originalClient;
        if (originalEnabled === undefined) {
          delete process.env.NEXT_PUBLIC_ADSENSE_ENABLED;
        } else {
          process.env.NEXT_PUBLIC_ADSENSE_ENABLED = originalEnabled;
        }
      }
    });
  });

  describe('Consent Management & Google Consent Mode v2', () => {
    it('initializes and saves consent choices to localStorage and syncs with gtag', () => {
      saveConsent({
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'granted',
        analytics_storage: 'granted',
      });

      const stored = getStoredConsent();
      expect(stored).not.toBeNull();
      expect(stored?.ad_storage).toBe('granted');
      expect(stored?.ad_personalization).toBe('granted');

      // Verify gtag consent update call
      expect(window.gtag).toHaveBeenCalledWith(
        'consent',
        'update',
        expect.objectContaining({
          ad_storage: 'granted',
          ad_personalization: 'granted',
          analytics_storage: 'granted',
        })
      );
    });

    it('renders consent banner when no previous choice is recorded', () => {
      render(<ConsentManager />);
      expect(screen.getByRole('region', { name: /cookie & privacy consent/i })).toBeInTheDocument();
      expect(screen.getByText(/Accept All/i)).toBeInTheDocument();
      expect(screen.getByText(/Reject Non-Essential/i)).toBeInTheDocument();
      expect(screen.getByText(/Customize Options/i)).toBeInTheDocument();
    });

    it('rejects non-essential cookies and stores denied consent', () => {
      render(<ConsentManager />);
      const rejectBtn = screen.getByRole('button', { name: /reject non-essential/i });
      fireEvent.click(rejectBtn);

      const stored = getStoredConsent();
      expect(stored?.ad_storage).toBe('denied');
      expect(stored?.ad_personalization).toBe('denied');
      expect(stored?.analytics_storage).toBe('denied');

      // Banner should close
      expect(screen.queryByRole('region', { name: /cookie & privacy consent/i })).not.toBeInTheDocument();
    });

    it('opens customize options and saves selective consent', () => {
      render(<ConsentManager />);
      const customizeBtn = screen.getByRole('button', { name: /customize options/i });
      fireEvent.click(customizeBtn);

      expect(screen.getByText(/Performance & Analytics \(GA4\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Personalized Advertising \(Google AdSense\)/i)).toBeInTheDocument();

      const saveBtn = screen.getByRole('button', { name: /save preferences/i });
      fireEvent.click(saveBtn);

      expect(getStoredConsent()).not.toBeNull();
    });
  });

  describe('GA4 Events Integration (7/7 Events)', () => {
    const origGaId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    const origSynthMode = process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE;
    beforeEach(() => {
      process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = 'G-TEST123456';
      process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE = '1';
      saveConsent({
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      });
      vi.clearAllMocks();
    });
    afterEach(() => {
      if (origGaId === undefined) delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
      else process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = origGaId;
      if (origSynthMode === undefined) delete process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE;
      else process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE = origSynthMode;
    });

    it('1. trackToolView: sends canonical tool view event without sensitive payloads', () => {
      trackToolView('word-counter');
      expect(window.gtag).toHaveBeenCalledWith('event', 'tool_view', {
        tool_id: 'word-counter',
        tool_category: 'text',
      });
    });

    it('2. trackToolStart: records tool initiation with bounded metadata', () => {
      trackToolStart('pdf-compressor', { operation: 'compress', input_format: 'pdf', fileSizeBytes: 204800 });
      expect(window.gtag).toHaveBeenCalledWith('event', 'tool_start', {
        tool_id: 'pdf-compressor',
        tool_category: 'pdf',
        operation: 'compress',
        input_format: 'pdf',
        file_size_bucket: '100kb_to_under_1mb',
      });
    });

    it('3. trackToolSuccess: records duration bucket and completion', () => {
      trackToolSuccess('image-compressor', { operation: 'compress', durationMs: 142.6 });
      expect(window.gtag).toHaveBeenCalledWith('event', 'tool_success', {
        tool_id: 'image-compressor',
        tool_category: 'image',
        operation: 'compress',
        duration_bucket: '100ms_to_under_500ms',
      });
    });

    it('4. trackToolError: uses standardized error code without raw exception text', () => {
      trackToolError('pdf-splitter', 'decode_failed', { operation: 'split' });
      expect(window.gtag).toHaveBeenCalledWith('event', 'tool_error', {
        tool_id: 'pdf-splitter',
        tool_category: 'pdf',
        operation: 'split',
        error_code: 'decode_failed',
      });
    });

    it('5. trackFileDownload: captures canonical tool_id, format, and size bucket without filename', () => {
      trackFileDownload('pdf-merger', 'pdf', 102400);
      expect(window.gtag).toHaveBeenCalledWith('event', 'file_download', {
        tool_id: 'pdf-merger',
        tool_category: 'pdf',
        output_format: 'pdf',
        file_size_bucket: '100kb_to_under_1mb',
      });
    });

    it('6. trackToolCancel: records explicit cancellation safely', () => {
      trackToolCancel('pdf-compressor', { operation: 'compress', durationMs: 600 });
      expect(window.gtag).toHaveBeenCalledWith('event', 'tool_cancel', {
        tool_id: 'pdf-compressor',
        tool_category: 'pdf',
        operation: 'compress',
        duration_bucket: '500ms_to_under_1s',
      });
    });

    it('7. trackResultCopy: records copy attribution without copied content', () => {
      trackResultCopy('json-formatter');
      expect(window.gtag).toHaveBeenCalledWith('event', 'result_copy', {
        tool_id: 'json-formatter',
        tool_category: 'text',
      });
    });

    it('rejects unapproved events and arbitrary raw parameters at runtime', () => {
      trackEvent('test_payload_guard', {
        safe_param: 'test',
        huge_param: 'A'.repeat(500),
      });
      trackEvent('tool_view', {
        tool_id: 'word-counter',
        search_term: 'PL84_RAW_SEARCH_SENTINEL',
      });

      expect(window.gtag).not.toHaveBeenCalled();
    });
  });

  describe('Legal, Privacy, Terms, Contact & Disclaimer Pages', () => {
    it('renders Disclaimer page with financial and advertising disclosures', () => {
      render(<DisclaimerPage />);
      expect(screen.getByRole('heading', { level: 1, name: /disclaimer/i })).toBeInTheDocument();
      expect(screen.getByText(/Not Certified Financial or Legal Advice/i)).toBeInTheDocument();
      expect(screen.getByText(/Third-Party Advertising & Monetization Disclosure/i)).toBeInTheDocument();
    });

    it('renders Privacy page with Basic Consent Mode disclosures and Manage Consent button', () => {
      render(<PrivacyPage />);
      expect(screen.getByRole('heading', { level: 1, name: /privacy policy/i })).toBeInTheDocument();
      expect(screen.getByText(/Zero-Upload Architecture/i)).toBeInTheDocument();
      expect(screen.getAllByText(/explicit analytics consent/i).length).toBeGreaterThan(0);
      expect(screen.getByRole('button', { name: /manage cookie & advertising preferences/i })).toBeInTheDocument();
    });

    it('renders Terms of Service page', () => {
      render(<TermsPage />);
      expect(screen.getByRole('heading', { level: 1, name: /terms of service/i })).toBeInTheDocument();
      expect(screen.getByText(/Permitted Use/i)).toBeInTheDocument();
      expect(screen.getByText(/Disclaimer of Warranties/i)).toBeInTheDocument();
    });

    it('renders Contact page and handles submission', () => {
      render(<ContactPage />);
      expect(screen.getByRole('heading', { level: 1, name: /contact & feedback/i })).toBeInTheDocument();

      const nameInput = screen.getByLabelText(/your name/i);
      const emailInput = screen.getByLabelText(/email address/i);
      const messageInput = screen.getByLabelText(/message \/ feedback/i);

      fireEvent.change(nameInput, { target: { value: 'Alex' } });
      fireEvent.change(emailInput, { target: { value: 'alex@example.com' } });
      fireEvent.change(messageInput, { target: { value: 'Great suite of tools!' } });

      const submitBtn = screen.getByRole('button', { name: /submit feedback/i });
      fireEvent.click(submitBtn);

      expect(screen.getByText(/Message Received!/i)).toBeInTheDocument();
    });
  });
});
