'use client';

import React, { useState, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { copyToClipboard, downloadText } from '@/lib/utils';
import { Copy, Trash2, Download, Check, Sparkles, AlertCircle } from 'lucide-react';

/**
 * Counts sentences using Intl.Segmenter when supported, with a Unicode-aware fallback.
 * Filters segments to those containing at least one letter or digit.
 * Note: Heuristic segmentation is not 100% linguistically infallible for all abbreviations.
 */
export function countSentences(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;

  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
    let count = 0;
    for (const { segment } of segmenter.segment(trimmed)) {
      if (/[\p{L}\p{N}]/u.test(segment)) {
        count++;
      }
    }
    return count;
  }

  const matches = trimmed.match(/[^\s.!?؟。！？][^.!?؟。！？]*(?:[.!?؟。！？]+|$)/gu);
  if (!matches) return 0;
  return matches.filter((m) => /[\p{L}\p{N}]/u.test(m)).length;
}

/**
 * Counts user-perceived grapheme clusters via Intl.Segmenter if available,
 * falling back to Unicode code-point count.
 */
export function countGraphemes(text: string): number {
  if (!text) return 0;
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    let count = 0;
    for (const _ of segmenter.segment(text)) {
      void _;
      count++;
    }
    return count;
  }
  let cp = 0;
  for (const _ of text) {
    void _;
    cp++;
  }
  return cp;
}

export function CharacterCounter() {
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [customLimitInput, setCustomLimitInput] = useState('');

  const customLimitState = useMemo(() => {
    const raw = customLimitInput.trim();
    if (!raw) return { limit: null as number | null, error: null as string | null };
    if (!/^\d+$/.test(raw)) {
      return { limit: null, error: 'Custom limit must be a positive whole number.' };
    }
    const parsed = parseInt(raw, 10);
    if (parsed < 1 || parsed > 10_000_000) {
      return { limit: null, error: 'Custom limit must be between 1 and 10,000,000.' };
    }
    return { limit: parsed, error: null };
  }, [customLimitInput]);

  const metrics = useMemo(() => {
    let total = 0;
    let noSpaces = 0;
    for (const ch of text) {
      total++;
      if (!/\s/u.test(ch)) {
        noSpaces++;
      }
    }
    const graphemes = countGraphemes(text);
    const letters = (text.match(/\p{L}/gu) || []).length;
    const digits = (text.match(/\p{N}/gu) || []).length;
    const spaces = (text.match(/\s/gu) || []).length;
    const symbols = (text.match(/[^\p{L}\p{N}\s]/gu) || []).length;
    const words = (text.trim().match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) || []).length;
    const lines = text ? text.split(/\n/).length : 0;
    const sentences = countSentences(text);

    const platforms = [
      { name: 'X / Twitter Post', max: 280, current: total },
      { name: 'SMS (GSM single message)', max: 160, current: total },
      { name: 'Google SEO Title', max: 60, current: total },
      { name: 'Meta Description', max: 160, current: total },
      { name: 'Instagram Bio', max: 150, current: total },
      { name: 'LinkedIn Post', max: 3000, current: total },
    ];

    return {
      total,
      graphemes,
      noSpaces,
      letters,
      digits,
      spaces,
      symbols,
      words,
      lines,
      sentences,
      platforms,
    };
  }, [text]);

  const handleCopy = async () => {
    if (!text) return;
    const ok = await copyToClipboard(text, 'character-counter');
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleDownload = () => {
    if (!text) return;
    downloadText(text, 'character-counter-export.txt', 'text/plain', { toolId: 'character-counter', outputFormat: 'txt' });
  };

  const customLimit = customLimitState.limit;
  const customRemaining = customLimit !== null ? customLimit - metrics.total : null;
  const customExceeded = customRemaining !== null && customRemaining < 0;

  return (
    <div className="space-y-6">
      {/* Metric summary */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-center">
          <div className="text-3xl font-extrabold text-blue-700">{metrics.total}</div>
          <div className="text-xs font-semibold uppercase tracking-wider text-blue-600 mt-1">Characters</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center">
          <div className="text-3xl font-extrabold text-slate-800">{metrics.noSpaces}</div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mt-1">No Spaces</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center">
          <div className="text-3xl font-extrabold text-slate-800">{metrics.letters}</div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mt-1">Letters</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center">
          <div className="text-3xl font-extrabold text-slate-800">{metrics.digits}</div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mt-1">Digits</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center">
          <div className="text-3xl font-extrabold text-slate-800">{metrics.spaces}</div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mt-1">Spaces</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center">
          <div className="text-3xl font-extrabold text-slate-800">{metrics.symbols}</div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mt-1">Symbols</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-center">
          <div className="text-3xl font-extrabold text-slate-800">{metrics.sentences}</div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mt-1">Sentences</div>
        </div>
      </div>

      {/* Large Input Performance Notification */}
      {text.length > 50000 && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 flex items-center justify-between">
          <span>Large text detected ({metrics.total.toLocaleString()} characters). Analysis running instantly in local browser memory.</span>
        </div>
      )}

      {/* Editor Card */}
      <Card>
        <CardContent className="p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <span className="text-xs font-medium text-slate-500">
              {metrics.words} words • {metrics.sentences} sentences • {metrics.lines} lines • {metrics.graphemes} perceived graphemes
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleCopy}
                disabled={!text}
                aria-label="Copy text"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownload}
                disabled={!text}
                aria-label="Download text"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setText('')}
                disabled={!text}
                className="text-red-600 hover:bg-red-50"
                aria-label="Clear text"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </Button>
            </div>
          </div>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Type or paste your text to analyze characters and check social media limits..."
            className="w-full min-h-[260px] p-3 text-slate-900 placeholder:text-slate-400 bg-transparent resize-y focus:outline-none text-base leading-relaxed"
            aria-label="Character counter input"
          />
        </CardContent>
      </Card>

      {/* Custom Character Limit Tracker */}
      <Card>
        <CardContent className="p-4 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <label htmlFor="custom-char-limit" className="text-sm font-bold text-slate-900 block">
                Custom Character Limit
              </label>
              <p className="text-xs text-slate-500">
                Tracks Total Characters (Unicode code points, including spaces) from 1 to 10,000,000 without truncating your text. Clear the input to remove the limit.
              </p>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="w-full sm:w-44">
                <Input
                  id="custom-char-limit"
                  type="number"
                  min={1}
                  max={10000000}
                  placeholder="e.g. 500"
                  value={customLimitInput}
                  onChange={(e) => setCustomLimitInput(e.target.value)}
                  aria-label="Custom character limit"
                />
              </div>
              {customLimitInput && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCustomLimitInput('')}
                  aria-label="Clear custom limit"
                >
                  Clear
                </Button>
              )}
            </div>
          </div>

          {customLimitState.error && (
            <div role="alert" className="flex items-center gap-2 rounded-lg bg-red-50 p-2.5 text-xs text-red-700 border border-red-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
              <span>{customLimitState.error}</span>
            </div>
          )}

          {customLimit !== null && customRemaining !== null && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-xl border p-4 space-y-2 ${
                customExceeded ? 'border-red-200 bg-red-50/70' : 'border-emerald-200 bg-emerald-50/50'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className={customExceeded ? 'text-red-800' : 'text-emerald-900'}>
                  {customExceeded
                    ? `Limit exceeded by ${Math.abs(customRemaining)} characters`
                    : customRemaining === 0
                    ? 'Limit reached (0 characters remaining)'
                    : `${customRemaining} characters remaining`}
                </span>
                <span className="font-mono text-slate-700">
                  {metrics.total} / {customLimit}
                </span>
              </div>
              <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    customExceeded ? 'bg-red-500' : 'bg-emerald-600'
                  }`}
                  style={{ width: `${Math.min(100, Math.round((metrics.total / customLimit) * 100))}%` }}
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Platform Limit Progress Meters */}
      <Card>
        <CardContent className="p-4 sm:p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-blue-600" />
            Social Media &amp; SEO Limits
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {metrics.platforms.map((p) => {
              const remaining = p.max - p.current;
              const percent = Math.min(100, Math.round((p.current / p.max) * 100));
              const isOver = remaining < 0;

              return (
                <div key={p.name} className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-semibold text-slate-800">{p.name}</span>
                    <span className={`font-mono font-medium ${isOver ? 'text-red-600' : 'text-slate-500'}`}>
                      {p.current} / {p.max}
                    </span>
                  </div>

                  <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        isOver
                          ? 'bg-red-500'
                          : percent > 85
                          ? 'bg-amber-500'
                          : 'bg-blue-600'
                      }`}
                      style={{ width: `${percent}%` }}
                    />
                  </div>

                  <div className="text-[11px] text-right">
                    {isOver ? (
                      <span className="text-red-600 font-medium">{Math.abs(remaining)} chars over limit</span>
                    ) : (
                      <span className="text-slate-500">{remaining} characters left</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
