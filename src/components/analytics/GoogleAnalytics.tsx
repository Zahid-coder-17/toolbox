'use client';

import React, { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import Script from 'next/script';
import {
  CONSENT_CHANGED_EVENT,
  CONSENT_STORAGE_KEY,
  INTERNAL_OPT_OUT_CHANGED_EVENT,
  INTERNAL_OPT_OUT_STORAGE_KEY,
  readAnalyticsConsentState,
  resolvePublicAnalyticsEligibility,
} from '@/lib/analytics';

function subscribeEligibility(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e: StorageEvent) => {
    if (
      e.key === null ||
      e.key === INTERNAL_OPT_OUT_STORAGE_KEY ||
      e.key === CONSENT_STORAGE_KEY
    ) {
      callback();
    }
  };
  const onCustom = () => callback();
  const onVisibility = () => {
    if (document.visibilityState === 'visible') {
      callback();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(INTERNAL_OPT_OUT_CHANGED_EVENT, onCustom);
  window.addEventListener(CONSENT_CHANGED_EVENT, onCustom);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(INTERNAL_OPT_OUT_CHANGED_EVENT, onCustom);
    window.removeEventListener(CONSENT_CHANGED_EVENT, onCustom);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

function getClientEligibility(): string {
  return resolvePublicAnalyticsEligibility().reason;
}

function getServerEligibility(): string {
  // Deterministic 'ssr' during SSR so owner & consent preferences are always resolved
  // on the client before GA4 scripts or config commands are rendered.
  return 'ssr';
}

export function GoogleAnalyticsScript() {
  const reason = useSyncExternalStore(
    subscribeEligibility,
    getClientEligibility,
    getServerEligibility
  );
  const eligible = reason === 'eligible';

  const hasInitializedRef = useRef(false);
  const wasExcludedRef = useRef(false);
  const reloadingRef = useRef(false);
  const measurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim();

  // Initialize Consent Mode v2 defaults synchronously on client commit before
  // next/script tags execute (client-mounted <script dangerouslySetInnerHTML>
  // does not execute after hydration in browsers).
  useLayoutEffect(() => {
    if (!eligible || !measurementId || typeof window === 'undefined') return;

    if (typeof window.gtag !== 'function') {
      window.dataLayer = window.dataLayer || [];
      window.gtag = function gtag(..._args: unknown[]) {
        void _args;
        // eslint-disable-next-line prefer-rest-params -- Google gtag.js requires genuine [object Arguments] tuples in dataLayer
        window.dataLayer!.push(arguments);
      };
      window.gtag('consent', 'default', {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
        wait_for_update: 500,
      });
    }

    const stored = readAnalyticsConsentState().settings;
    if (stored) {
      window.gtag('consent', 'update', {
        ad_storage: stored.ad_storage,
        ad_user_data: stored.ad_user_data,
        ad_personalization: stored.ad_personalization,
        analytics_storage: stored.analytics_storage,
      });
    }
  }, [eligible, measurementId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (eligible) {
      if (wasExcludedRef.current && !reloadingRef.current) {
        reloadingRef.current = true;
        window.location.reload();
        return;
      }
      hasInitializedRef.current = true;
      return;
    }

    if (hasInitializedRef.current && !reloadingRef.current) {
      if (measurementId) {
        window[`ga-disable-${measurementId}`] = true;
      }
      // Do not reload into an older granted-consent record if withdrawal persistence failed.
      if (reason === 'consent-withdrawn-in-session') {
        return;
      }
      reloadingRef.current = true;
      window.location.reload();
      return;
    }

    if (reason === 'internal-opt-out' || reason === 'storage-unavailable') {
      wasExcludedRef.current = true;
    }
  }, [eligible, reason, measurementId]);

  if (!eligible || !measurementId) {
    return null;
  }

  return (
    <>
      <Script
        id="gtag-js"
        strategy="afterInteractive"
        src={`https://www.googletagmanager.com/gtag/js?id=${measurementId}`}
      />
      <Script
        id="google-analytics-init"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `
            window.dataLayer = window.dataLayer || [];
            if (typeof window.gtag !== 'function') {
              window.gtag = function gtag(){dataLayer.push(arguments);};
            }
            gtag('js', new Date());
            gtag('config', '${measurementId}', {
              page_path: window.location.pathname,
              send_page_view: true,
              anonymize_ip: true
            });
          `,
        }}
      />
    </>
  );
}
