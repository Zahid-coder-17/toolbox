import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('PL-8.2: ADMINISTRATIVE ANALYTICS ISOLATION SUITE', () => {
  it('removes any shared root src/app/layout.tsx above (public) and (admin)', () => {
    const sharedRoot = path.join(process.cwd(), 'src', 'app', 'layout.tsx');
    expect(fs.existsSync(sharedRoot)).toBe(false);
  });

  it('admin root layout excludes GA4, gtag, ConsentManager, and AdSense and enforces noindex + no-referrer', async () => {
    const mod = await import('@/app/(admin)/layout');
    expect(mod.metadata.robots).toEqual({ index: false, follow: false });
    expect(mod.metadata.referrer).toBe('no-referrer');

    const html = renderToStaticMarkup(
      <mod.default>
        <div>Admin Content</div>
      </mod.default>
    );
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('Admin Content');
    expect(html).not.toContain('googletagmanager.com');
    expect(html).not.toContain('google-consent-default');
    expect(html).not.toContain('google-analytics-init');
    expect(html).not.toContain('adsbygoogle');
    expect(html).not.toContain('adsense-init');
    expect(html).not.toContain('Privacy &amp; Cookie Preferences');
  });

  it('admin layout source never imports analytics, consent, or ad modules', () => {
    const adminLayoutPath = path.join(process.cwd(), 'src', 'app', '(admin)', 'layout.tsx');
    const src = fs.readFileSync(adminLayoutPath, 'utf8');
    expect(src).not.toMatch(/from\s+['"]@\/components\/(analytics|ads|consent)/);
    expect(src).not.toMatch(/<(GoogleAnalyticsScript|AdSenseScript|ConsentManager|ToolAnalyticsTracker)/);
  });

  it('public root layout preserves GA4, ConsentManager, AdSenseScript, and indexable robots', async () => {
    const mod = await import('@/app/(public)/layout');
    expect(mod.metadata.robots).toMatchObject({ index: true, follow: true });
    const pubLayoutPath = path.join(process.cwd(), 'src', 'app', '(public)', 'layout.tsx');
    const src = fs.readFileSync(pubLayoutPath, 'utf8');
    expect(src).toContain('<GoogleAnalyticsScript />');
    expect(src).toContain('<AdSenseScript />');
    expect(src).toContain('<ConsentManager />');
  });

  it('next.config.ts configures Referrer-Policy: no-referrer exclusively for /admin routes', async () => {
    const nextCfg = (await import('../../next.config')).default;
    const rules = await nextCfg.headers!();
    const globalRule = rules.find((r) => r.source === '/:path*');
    const adminRule = rules.find((r) => r.source === '/admin');
    const adminWildcardRule = rules.find((r) => r.source === '/admin/:path*');

    expect(globalRule?.headers.find((h) => h.key === 'Referrer-Policy')?.value).toBe('strict-origin-when-cross-origin');
    expect(adminRule?.headers.find((h) => h.key === 'Referrer-Policy')?.value).toBe('no-referrer');
    expect(adminWildcardRule?.headers.find((h) => h.key === 'Referrer-Policy')?.value).toBe('no-referrer');
  });
});
