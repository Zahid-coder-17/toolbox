'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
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
  FileUp,
} from 'lucide-react';

export interface LineDiffRow {
  type: 'added' | 'removed' | 'unchanged';
  origLine: number | null;
  modLine: number | null;
  text: string;
}

const MAX_AUTO_DIFF_CHARS = 150_000;
export const MAX_DIFF_FILE_SIZE_BYTES = 1_048_576; // 1 MiB
export const MAX_RENDERED_DIFF_ROWS = 1000;

const SUPPORTED_TEXT_EXTENSIONS = new Set([
  'txt', 'log', 'md', 'html', 'css', 'js', 'ts', 'jsx', 'tsx',
  'py', 'java', 'kt', 'c', 'cpp', 'go', 'rs', 'json', 'xml',
  'csv', 'yaml', 'yml', 'ini', 'conf', 'toml', 'sql', 'sh', 'bat', 'ps1',
]);

const REJECTED_BINARY_EXTENSIONS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'tiff', 'heic', 'avif',
  'zip', 'rar', '7z', 'tar', 'gz', 'exe', 'dll', 'so', 'dylib', 'bin', 'wasm', 'class', 'pyc',
]);

function hasBinarySignature(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  // Null byte check (strictly unexpected in UTF-8 plain text/code)
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0) return true;
  }
  // %PDF-
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) return true;
  // PK (ZIP/DOCX/XLSX/PPTX)
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05)) return true;
  // PNG
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true;
  // JPEG
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;
  // GIF
  if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return true;
  // GZIP
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) return true;
  // ELF
  if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return true;
  return false;
}

export async function readValidatedTextFile(file: File): Promise<string> {
  if (file.size > MAX_DIFF_FILE_SIZE_BYTES) {
    throw new Error('Selected file exceeds the 1 MiB (1,048,576 bytes) browser comparison limit.');
  }

  const name = file.name || '';
  const baseName = name.split(/[/\\]/).pop() || '';
  const dotIdx = baseName.lastIndexOf('.');
  const ext = dotIdx > 0 ? baseName.slice(dotIdx + 1).toLowerCase() : '';

  if (ext && REJECTED_BINARY_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported binary or document format (.${ext}). Only plain-text and source-code files are supported.`);
  }
  if (ext && !SUPPORTED_TEXT_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported file extension (.${ext}). Select a supported UTF-8 plain-text or code file.`);
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    throw new Error('Failed to read the selected file from your device.');
  }

  const bytes = new Uint8Array(buffer);
  if (hasBinarySignature(bytes)) {
    throw new Error('Selected file appears to contain binary data and cannot be compared as plain text.');
  }

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Unsupported text encoding. Please select a valid UTF-8 encoded text file.');
  }
}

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
  const [showChangedOnly, setShowChangedOnly] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [currentPage, setCurrentPage] = useState(1);

  const [origFileStatus, setOrigFileStatus] = useState<{ fileName: string | null; isEdited: boolean; isReading: boolean; error: string | null }>({
    fileName: null, isEdited: false, isReading: false, error: null,
  });
  const [modFileStatus, setModFileStatus] = useState<{ fileName: string | null; isEdited: boolean; isReading: boolean; error: string | null }>({
    fileName: null, isEdited: false, isReading: false, error: null,
  });

  const origFileInputRef = useRef<HTMLInputElement>(null);
  const modFileInputRef = useRef<HTMLInputElement>(null);
  const origReadSeqRef = useRef(0);
  const modReadSeqRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleFileChange = async (side: 'original' | 'modified', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const seqRef = side === 'original' ? origReadSeqRef : modReadSeqRef;
    const setStatus = side === 'original' ? setOrigFileStatus : setModFileStatus;
    const setText = side === 'original' ? setOriginal : setModified;

    const seq = ++seqRef.current;
    const safeName = (file.name || 'selected-file').split(/[/\\]/).pop() || 'selected-file';
    setStatus((prev) => ({ ...prev, isReading: true, error: null }));

    try {
      const text = await readValidatedTextFile(file);
      if (!isMountedRef.current || seq !== seqRef.current) return;
      setText(text);
      setCurrentPage(1);
      setStatus({ fileName: safeName, isEdited: false, isReading: false, error: null });
    } catch (err) {
      if (!isMountedRef.current || seq !== seqRef.current) return;
      setStatus((prev) => ({
        ...prev,
        isReading: false,
        error: err instanceof Error ? err.message : 'Unable to read selected file.',
      }));
    }
  };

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
    origReadSeqRef.current++;
    modReadSeqRef.current++;
    setOriginal(modified);
    setModified(original);
    setCurrentPage(1);
    setOrigFileStatus({ ...modFileStatus, isReading: false, error: null });
    setModFileStatus({ ...origFileStatus, isReading: false, error: null });
  };

  const handleCopyDiff = async () => {
    const formatted = formatDiffForCopy(granularity, lineRows, diffResult);
    if (!formatted) {
      setCopyStatus('error');
      setTimeout(() => setCopyStatus('idle'), 2500);
      return;
    }
    const ok = await copyToClipboard(formatted, 'text-diff-checker');
    setCopyStatus(ok ? 'copied' : 'error');
    setTimeout(() => setCopyStatus('idle'), 2500);
  };

  const filteredLineRows = useMemo(
    () => (showChangedOnly ? lineRows.filter((r) => r.type !== 'unchanged') : lineRows),
    [lineRows, showChangedOnly]
  );

  const totalLogicalRows = granularity === 'lines' ? filteredLineRows.length : diffResult.length;
  const totalPages = Math.max(1, Math.ceil(totalLogicalRows / MAX_RENDERED_DIFF_ROWS));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIndex = (safePage - 1) * MAX_RENDERED_DIFF_ROWS;
  const pageEndIndex = Math.min(totalLogicalRows, pageStartIndex + MAX_RENDERED_DIFF_ROWS);

  const visibleLineRows = useMemo(
    () => (granularity === 'lines' ? filteredLineRows.slice(pageStartIndex, pageEndIndex) : []),
    [granularity, filteredLineRows, pageStartIndex, pageEndIndex]
  );

  const visibleWordParts = useMemo(
    () => (granularity === 'words' ? diffResult.slice(pageStartIndex, pageEndIndex) : []),
    [granularity, diffResult, pageStartIndex, pageEndIndex]
  );

  const splitLeftRows = useMemo(() => visibleLineRows.filter((r) => r.type !== 'added'), [visibleLineRows]);
  const splitRightRows = useMemo(() => visibleLineRows.filter((r) => r.type !== 'removed'), [visibleLineRows]);
  const isPaginated = totalLogicalRows > MAX_RENDERED_DIFF_ROWS;

  return (
    <div className="space-y-6">
      {/* Control bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={viewMode === 'split' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => {
              setViewMode('split');
              setCurrentPage(1);
            }}
          >
            <SplitSquareVertical className="h-3.5 w-3.5" />
            Side by Side
          </Button>
          <Button
            variant={viewMode === 'unified' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => {
              setViewMode('unified');
              setCurrentPage(1);
            }}
          >
            <Rows className="h-3.5 w-3.5" />
            Unified View
          </Button>
          <div className="h-4 w-px bg-slate-300 mx-1" />
          <Button
            variant={granularity === 'lines' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => {
              setGranularity('lines');
              setCurrentPage(1);
            }}
          >
            Lines
          </Button>
          <Button
            variant={granularity === 'words' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => {
              setGranularity('words');
              setCurrentPage(1);
            }}
          >
            Words
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={ignoreWhitespace}
              onChange={(e) => {
                setIgnoreWhitespace(e.target.checked);
                setCurrentPage(1);
              }}
              className="rounded text-blue-600 focus:ring-blue-500"
            />
            <span>Ignore Whitespace</span>
          </label>
          <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={ignoreCase}
              onChange={(e) => {
                setIgnoreCase(e.target.checked);
                setCurrentPage(1);
              }}
              className="rounded text-blue-600 focus:ring-blue-500"
            />
            <span>Ignore Case</span>
          </label>
          <label
            className={`flex items-center gap-1.5 text-xs ${
              granularity === 'lines' ? 'text-slate-700 cursor-pointer' : 'text-slate-400 cursor-not-allowed'
            }`}
            title={granularity === 'lines' ? 'Hide unchanged lines and display only additions and deletions' : 'Switch to Lines mode to filter changed lines'}
          >
            <input
              type="checkbox"
              checked={showChangedOnly}
              disabled={granularity !== 'lines'}
              onChange={(e) => {
                setShowChangedOnly(e.target.checked);
                setCurrentPage(1);
              }}
              aria-label="Changed Lines Only"
              className="rounded text-blue-600 focus:ring-blue-500 disabled:opacity-50"
            />
            <span>Changed Lines Only</span>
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
              origReadSeqRef.current++;
              modReadSeqRef.current++;
              setOriginal('');
              setModified('');
              setCurrentPage(1);
              setOrigFileStatus({ fileName: null, isEdited: false, isReading: false, error: null });
              setModFileStatus({ fileName: null, isEdited: false, isReading: false, error: null });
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
            {granularity === 'lines' && showChangedOnly ? ' • Changed Lines Only' : ''}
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Original Text (Before)
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={origFileInputRef}
                  type="file"
                  className="sr-only"
                  aria-label="Original text file input"
                  onChange={(e) => handleFileChange('original', e)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => origFileInputRef.current?.click()}
                  aria-label="Choose original file"
                >
                  <FileUp className="h-3.5 w-3.5 mr-1" />
                  Choose original file
                </Button>
              </div>
            </div>
            {origFileStatus.fileName && (
              <div className="text-[11px] text-slate-600 flex items-center gap-2" role="status">
                <span className="font-medium truncate max-w-[240px]">File: {origFileStatus.fileName}</span>
                {origFileStatus.isEdited && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                    Edited since import
                  </span>
                )}
              </div>
            )}
            {origFileStatus.error && (
              <div role="alert" className="flex items-center gap-1.5 rounded-lg bg-red-50 p-2 text-[11px] text-red-700 border border-red-200">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-600" />
                <span>{origFileStatus.error}</span>
              </div>
            )}
            <textarea
              value={original}
              onChange={(e) => {
                origReadSeqRef.current++;
                setOriginal(e.target.value);
                setCurrentPage(1);
                setOrigFileStatus((prev) => ({
                  ...prev,
                  isReading: false,
                  isEdited: prev.fileName ? true : false,
                }));
              }}
              placeholder="Paste original text or choose a UTF-8 file (max 1 MiB)..."
              className="w-full min-h-[220px] p-2 font-mono text-xs text-slate-800 bg-slate-50/50 rounded-lg focus:outline-none resize-y"
              aria-label="Original text input"
            />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Modified Text (After)
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={modFileInputRef}
                  type="file"
                  className="sr-only"
                  aria-label="Modified text file input"
                  onChange={(e) => handleFileChange('modified', e)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => modFileInputRef.current?.click()}
                  aria-label="Choose modified file"
                >
                  <FileUp className="h-3.5 w-3.5 mr-1" />
                  Choose modified file
                </Button>
              </div>
            </div>
            {modFileStatus.fileName && (
              <div className="text-[11px] text-slate-600 flex items-center gap-2" role="status">
                <span className="font-medium truncate max-w-[240px]">File: {modFileStatus.fileName}</span>
                {modFileStatus.isEdited && (
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                    Edited since import
                  </span>
                )}
              </div>
            )}
            {modFileStatus.error && (
              <div role="alert" className="flex items-center gap-1.5 rounded-lg bg-red-50 p-2 text-[11px] text-red-700 border border-red-200">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-600" />
                <span>{modFileStatus.error}</span>
              </div>
            )}
            <textarea
              value={modified}
              onChange={(e) => {
                modReadSeqRef.current++;
                setModified(e.target.value);
                setCurrentPage(1);
                setModFileStatus((prev) => ({
                  ...prev,
                  isReading: false,
                  isEdited: prev.fileName ? true : false,
                }));
              }}
              placeholder="Paste modified text or choose a UTF-8 file (max 1 MiB)..."
              className="w-full min-h-[220px] p-2 font-mono text-xs text-slate-800 bg-slate-50/50 rounded-lg focus:outline-none resize-y"
              aria-label="Modified text input"
            />
          </CardContent>
        </Card>
      </div>
      <p className="text-[11px] text-slate-500">
        Supports UTF-8 plain-text and source-code files up to 1 MiB per file (plain-text comparison only; binary, PDF, Word, and Excel files are rejected). Automatic diff runs up to 150,000 combined characters.
      </p>

      {/* Diff Result Rendering */}
      <Card>
        <CardContent className="p-4 sm:p-6 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500 pb-2 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <span>
              Difference Visualizer ({viewMode === 'split' ? 'Side-by-Side Comparison' : 'Unified Comparison'})
            </span>
            {isPaginated && (
              <span className="text-[11px] font-medium normal-case text-slate-600">
                Showing rows {(pageStartIndex + 1).toLocaleString()}–{pageEndIndex.toLocaleString()} of {totalLogicalRows.toLocaleString()}
              </span>
            )}
          </div>

          {isPaginated && (
            <div
              role="region"
              aria-label="Comparison preview pagination"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-900"
            >
              <span>
                Large comparison preview is paginated ({MAX_RENDERED_DIFF_ROWS.toLocaleString()} rows per page). Full statistics and Copy Diff include all {totalLogicalRows.toLocaleString()} rows.
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  aria-label="Previous diff page"
                >
                  Previous
                </Button>
                <span className="font-mono font-semibold text-slate-800">
                  Page {safePage} of {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  aria-label="Next diff page"
                >
                  Next
                </Button>
              </div>
            </div>
          )}

          {diffResult.length === 0 || (!original && !modified) ? (
            <div className="text-slate-400 py-8 text-center font-mono text-xs bg-slate-900 rounded-lg">
              {isTooLarge
                ? 'Input exceeds automatic comparison limit.'
                : 'Enter text in both boxes above to see the comparison.'}
            </div>
          ) : granularity === 'lines' ? (
            showChangedOnly && filteredLineRows.length === 0 ? (
              <div
                role="status"
                className="text-slate-300 py-8 px-4 text-center font-mono text-xs bg-slate-900 rounded-lg"
              >
                No changed lines found ({stats.unchanged} unchanged {stats.unchanged === 1 ? 'line' : 'lines'} hidden). Uncheck Changed Lines Only to view the full comparison.
              </div>
            ) : viewMode === 'split' ? (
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
                {visibleLineRows.map((row, index) => (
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
                {visibleWordParts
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
                {visibleWordParts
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
              {visibleWordParts.map((part: Change, index: number) => (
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
