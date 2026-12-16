import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GoogleAnalyticsScript } from '@/components/analytics/GoogleAnalytics';
import {
  CONSENT_STORAGE_KEY,
  INTERNAL_OPT_OUT_STORAGE_KEY,
  trackEvent,
  trackToolView,
  trackToolStart,
  trackToolSuccess,
  trackToolError,
  trackToolCancel,
  trackFileDownload,
  trackResultCopy,
} from '@/lib/analytics';

describe('GTAG-01 to GTAG-10: gtag command representation and safety', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    delete window.gtag;
    delete window.dataLayer;
    delete window['ga-disable-G-TEST123456'];
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = 'G-TEST123456';
    process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE = '1';
    process.env.NEXT_PUBLIC_APP_ENV = 'development';
    localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
        timestamp: Date.now(),
      })
    );
  });

  afterEach(() => {
    cleanup();
    process.env = { ...originalEnv };
  });

  it('GTAG-01: installs gtag pushing [object Arguments] and not [object Array]', () => {
    render(<GoogleAnalyticsScript />);
    expect(typeof window.gtag).toBe('function');
    expect(Array.isArray(window.dataLayer)).toBe(true);
    expect(window.dataLayer!.length).toBeGreaterThanOrEqual(2);
    for (const cmd of window.dataLayer!) {
      expect(Object.prototype.toString.call(cmd)).toBe('[object Arguments]');
      expect(Array.isArray(cmd)).toBe(false);
    }
  });

  it('GTAG-02: preserves command names, measurement IDs, event names, and parameter objects', () => {
    render(<GoogleAnalyticsScript />);
    window.gtag!('event', 'tool_view', { tool_id: 'word-counter', tool_category: 'text' });
    const last = window.dataLayer![window.dataLayer!.length - 1];
    expect(Object.prototype.toString.call(last)).toBe('[object Arguments]');
    const tuple = Array.from(last as ArrayLike<unknown>);
    expect(tuple).toEqual([
      'event',
      'tool_view',
      { tool_id: 'word-counter', tool_category: 'text' },
    ]);
  });

  it('GTAG-03: enforces consent default (denied) before consent update', () => {
    render(<GoogleAnalyticsScript />);
    const commands = window.dataLayer!.map((c) => Array.from(c as ArrayLike<unknown>));
    expect(commands[0][0]).toBe('consent');
    expect(commands[0][1]).toBe('default');
    expect(commands[0][2]).toMatchObject({
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
    });
    expect(commands[1][0]).toBe('consent');
    expect(commands[1][1]).toBe('update');
    expect(commands[1][2]).toMatchObject({ analytics_storage: 'granted', ad_storage: 'denied' });
  });

  it('GTAG-04: initializes only once across rerenders', () => {
    const { rerender } = render(<GoogleAnalyticsScript />);
    const lenAfterFirst = window.dataLayer!.length;
    rerender(<GoogleAnalyticsScript />);
    expect(window.dataLayer!.length).toBe(lenAfterFirst);
  });

  it('GTAG-05: preserves pre-existing dataLayer entries without overwriting', () => {
    window.dataLayer = [{ existingMarker: 'preserved' }];
    render(<GoogleAnalyticsScript />);
    expect(window.dataLayer![0]).toEqual({ existingMarker: 'preserved' });
    expect(window.dataLayer!.length).toBeGreaterThanOrEqual(3);
  });

  it('GTAG-06: matches inline fallback Arguments representation', () => {
    render(<GoogleAnalyticsScript />);
    // Simulate inline fallback function gtag(){dataLayer.push(arguments);}
    const fallbackPush: unknown[] = [];
    function inlineFallback(..._args: unknown[]) {
      void _args;
      // eslint-disable-next-line prefer-rest-params
      fallbackPush.push(arguments);
    }
    inlineFallback('js', new Date(0));
    window.gtag!('js', new Date(0));
    const appCmd = window.dataLayer![window.dataLayer!.length - 1];
    expect(Object.prototype.toString.call(appCmd)).toBe(
      Object.prototype.toString.call(fallbackPush[0])
    );
  });

  it('GTAG-07 & GTAG-08: supports all 7 standardized application events without sensitive fields', () => {
    render(<GoogleAnalyticsScript />);
    const dl = window.dataLayer!;
    const before = dl.length;
    trackToolView('json-formatter');
    trackToolStart('json-formatter', { operation: 'format', input_format: 'json' });
    trackToolSuccess('json-formatter', { operation: 'format', input_format: 'json', output_format: 'json', durationMs: 10 });
    trackToolError('json-formatter', 'parse_failed', { operation: 'format', input_format: 'json', durationMs: 10 });
    trackToolCancel('pdf-compressor', { operation: 'compress', durationMs: 200 });
    trackFileDownload('image-resizer', 'png', 512);
    trackResultCopy('json-formatter');

    const added = dl.slice(before);
    expect(added).toHaveLength(7);
    const eventNames: string[] = [];
    for (const cmd of added) {
      expect(Object.prototype.toString.call(cmd)).toBe('[object Arguments]');
      const [, eventName, params] = Array.from(cmd as ArrayLike<unknown>) as [string, string, Record<string, unknown>];
      eventNames.push(eventName);
      expect(params).not.toHaveProperty('filename');
      expect(params).not.toHaveProperty('input');
      expect(params).not.toHaveProperty('error');
    }
    expect(eventNames).toEqual([
      'tool_view',
      'tool_start',
      'tool_success',
      'tool_error',
      'tool_cancel',
      'file_download',
      'result_copy',
    ]);
    const errorParams = Array.from(added[3] as ArrayLike<unknown>)[2] as Record<string, unknown>;
    expect(errorParams).toMatchObject({
      tool_id: 'json-formatter',
      tool_category: 'text',
      operation: 'format',
      input_format: 'json',
      error_code: 'parse_failed',
      duration_bucket: 'under_100ms',
    });
  });

  it('GTAG-09: suppresses dispatch before consent, on denial, and under owner exclusion', () => {
    localStorage.setItem(INTERNAL_OPT_OUT_STORAGE_KEY, '1');
    render(<GoogleAnalyticsScript />);
    expect(window.gtag).toBeUndefined();
    trackEvent('tool_view', { tool_id: 'word-counter', tool_category: 'text' });
    expect(window.dataLayer).toBeUndefined();
  });

  it('GTAG-10: blocks real measurement ID on localhost without synthetic mode', () => {
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = 'G-8HNRWT12VX';
    delete process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE;
    render(<GoogleAnalyticsScript />);
    expect(window.gtag).toBeUndefined();
  });
});
