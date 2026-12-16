'use client';

import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { isAdSenseEnabled } from '@/components/ads/AdSense';
import { Cookie, Settings2 } from 'lucide-react';
import {
  CONSENT_CHANGED_EVENT,
  CONSENT_STORAGE_KEY,
  markSessionAnalyticsWithdrawn,
  parseValidatedConsentSettings,
  readInternalOptOutState,
} from '@/lib/analytics';

export interface ConsentSettings {
  ad_storage: 'granted' | 'denied';
  ad_user_data: 'granted' | 'denied';
  ad_personalization: 'granted' | 'denied';
  analytics_storage: 'granted' | 'denied';
  timestamp?: number;
}

const STORAGE_KEY = CONSENT_STORAGE_KEY;

export function getStoredConsent(): ConsentSettings | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return parseValidatedConsentSettings(raw).settings;
  } catch {
    return null;
  }
}

export function saveConsent(settings: ConsentSettings): { ok: boolean; error?: string } {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'Browser storage is unavailable during server rendering.' };
  }

  const measurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim();
  const isWithdrawing = settings.analytics_storage === 'denied';

  if (isWithdrawing) {
    markSessionAnalyticsWithdrawn(true);
    if (measurementId) {
      window[`ga-disable-${measurementId}`] = true;
    }
  }

  try {
    const payload = { ...settings, timestamp: Date.now() };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    const verified = parseValidatedConsentSettings(localStorage.getItem(STORAGE_KEY));
    if (!verified.ok || !verified.settings || verified.settings.analytics_storage !== settings.analytics_storage) {
      return {
        ok: false,
        error:
          'Consent change could not be saved to browser storage. Analytics remains blocked in this tab, but reloading may restore previous storage.',
      };
    }

    markSessionAnalyticsWithdrawn(false);

    // Update gtag consent mode v2 if runtime is already active and owner is not excluded
    if (
      typeof window.gtag === 'function' &&
      readInternalOptOutState().state === 'disabled'
    ) {
      window.gtag('consent', 'update', {
        ad_storage: settings.ad_storage,
        ad_user_data: settings.ad_user_data,
        ad_personalization: settings.ad_personalization,
        analytics_storage: settings.analytics_storage,
      });
    }

    // Dispatch custom event for AdSense & Analytics reactivity
    window.dispatchEvent(
      new CustomEvent(CONSENT_CHANGED_EVENT, {
        detail: { ...payload, persisted: true },
      })
    );
    return { ok: true };
  } catch {
    window.dispatchEvent(
      new CustomEvent(CONSENT_CHANGED_EVENT, {
        detail: { ...settings, persisted: false },
      })
    );
    return {
      ok: false,
      error: isWithdrawing
        ? 'Browser storage is unavailable. Analytics is blocked in this tab now, but durable withdrawal could not be saved across reloads.'
        : 'Browser storage is unavailable. Your consent preference could not be saved, so analytics remains disabled.',
    };
  }
}

export function openConsentPreferences() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('toolbox:open-consent-modal'));
  }
}

export function ConsentManager() {
  const adsEnabled = isAdSenseEnabled();
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [showCustomize, setShowCustomize] = useState(false);
  const [allowAnalytics, setAllowAnalytics] = useState(true);
  const [allowAds, setAllowAds] = useState(true);
  const [storageFeedback, setStorageFeedback] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
    const existing = getStoredConsent();
    if (existing === null) {
      setIsOpen(true);
    } else if (typeof window !== 'undefined' && typeof window.gtag === 'function') {
      window.gtag('consent', 'update', {
        ad_storage: existing.ad_storage,
        ad_user_data: existing.ad_user_data,
        ad_personalization: existing.ad_personalization,
        analytics_storage: existing.analytics_storage,
      });
    }

    const handleOpenModal = () => {
      const current = getStoredConsent();
      if (current) {
        setAllowAnalytics(current.analytics_storage === 'granted');
        setAllowAds(current.ad_storage === 'granted');
      }
      setShowCustomize(true);
      setIsOpen(true);
    };

    window.addEventListener('toolbox:open-consent-modal', handleOpenModal);
    return () => {
      window.removeEventListener('toolbox:open-consent-modal', handleOpenModal);
    };
  }, []);

  const handleAcceptAll = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    const res = saveConsent({
      ad_storage: adsEnabled ? 'granted' : 'denied',
      ad_user_data: adsEnabled ? 'granted' : 'denied',
      ad_personalization: adsEnabled ? 'granted' : 'denied',
      analytics_storage: 'granted',
    });
    if (!res.ok) {
      setStorageFeedback(res.error || 'Unable to save consent preferences.');
      return;
    }
    setStorageFeedback(null);
    setIsOpen(false);
    setShowCustomize(false);
  };

  const handleRejectAll = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    const res = saveConsent({
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
    });
    if (!res.ok) {
      setStorageFeedback(res.error || 'Unable to save consent withdrawal.');
      return;
    }
    setStorageFeedback(null);
    setIsOpen(false);
    setShowCustomize(false);
  };

  const handleSaveCustom = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    const grantAds = adsEnabled && allowAds;
    const res = saveConsent({
      ad_storage: grantAds ? 'granted' : 'denied',
      ad_user_data: grantAds ? 'granted' : 'denied',
      ad_personalization: grantAds ? 'granted' : 'denied',
      analytics_storage: allowAnalytics ? 'granted' : 'denied',
    });
    if (!res.ok) {
      setStorageFeedback(res.error || 'Unable to save consent preferences.');
      return;
    }
    setStorageFeedback(null);
    setIsOpen(false);
    setShowCustomize(false);
  };

  if (!mounted || !isOpen) return null;

  return (
    <div
      role="region"
      aria-label="Cookie & Privacy Consent"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 sm:p-6 bg-slate-900/60 backdrop-blur-xs pointer-events-auto"
    >
      <div
        className="w-full max-w-3xl rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl space-y-4 relative z-10 pointer-events-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
            <Cookie className="h-5 w-5" />
          </div>
          <div className="flex-1 space-y-1">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              Privacy &amp; Cookie Preferences
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {adsEnabled ? (
                <>
                  We respect your privacy. ToolBox processes supported files and tool inputs <strong>locally in your browser</strong>. We use minimal cookies to analyze platform traffic and support our free services via Google AdSense under Google Consent Mode v2.
                </>
              ) : (
                <>
                  We respect your privacy. ToolBox processes supported files and tool inputs <strong>locally in your browser</strong>. Optional Google Analytics 4 helps us understand website usage and improve our tools, and is activated only with your consent. Advertising is currently disabled on ToolBox.
                </>
              )}
            </p>
          </div>
        </div>

        {showCustomize && (
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4 space-y-3 text-xs">
            {/* Essential */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <div>
                <span className="font-bold text-slate-800">Essential Browser Storage</span>
                <p className="text-slate-500">Required for in-memory tools and temporary downloads. Cannot be disabled.</p>
              </div>
              <span className="font-semibold text-slate-400">Always Active</span>
            </div>

            {/* Analytics */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <div>
                <span className="font-bold text-slate-800">Performance &amp; Analytics (GA4)</span>
                <p className="text-slate-500">
                  Anonymous metrics loaded only after explicit consent. Withdrawing consent after analytics loads will reload the page to stop analytics scripts.
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowAnalytics}
                  onChange={(e) => setAllowAnalytics(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600" />
              </label>
            </div>

            {/* Advertising */}
            <div className="flex items-center justify-between">
              {adsEnabled ? (
                <>
                  <div>
                    <span className="font-bold text-slate-800">Personalized Advertising (Google AdSense)</span>
                    <p className="text-slate-500">Allows Google to show relevant advertising. When off, non-personalized ads are shown.</p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowAds}
                      onChange={(e) => setAllowAds(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-600" />
                  </label>
                </>
              ) : (
                <>
                  <div>
                    <span className="font-bold text-slate-800">Advertising (Currently Disabled)</span>
                    <p className="text-slate-500">Advertising is not currently active on ToolBox.</p>
                  </div>
                  <span className="font-semibold text-slate-400">Disabled</span>
                </>
              )}
            </div>
          </div>
        )}

        {storageFeedback && (
          <p role="alert" className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            {storageFeedback}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setShowCustomize(!showCustomize)}
            className="text-xs font-semibold text-blue-600 hover:text-blue-800 flex items-center gap-1.5 cursor-pointer"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>{showCustomize ? 'Hide Customization' : 'Customize Options'}</span>
          </button>

          <div className="flex items-center gap-2">
            {showCustomize ? (
              <Button type="button" size="sm" onClick={handleSaveCustom} className="cursor-pointer">
                Save Preferences
              </Button>
            ) : (
              <>
                <Button type="button" variant="outline" size="sm" onClick={handleRejectAll} className="cursor-pointer">
                  Reject Non-Essential
                </Button>
                <Button type="button" size="sm" onClick={handleAcceptAll} className="cursor-pointer">
                  {adsEnabled ? 'Accept All' : 'Accept Analytics'}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
