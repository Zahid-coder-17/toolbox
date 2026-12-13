'use client';

import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import Script from 'next/script';
import { getStoredConsent, ConsentSettings } from '@/components/consent/ConsentManager';

export const DEFAULT_ADSENSE_CLIENT_ID = 'ca-pub-6319866397206659';
const ADSENSE_CLIENT_ID_REGEX = /^ca-pub-\d{10,20}$/;

/**
 * Strict opt-in activation gate for Google AdSense.
 * Disabled by default: only the exact string 'true' enables eligibility.
 * Note: Next.js inlines NEXT_PUBLIC_* variables at build time, so changing
 * this flag requires a new build and deployment.
 */
export function isAdSenseEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ADSENSE_ENABLED === 'true';
}

/**
 * Resolves and validates the configured AdSense publisher ID.
 * Fails closed (returns null) if the configured value is invalid.
 */
export function getAdSenseClientId(overrideClientId?: string): string | null {
  const raw = (overrideClientId ?? process.env.NEXT_PUBLIC_ADSENSE_CLIENT_ID ?? DEFAULT_ADSENSE_CLIENT_ID).trim();
  if (!ADSENSE_CLIENT_ID_REGEX.test(raw)) {
    return null;
  }
  return raw;
}

/**
 * Conservative advertising consent gate.
 * Requires an explicit stored consent choice with all three advertising
 * categories granted (ad_storage, ad_user_data, ad_personalization).
 * Analytics-only consent does not authorize advertising.
 */
export function hasAdvertisingConsent(consent: ConsentSettings | null): boolean {
  if (!consent) return false;
  return (
    consent.ad_storage === 'granted' &&
    consent.ad_user_data === 'granted' &&
    consent.ad_personalization === 'granted'
  );
}

let cachedConsentKey = '';
let cachedConsentSnapshot: ConsentSettings | null = null;

function subscribeToConsent(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => {
    cachedConsentKey = '';
    callback();
  };
  window.addEventListener('toolbox:consent-updated', handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener('toolbox:consent-updated', handler);
    window.removeEventListener('storage', handler);
  };
}

function getConsentSnapshot(): ConsentSettings | null {
  const stored = getStoredConsent();
  if (!stored) {
    cachedConsentKey = '';
    cachedConsentSnapshot = null;
    return null;
  }
  const key = `${stored.ad_storage}|${stored.ad_user_data}|${stored.ad_personalization}|${stored.analytics_storage}|${stored.timestamp ?? ''}`;
  if (key !== cachedConsentKey) {
    cachedConsentKey = key;
    cachedConsentSnapshot = stored;
  }
  return cachedConsentSnapshot;
}

function getServerConsentSnapshot(): ConsentSettings | null {
  return null;
}

/**
 * Single canonical Google AdSense script loader.
 * - Disabled by default unless NEXT_PUBLIC_ADSENSE_ENABLED === 'true'.
 * - Requires explicit advertising consent before injecting the script tag.
 * - Deterministic server snapshot (null) prevents SSR hydration mismatches.
 *
 * Limitation: If consent is withdrawn after the script has already executed
 * in the current tab, removing the <Script> element prevents new initialization
 * but cannot halt already-running third-party code until the page is reloaded.
 */
export function AdSenseScript({ clientId }: { clientId?: string } = {}) {
  const consent = useSyncExternalStore(
    subscribeToConsent,
    getConsentSnapshot,
    getServerConsentSnapshot
  );
  const enabled = isAdSenseEnabled();
  const activeClientId = getAdSenseClientId(clientId);

  if (!enabled || !activeClientId || !hasAdvertisingConsent(consent)) {
    return null;
  }

  return (
    <Script
      id="adsense-init"
      strategy="afterInteractive"
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${activeClientId}`}
      crossOrigin="anonymous"
    />
  );
}

export interface AdSlotProps {
  clientId?: string;
  slotId?: string;
  format?: 'auto' | 'fluid' | 'rectangle' | 'horizontal';
  layout?: 'banner' | 'in-article' | 'rectangle' | 'footer';
  responsive?: boolean;
  className?: string;
}

/**
 * Production-ready, CLS-safe AdSlot component.
 *
 * Requirements:
 * - Gated behind NEXT_PUBLIC_ADSENSE_ENABLED === 'true' (disabled by default).
 * - Requires valid publisher ID, slot ID, and granted advertising consent.
 * - Reserves layout dimensions to eliminate Cumulative Layout Shift (CLS) when active.
 * - Renders nothing (no empty containers/placeholders) when inactive or unconsented.
 */
export function AdSlot({
  clientId,
  slotId,
  format = 'auto',
  layout = 'banner',
  responsive = true,
  className = '',
}: AdSlotProps) {
  const consent = useSyncExternalStore(
    subscribeToConsent,
    getConsentSnapshot,
    getServerConsentSnapshot
  );
  const enabled = isAdSenseEnabled();
  const activeClientId = getAdSenseClientId(clientId);
  const consented = hasAdvertisingConsent(consent);
  const canRender = Boolean(enabled && activeClientId && slotId && consented);
  const pushedRef = useRef(false);

  useEffect(() => {
    if (!canRender) {
      pushedRef.current = false;
      return;
    }
    if (pushedRef.current) return;

    try {
      if (typeof window !== 'undefined') {
        pushedRef.current = true;
        // @ts-expect-error - Google AdSense push queue
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      }
    } catch {
      // Gracefully catch push errors (e.g. ad blockers or strict browser privacy)
    }
  }, [canRender, activeClientId, slotId]);

  if (!canRender || !activeClientId || !slotId) {
    return null;
  }

  const getContainerDimensionClass = () => {
    switch (layout) {
      case 'banner':
      case 'footer':
        return 'min-h-[90px] sm:min-h-[100px] max-w-[728px]';
      case 'rectangle':
        return 'min-h-[250px] max-w-[300px]';
      case 'in-article':
      default:
        return 'min-h-[120px] sm:min-h-[280px] max-w-full';
    }
  };

  return (
    <aside
      aria-label="Advertisement"
      className={`my-8 flex flex-col items-center justify-center overflow-hidden rounded-xl border border-slate-200/70 bg-slate-50/40 p-2 sm:p-3 text-center mx-auto ${className}`}
    >
      <span className="mb-1.5 text-[10px] font-bold tracking-widest text-slate-400 uppercase select-none">
        Advertisement
      </span>
      <div className={`w-full flex items-center justify-center ${getContainerDimensionClass()}`}>
        <ins
          className="adsbygoogle"
          style={{ display: 'block', width: '100%' }}
          data-ad-client={activeClientId}
          data-ad-slot={slotId}
          data-ad-format={format}
          data-full-width-responsive={responsive ? 'true' : 'false'}
        />
      </div>
    </aside>
  );
}

// Backwards-compatible export
export const AdUnit = AdSlot;
