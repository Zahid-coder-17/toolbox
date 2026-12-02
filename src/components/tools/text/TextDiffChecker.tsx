'use client';

import React, { useState, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { copyToClipboard } from '@/lib/utils';
import { diffLines, diffWords, Change } from 'diff';
import {
  ArrowLeftRight,
  Trash2,
  SplitSquareVertical,
  Rows,
  Copy,
  Check,
  AlertCircle,
} from 'lucide-react';

export interface LineDiffRow {
  type: 'added' | 'removed' | 'unchanged';
  origLine: number | null;
  modLine: number | null;
  text: string;
}

const MAX_AUTO_DIFF_CHARS = 150_000;

/**
 * Builds line-numbered diff rows from diffLines changes.
 */
export function buildLineDiffRows(changes: Change[]): LineDiffRow[] {
  const rows: LineDiffRow[] = [];
  let origNum = 1;
  let modNum = 1;

  for (const part of changes) {
    const rawLines = part.value.split('\n');
    // Remove trailing empty element caused by trailing newline
    if (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
      rawLines.pop();
    }

    for (const line of rawLines) {
      if (part.added) {
        rows.push({ type: 'added', origLine: null, modLine: modNum++, text: line });
      } else if (part.removed) {
        rows.push({ type: 'removed', origLine: origNum++, modLine: null, text: line });
      } else {
        rows.push({ type: 'unchanged', origLine: origNum++, modLine: modNum++, text: line });
      }
    }
  }
  return rows;
}

/**
 * Formats line diff rows or word changes into a readable plain-text representation.
 */
export function formatDiffForCopy(
  granularity: 'lines' | 'words',
  lineRows: LineDiffRow[],
  changes: Change[]
): string {
  if (granularity === 'lines') {
    if (lineRows.length === 0) return '';
    return lineRows
      .map((r) => {
        const prefix = r.type === 'added' ? '+ ' : r.type === 'removed' ? '- ' : '  ';
        return `${prefix}${r.text}`;
      })
      .join('\n');
  }

  if (changes.length === 0) return '';
  return changes
    .map((c) => {
      if (c.added) return `[+ ${c.value}]`;
      if (c.removed) return `[- ${c.value}]`;
      return c.value;
    })
    .join('');
}

export function TextDiffChecker() {
  const sampleOriginal = `function calculateTotal(items) {
  let total = 0;
  for (let i = 0; i < items.length; i++) {
    total += items[i].price;
  }
  return total;
}`;

  const sampleModified = `function calculateTotal(items, discount = 0) {
  // Use modern reduce with discount support
  const subtotal = items.reduce((sum, item) => sum + item.price, 0);
  const finalTotal = subtotal * (1 - discount);
  return finalTotal;
}`;

  const [original, setOriginal] = useState(sampleOriginal);
  const [modified, setModified] = useState(sampleModified);
  const [viewMode, setViewMode] = useState<'split' | 'unified'>('split');
  const [granularity, setGranularity] = useState<'lines' | 'words'>('lines');
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false);
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');

  const isTooLarge = original.length + modified.length > MAX_AUTO_DIFF_CHARS;

  const diffResult = useMemo(() => {
    if (isTooLarge || (!original && !modified)) return [] as Change[];

    if (granularity === 'words') {
      const orig = ignoreWhitespace ? original.replace(/[ \t]+/g, ' ') : original;
      const mod = ignoreWhitespace ? modified.replace(/[ \t]+/g, ' ') : modified;
      return diffWords(orig, mod, { ignoreCase });
    }

    return diffLines(original, modified, {
      ignoreWhitespace,
      ignoreCase,
    } as Parameters<typeof diffLines>[2]);
  }, [original, modified, granularity, ignoreWhitespace, ignoreCase, isTooLarge]);

  const lineRows = useMemo(() => {
    if (granularity !== 'lines' || diffResult.length === 0) return [];
    return buildLineDiffRows(diffResult);
  }, [diffResult, granularity]);

  const stats = useMemo(() => {
    if (granularity === 'lines') {
      let added = 0;
      let removed = 0;
      let unchanged = 0;
      for (const r of lineRows) {
        if (r.type === 'added') added++;
        else if (r.type === 'removed') removed++;
        else unchanged++;
      }
      return { added, removed, unchanged };
    }

    let added = 0;
    let removed = 0;
    let unchanged = 0;
    for (const part of diffResult) {
      if (part.added) added += part.count || 1;
      else if (part.removed) removed += part.count || 1;
      else unchanged += part.count || 1;
    }
    return { added, removed, unchanged };
  }, [diffResult, lineRows, granularity]);

  const handleSwap = () => {
    setOriginal(modified);
    setModified(original);
  };

  const handleCopyDiff = async () => {
    const formatted = formatDiffForCopy(granularity, lineRows, diffResult);
    if (!formatted) {
      setCopyStatus('error');
      setTimeout(() => setCopyStatus('idle'), 2500);
      return;
    }
    const ok = await copyToClipboard(formatted);
    setCopyStatus(ok ? 'copied' : 'error');
    setTimeout(() => setCopyStatus('idle'), 2500);
  };

  const splitLeftRows = lineRows.filter((r) => r.type !== 'added');
  const splitRightRows = lineRows.filter((r) => r.type !== 'removed');

  return (
    <div className="space-y-6">
      {/* Control bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={viewMode === 'split' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setViewMode('split')}
          >
            <SplitSquareVertical className="h-3.5 w-3.5" />
            Side by Side
          </Button>
          <Button
            variant={viewMode === 'unified' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setViewMode('unified')}
          >
            <Rows className="h-3.5 w-3.5" />
            Unified View
          </Button>
          <div className="h-4 w-px bg-slate-300 mx-1" />
          <Button
            variant={granularity === 'lines' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setGranularity('lines')}
          >
            Lines
          </Button>
          <Button
            variant={granularity === 'words' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setGranularity('words')}
          >
            Words
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={ignoreWhitespace}
              onChange={(e) => setIgnoreWhitespace(e.target.checked)}
              className="rounded text-blue-600 focus:ring-blue-500"
            />
            <span>Ignore Whitespace</span>
          </label>
          <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={ignoreCase}
              onChange={(e) => setIgnoreCase(e.target.checked)}
              className="rounded text-blue-600 focus:ring-blue-500"
            />
            <span>Ignore Case</span>
          </label>
          <Button variant="outline" size="sm" onClick={handleSwap} title="Swap texts">
            <ArrowLeftRight className="h-3.5 w-3.5 mr-1" />
            Swap
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleCopyDiff}
            disabled={diffResult.length === 0}
            aria-label="Copy comparison results"
          >
            {copyStatus === 'copied' ? (
              <Check className="h-3.5 w-3.5 text-emerald-600 mr-1" />
            ) : (
              <Copy className="h-3.5 w-3.5 mr-1" />
            )}
            {copyStatus === 'copied' ? 'Copied Diff' : 'Copy Diff'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setOriginal('');
              setModified('');
            }}
            className="text-red-600 hover:bg-red-50"
            aria-label="Clear both texts"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Difference Summary & Mode Status */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800">
            +{stats.added} Additions
          </span>
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-100 text-red-800">
            -{stats.removed} Deletions
          </span>
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 text-slate-700">
            {stats.unchanged} Unchanged
          </span>
          <span className="text-[11px] font-normal text-slate-500 ml-1">
            Mode: {granularity === 'lines' ? 'Line-by-Line' : 'Word-by-Word'} •{' '}
            {ignoreCase ? 'Case-Insensitive' : 'Case-Sensitive'}
            {ignoreWhitespace ? ' • Ignoring Whitespace' : ''}
          </span>
        </div>

        {copyStatus !== 'idle' && (
          <span
            role="status"
            aria-live="polite"
            className={`text-xs font-medium ${
              copyStatus === 'copied' ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {copyStatus === 'copied'
              ? 'Comparison copied to clipboard.'
              : 'Unable to copy comparison (empty diff or clipboard permission denied).'}
          </span>
        )}
      </div>

      {isTooLarge && (
        <div role="alert" className="flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900 border border-amber-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Combined input exceeds {MAX_AUTO_DIFF_CHARS.toLocaleString()} characters. Comparison is paused to prevent browser freezing.
          </span>
        </div>
      )}

      {/* Input Editors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardContent className="p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Original Text (Before)
            </div>
            <textarea
              value={original}
              onChange={(e) => setOriginal(e.target.value)}
              placeholder="Paste original text here..."
              className="w-full min-h-[220px] p-2 font-mono text-xs text-slate-800 bg-slate-50/50 rounded-lg focus:outline-none resize-y"
              aria-label="Original text input"
            />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Modified Text (After)
            </div>
            <textarea
              value={modified}
              onChange={(e) => setModified(e.target.value)}
              placeholder="Paste modified text here..."
              className="w-full min-h-[220px] p-2 font-mono text-xs text-slate-800 bg-slate-50/50 rounded-lg focus:outline-none resize-y"
              aria-label="Modified text input"
            />
          </CardContent>
        </Card>
      </div>

      {/* Diff Result Rendering */}
      <Card>
        <CardContent className="p-4 sm:p-6 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500 pb-2 border-b border-slate-100 flex items-center justify-between">
            <span>
              Difference Visualizer ({viewMode === 'split' ? 'Side-by-Side Comparison' : 'Unified Comparison'})
            </span>
          </div>

          {diffResult.length === 0 || (!original && !modified) ? (
            <div className="text-slate-400 py-8 text-center font-mono text-xs bg-slate-900 rounded-lg">
              {isTooLarge
                ? 'Input exceeds automatic comparison limit.'
                : 'Enter text in both boxes above to see the comparison.'}
            </div>
          ) : granularity === 'lines' ? (
            viewMode === 'split' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-xs leading-relaxed overflow-x-auto rounded-lg bg-slate-900 p-4 text-slate-100 min-h-[200px]">
                {/* Left: Original with Deletions */}
                <div className="border-r border-slate-800 pr-2 space-y-0.5">
                  <div className="text-[10px] text-slate-400 font-bold uppercase mb-2 border-b border-slate-800 pb-1">
                    Original View
                  </div>
                  {splitLeftRows.map((row, index) => (
                    <div
                      key={index}
                      className={`flex items-start gap-2 px-1 rounded-xs ${
                        row.type === 'removed'
                          ? 'bg-red-950/80 text-red-300 border-l-2 border-red-500'
                          : 'text-slate-300'
                      }`}
                    >
                      <span className="w-8 shrink-0 text-right text-slate-500 select-none">
                        {row.origLine}
                      </span>
                      <span className="w-3 shrink-0 select-none font-bold">
                        {row.type === 'removed' ? '-' : ' '}
                      </span>
                      <span className="whitespace-pre-wrap break-all">{row.text || ' '}</span>
                    </div>
                  ))}
                </div>

                {/* Right: Modified with Additions */}
                <div className="pl-2 space-y-0.5">
                  <div className="text-[10px] text-slate-400 font-bold uppercase mb-2 border-b border-slate-800 pb-1">
                    Modified View
                  </div>
                  {splitRightRows.map((row, index) => (
                    <div
                      key={index}
                      className={`flex items-start gap-2 px-1 rounded-xs ${
                        row.type === 'added'
                          ? 'bg-emerald-950/80 text-emerald-300 border-l-2 border-emerald-500'
                          : 'text-slate-300'
                      }`}
                    >
                      <span className="w-8 shrink-0 text-right text-slate-500 select-none">
                        {row.modLine}
                      </span>
                      <span className="w-3 shrink-0 select-none font-bold">
                        {row.type === 'added' ? '+' : ' '}
                      </span>
                      <span className="whitespace-pre-wrap break-all">{row.text || ' '}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="font-mono text-xs leading-relaxed overflow-x-auto rounded-lg bg-slate-900 p-4 text-slate-100 min-h-[200px] space-y-0.5">
                {lineRows.map((row, index) => (
                  <div
                    key={index}
                    className={`flex items-start gap-2 px-1 rounded-xs ${
                      row.type === 'added'
                        ? 'bg-emerald-950 text-emerald-300 border-l-2 border-emerald-500'
                        : row.type === 'removed'
                        ? 'bg-red-950 text-red-300 border-l-2 border-red-500'
                        : 'text-slate-300'
                    }`}
                  >
                    <span className="w-7 shrink-0 text-right text-slate-500 select-none">
                      {row.origLine ?? ''}
                    </span>
                    <span className="w-7 shrink-0 text-right text-slate-500 select-none">
                      {row.modLine ?? ''}
                    </span>
                    <span className="w-3 shrink-0 select-none font-bold">
                      {row.type === 'added' ? '+' : row.type === 'removed' ? '-' : ' '}
                    </span>
                    <span className="whitespace-pre-wrap break-all">{row.text || ' '}</span>
                  </div>
                ))}
              </div>
            )
          ) : viewMode === 'split' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono text-xs leading-relaxed overflow-x-auto rounded-lg bg-slate-900 p-4 text-slate-100 min-h-[200px]">
              <div className="border-r border-slate-800 pr-2 whitespace-pre-wrap">
                <div className="text-[10px] text-slate-400 font-bold uppercase mb-2 border-b border-slate-800 pb-1">
                  Original View (Words)
                </div>
                {diffResult
                  .filter((part) => !part.added)
                  .map((part, index) => (
                    <span
                      key={index}
                      className={
                        part.removed
                          ? 'bg-red-950/80 text-red-300 line-through px-0.5 rounded-xs'
                          : 'text-slate-300'
                      }
                    >
                      {part.value}
                    </span>
                  ))}
              </div>
              <div className="pl-2 whitespace-pre-wrap">
                <div className="text-[10px] text-slate-400 font-bold uppercase mb-2 border-b border-slate-800 pb-1">
                  Modified View (Words)
                </div>
                {diffResult
                  .filter((part) => !part.removed)
                  .map((part, index) => (
                    <span
                      key={index}
                      className={
                        part.added
                          ? 'bg-emerald-950/80 text-emerald-300 px-0.5 rounded-xs'
                          : 'text-slate-300'
                      }
                    >
                      {part.value}
                    </span>
                  ))}
              </div>
            </div>
          ) : (
            <div className="font-mono text-xs leading-relaxed overflow-x-auto rounded-lg bg-slate-900 p-4 text-slate-100 min-h-[200px] whitespace-pre-wrap">
              {diffResult.map((part: Change, index: number) => (
                <span
                  key={index}
                  className={
                    part.added
                      ? 'bg-emerald-950 text-emerald-300 px-0.5 rounded-xs'
                      : part.removed
                      ? 'bg-red-950 text-red-300 line-through px-0.5 rounded-xs'
                      : 'text-slate-300'
                  }
                >
                  {part.value}
                </span>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
