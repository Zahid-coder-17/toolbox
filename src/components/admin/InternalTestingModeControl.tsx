'use client';

import React, { useState, useSyncExternalStore } from 'react';
import {
  INTERNAL_OPT_OUT_CHANGED_EVENT,
  INTERNAL_OPT_OUT_STORAGE_KEY,
  InternalOptOutState,
  readInternalOptOutState,
  setInternalOptOutEnabled,
} from '@/lib/analytics';

function subscribe(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === INTERNAL_OPT_OUT_STORAGE_KEY) {
      callback();
    }
  };
  const onCustom = () => callback();
  window.addEventListener('storage', onStorage);
  window.addEventListener(INTERNAL_OPT_OUT_CHANGED_EVENT, onCustom);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(INTERNAL_OPT_OUT_CHANGED_EVENT, onCustom);
  };
}

function getClientState(): InternalOptOutState {
  return readInternalOptOutState().state;
}

function getServerState(): InternalOptOutState {
  return 'storage-error';
}

export function InternalTestingModeControl() {
  const status = useSyncExternalStore(subscribe, getClientState, getServerState);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleToggle = (enable: boolean) => {
    const res = setInternalOptOutEnabled(enable);
    if (!res.ok) {
      setFeedback(
        res.error ||
          'Browser storage is unavailable. Exclusion could not be saved persistently; analytics remains blocked as a privacy-preserving fallback.'
      );
      return;
    }
    setFeedback(
      enable
        ? 'Internal testing mode enabled for this browser. Public ToolBox pages opened in this browser will not initialize GA4.'
        : 'Internal testing mode disabled. Subsequent public ToolBox pages will follow normal GA4 eligibility and consent rules.'
    );
  };

  const isEnabled = status === 'enabled';
  const isStorageError = status === 'storage-error';

  return (
    <section
      aria-label="Internal testing mode"
      className="border-b border-slate-200 bg-slate-50/90"
    >
      <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Internal testing mode
              </h2>
              <span
                data-testid="internal-testing-status"
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  isEnabled
                    ? 'bg-emerald-100 text-emerald-800'
                    : isStorageError
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {isEnabled
                  ? 'Enabled'
                  : isStorageError
                  ? 'Storage Unavailable'
                  : 'Disabled'}
              </span>
            </div>
            <p className="text-xs text-slate-600">
              Exclude analytics collection from this browser while testing or maintaining ToolBox. Applies only to this browser.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleToggle(true)}
              disabled={isEnabled}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              Enable
            </button>
            <button
              type="button"
              onClick={() => handleToggle(false)}
              disabled={status === 'disabled'}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              Disable
            </button>
          </div>
        </div>

        {feedback && (
          <p
            role="status"
            className={`mt-2 text-xs ${
              isStorageError ? 'text-amber-800 font-medium' : 'text-slate-700'
            }`}
          >
            {feedback}
          </p>
        )}
      </div>
    </section>
  );
}
