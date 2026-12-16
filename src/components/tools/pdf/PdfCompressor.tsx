'use client';

import React, { useState, useRef } from 'react';
import type { PDFDocument as PDFDocumentType } from 'pdf-lib';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { FileUpload } from '@/components/ui/file-upload';
import { downloadBlob, formatBytes } from '@/lib/utils';
import {
  beginTrackedOperation,
  cancelTrackedOperation,
  completeTrackedOperation,
  failTrackedOperation,
} from '@/lib/analytics';
import {
  Download,
  Trash2,
  ArrowRight,
  RefreshCw,
  AlertCircle,
  Info,
  AlertTriangle,
  XCircle,
} from 'lucide-react';

export type CompressionMode = 'structure' | 'rasterize';
export type RasterProfile = 'balanced' | 'compact';

export interface PdfStructureResult {
  bytes: Uint8Array;
  pageCount: number;
  pageSizes: { width: number; height: number }[];
  valid: boolean;
}

export const PDFJS_WORKER_SRC = '/workers/pdf.worker.min.mjs';
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_RASTER_PAGES = 50;
const MAX_PAGE_PIXELS = 16_000_000; // 16 MP safety cap per rendered page

/**
 * Mode A: Optimizes PDF internal object streams using pdf-lib without rasterizing pages.
 * Verifies the resulting bytes can be re-parsed and preserve page count.
 */
export async function optimizePdfStructure(
  buffer: ArrayBuffer | Uint8Array
): Promise<PdfStructureResult> {
  const { PDFDocument } = await import('pdf-lib');
  let pdfDoc: PDFDocumentType;
  try {
    pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: false });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/encrypt|password/i.test(msg)) {
      throw new Error(
        'This PDF is encrypted or password-protected. Please unlock the PDF before optimizing it.'
      );
    }
    throw new Error(
      'Failed to process PDF. The file may be password-protected, encrypted, or corrupted.'
    );
  }

  const pages = pdfDoc.getPages();
  const pageCount = pages.length;
  const pageSizes = pages.map((p) => p.getSize());

  const compressedBytes = await pdfDoc.save({
    useObjectStreams: true,
    addDefaultPage: false,
  });

  // Verify generated PDF opens cleanly and preserves page count
  const verifiedDoc = await PDFDocument.load(compressedBytes, { ignoreEncryption: false });
  const verifiedCount = verifiedDoc.getPageCount();
  if (verifiedCount !== pageCount) {
    throw new Error('Output PDF verification failed: page count mismatch.');
  }

  return {
    bytes: compressedBytes,
    pageCount,
    pageSizes,
    valid: true,
  };
}

export function PdfCompressor() {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [mode, setMode] = useState<CompressionMode>('structure');
  const [rasterProfile, setRasterProfile] = useState<RasterProfile>('balanced');
  const [rasterOptInConfirmed, setRasterOptInConfirmed] = useState(false);

  const [outputBlob, setOutputBlob] = useState<Blob | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });
  const [pageCount, setPageCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const cancelRequestedRef = useRef(false);

  const runStructureOptimization = async (file: File) => {
    setIsProcessing(true);
    setError(null);
    setStatusNote(null);
    setOutputBlob(null);
    const op = beginTrackedOperation('pdf-compressor', 'compress', {
      input_format: 'pdf',
      fileSizeBytes: file.size,
    });

    try {
      const buffer = await file.arrayBuffer();
      const result = await optimizePdfStructure(buffer);
      setPageCount(result.pageCount);
      const blob = new Blob([result.bytes as unknown as BlobPart], { type: 'application/pdf' });
      setOutputBlob(blob);
      setStatusNote(
        'Structure optimization complete. Text, vector graphics, links, and page dimensions were preserved.'
      );
      completeTrackedOperation(op, { output_format: 'pdf', fileSizeBytes: blob.size });
    } catch (err) {
      failTrackedOperation(op, 'processing_failed');
      setError(err instanceof Error ? err.message : 'Failed to process PDF.');
    } finally {
      setIsProcessing(false);
    }
  };

  const runRasterizedCompression = async (file: File, profile: RasterProfile) => {
    cancelRequestedRef.current = false;
    setIsProcessing(true);
    setError(null);
    setStatusNote(null);
    setOutputBlob(null);
    setProgress({ current: 0, total: 0 });
    const op = beginTrackedOperation('pdf-compressor', 'compress', {
      input_format: 'pdf',
      fileSizeBytes: file.size,
    });

    try {
      const buffer = await file.arrayBuffer();
      // Validate non-encrypted / readable first
      await optimizePdfStructure(buffer);

      const pdfjs = await import('pdfjs-dist');
      if (pdfjs.GlobalWorkerOptions) {
        pdfjs.GlobalWorkerOptions.workerSrc = pdfjs.version
          ? `${PDFJS_WORKER_SRC}?v=${encodeURIComponent(pdfjs.version)}`
          : PDFJS_WORKER_SRC;
      }

      const loadingTask = pdfjs.getDocument({ data: buffer });
      const pdf = await loadingTask.promise;
      try {
        const numPages = pdf.numPages;

        if (numPages > MAX_RASTER_PAGES) {
          throw new Error(
            `Image-based rasterization is capped at ${MAX_RASTER_PAGES} pages to prevent browser memory exhaustion (this file has ${numPages} pages).`
          );
        }

        setPageCount(numPages);
        setProgress({ current: 0, total: numPages });

        const targetScale = profile === 'balanced' ? 1.5 : 1.0;
        const jpegQuality = profile === 'balanced' ? 0.75 : 0.55;

        const { PDFDocument } = await import('pdf-lib');
        const outPdf = await PDFDocument.create();

        for (let i = 1; i <= numPages; i++) {
          if (cancelRequestedRef.current) {
            throw new Error('Rasterized compression was cancelled by the user.');
          }

          const page = await pdf.getPage(i);
          const baseViewport = page.getViewport({ scale: 1.0 });
          let renderScale = targetScale;

          const estimatedPixels =
            baseViewport.width * renderScale * (baseViewport.height * renderScale);
          if (estimatedPixels > MAX_PAGE_PIXELS) {
            renderScale = Math.sqrt(
              MAX_PAGE_PIXELS / (baseViewport.width * baseViewport.height)
            );
          }

          const viewport = page.getViewport({ scale: renderScale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            throw new Error('Canvas 2D context is unavailable in this browser.');
          }

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({ canvasContext: ctx, viewport }).promise;

          if (cancelRequestedRef.current) {
            canvas.width = 0;
            canvas.height = 0;
            throw new Error('Rasterized compression was cancelled by the user.');
          }

          const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
          canvas.width = 0;
          canvas.height = 0;

          const jpgBytes = await fetch(dataUrl).then((r) => r.arrayBuffer());
          const jpgImage = await outPdf.embedJpg(jpgBytes);

          const outPage = outPdf.addPage([baseViewport.width, baseViewport.height]);
          outPage.drawImage(jpgImage, {
            x: 0,
            y: 0,
            width: baseViewport.width,
            height: baseViewport.height,
          });

          setProgress({ current: i, total: numPages });
        }

        if (cancelRequestedRef.current) {
          throw new Error('Rasterized compression was cancelled by the user.');
        }

        const outBytes = await outPdf.save({ useObjectStreams: true });
        const verified = await PDFDocument.load(outBytes);
        if (verified.getPageCount() !== numPages) {
          throw new Error('Output PDF verification failed: page count mismatch.');
        }

        const blob = new Blob([outBytes as unknown as BlobPart], { type: 'application/pdf' });
        if (!cancelRequestedRef.current) {
          setOutputBlob(blob);
          setStatusNote(
            `Image-based compression complete (${profile === 'balanced' ? '1.5x / 75% JPEG' : '1.0x / 55% JPEG'}). Pages were rasterized to images.`
          );
          completeTrackedOperation(op, { output_format: 'pdf', fileSizeBytes: blob.size });
        } else {
          cancelTrackedOperation(op);
        }
      } finally {
        await pdf.destroy();
      }
    } catch (err) {
      if (cancelRequestedRef.current) {
        cancelTrackedOperation(op);
      } else {
        failTrackedOperation(op, 'processing_failed');
      }
      setError(err instanceof Error ? err.message : 'Rasterized PDF compression failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFilesSelected = (files: File[]) => {
    if (files.length === 0) return;
    const file = files[0];
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setError('Selected PDF exceeds the 50 MB browser limit.');
      return;
    }
    setSourceFile(file);
    setMode('structure');
    setRasterOptInConfirmed(false);
    runStructureOptimization(file);
  };

  const handleCancel = () => {
    cancelRequestedRef.current = true;
  };

  const handleDownloadOutput = () => {
    if (!outputBlob || !sourceFile) return;
    const baseName = sourceFile.name.replace(/\.pdf$/i, '');
    downloadBlob(outputBlob, `${baseName}-optimized.pdf`, { toolId: 'pdf-compressor', outputFormat: 'pdf' });
  };

  const handleDownloadOriginal = () => {
    if (!sourceFile) return;
    downloadBlob(sourceFile, sourceFile.name, { toolId: 'pdf-compressor', outputFormat: 'pdf' });
  };

  const handleReset = () => {
    cancelRequestedRef.current = true;
    setSourceFile(null);
    setOutputBlob(null);
    setPageCount(0);
    setProgress({ current: 0, total: 0 });
    setMode('structure');
    setRasterOptInConfirmed(false);
    setError(null);
    setStatusNote(null);
  };

  const sizeDiff = sourceFile && outputBlob ? sourceFile.size - outputBlob.size : 0;
  const isSmaller = sizeDiff > 0;
  const isLarger = sizeDiff < 0;
  const percentChange =
    sourceFile && outputBlob && sourceFile.size > 0
      ? Math.round((Math.abs(sizeDiff) / sourceFile.size) * 100)
      : 0;

  return (
    <div className="space-y-6">
      {!sourceFile ? (
        <Card>
          <CardContent className="p-8 space-y-4">
            <FileUpload
              accept="application/pdf"
              maxSizeBytes={MAX_FILE_SIZE_BYTES}
              onFilesSelected={handleFilesSelected}
              title="Select or drop a PDF document to compress"
              description="Optimizes PDF object streams locally in your browser up to 50 MB"
            />
            {error && (
              <div role="alert" className="flex items-center gap-2 rounded-lg bg-red-50 p-3 text-xs text-red-700 border border-red-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                <span>{error}</span>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {error && (
            <div role="alert" className="flex items-center gap-2 rounded-lg bg-red-50 p-3 text-xs text-red-700 border border-red-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          <Card>
            <CardContent className="p-4 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-center gap-4">
                  <div>
                    <span className="text-xs text-slate-500 font-semibold uppercase">Original PDF</span>
                    <div className="text-sm font-bold text-slate-800">
                      {formatBytes(sourceFile.size)}{pageCount > 0 ? ` (${pageCount} ${pageCount === 1 ? 'page' : 'pages'})` : ''}
                    </div>
                  </div>

                  <ArrowRight className="h-4 w-4 text-slate-400" />

                  <div>
                    <span className="text-xs text-slate-500 font-semibold uppercase">Output PDF</span>
                    <div className="text-sm font-bold text-blue-600">
                      {outputBlob ? formatBytes(outputBlob.size) : isProcessing ? 'Processing...' : '—'}
                    </div>
                  </div>

                  {outputBlob && isSmaller && (
                    <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                      -{percentChange}% Smaller (Saved {formatBytes(sizeDiff)})
                    </span>
                  )}
                  {outputBlob && !isSmaller && (
                    <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
                      {isLarger ? `+${percentChange}% Larger` : 'No Size Change (0%)'}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {outputBlob && !isSmaller && (
                    <Button variant="outline" size="sm" onClick={handleDownloadOriginal}>
                      <Download className="h-3.5 w-3.5 mr-1" />
                      Download Original PDF
                    </Button>
                  )}
                  <Button
                    variant={isLarger ? 'outline' : 'primary'}
                    size="sm"
                    onClick={handleDownloadOutput}
                    disabled={!outputBlob || isProcessing}
                  >
                    <Download className="h-3.5 w-3.5 mr-1" />
                    {isLarger ? 'Download Output Anyway' : 'Download Optimized PDF'}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={handleReset} className="text-red-600">
                    <Trash2 className="h-3.5 w-3.5 mr-1" />
                    Reset
                  </Button>
                </div>
              </div>

              {/* Honest feedback when output is not smaller */}
              {outputBlob && !isSmaller && (
                <div role="status" className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
                  <Info className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <span>
                    {isLarger
                      ? 'The re-encoded output is larger than your original file. We recommend keeping and downloading your original PDF.'
                      : 'This PDF could not be reduced further by structural optimization. You can keep the original file or opt into Image-Based Rasterization below.'}
                  </span>
                </div>
              )}

              {statusNote && outputBlob && isSmaller && (
                <div className="rounded-lg bg-blue-50 border border-blue-200 p-3 text-xs text-blue-800 flex items-start gap-2">
                  <Info className="h-4 w-4 shrink-0 text-blue-600 mt-0.5" />
                  <span>{statusNote}</span>
                </div>
              )}

              {/* Digitally signed PDF warning */}
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-600 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-slate-500 mt-0.5" />
                <span>
                  Note: Re-saving or optimizing a digitally signed PDF may invalidate existing cryptographic signatures.
                </span>
              </div>

              {/* Compression Mode Selection */}
              <div className="space-y-3">
                <span className="text-xs font-semibold text-slate-700 block">Processing Mode</span>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('structure');
                      setRasterOptInConfirmed(false);
                      runStructureOptimization(sourceFile);
                    }}
                    className={`text-left rounded-xl border p-4 transition-all ${
                      mode === 'structure'
                        ? 'border-blue-600 bg-blue-50/50 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">
                      Default: Optimize PDF Structure (Recommended)
                    </div>
                    <div className="text-[11px] text-slate-600 mt-1">
                      Repacks PDF object streams locally via pdf-lib without rasterizing pages. May preserve selectable text, links, and forms; size reduction may be limited on scanned or already-optimized PDFs.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMode('rasterize');
                      setStatusNote(null);
                    }}
                    className={`text-left rounded-xl border p-4 transition-all ${
                      mode === 'rasterize'
                        ? 'border-amber-600 bg-amber-50/40 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">
                      Advanced (Opt-In): Image-Based PDF Compression
                    </div>
                    <div className="text-[11px] text-slate-600 mt-1">
                      Renders pages as compressed JPEG images (Balanced or Compact). Useful for scanned PDFs; may remove selectable text, links, and interactive features.
                    </div>
                  </button>
                </div>
              </div>

              {/* Opt-in Rasterization Panel */}
              {mode === 'rasterize' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-4">
                  <div className="flex items-start gap-2 text-xs text-amber-950">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-bold">Lossy Rasterization Warning</div>
                      <p className="text-[11px] leading-relaxed">
                        Converting PDF pages to images may permanently remove <strong>selectable/searchable text, hyperlinks, interactive forms, bookmarks, accessibility tags, and digital signatures</strong>. It is also not guaranteed to produce a smaller file for text-only PDFs.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant={rasterProfile === 'balanced' ? 'primary' : 'outline'}
                        size="sm"
                        onClick={() => setRasterProfile('balanced')}
                      >
                        Balanced (1.5× scale, 75% JPEG)
                      </Button>
                      <Button
                        variant={rasterProfile === 'compact' ? 'primary' : 'outline'}
                        size="sm"
                        onClick={() => setRasterProfile('compact')}
                      >
                        Compact (1.0× scale, 55% JPEG)
                      </Button>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      {rasterProfile === 'balanced'
                        ? 'Balanced balances output size and visual clarity for scanned PDFs, and may remove selectable text, links, and forms.'
                        : 'Compact uses stronger rasterization for smaller output with lower visual quality, and may remove selectable text, links, and forms.'}
                    </p>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rasterOptInConfirmed}
                      onChange={(e) => setRasterOptInConfirmed(e.target.checked)}
                      className="rounded text-amber-600 focus:ring-amber-500"
                    />
                    <span>I understand this mode rasterizes pages and may remove selectable text and links.</span>
                  </label>

                  <div className="flex items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!rasterOptInConfirmed || isProcessing}
                      onClick={() => runRasterizedCompression(sourceFile, rasterProfile)}
                    >
                      Run Image-Based Compression
                    </Button>
                    {isProcessing && (
                      <Button variant="outline" size="sm" onClick={handleCancel}>
                        <XCircle className="h-3.5 w-3.5 mr-1 text-red-600" />
                        Cancel
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {isProcessing && (
                <div className="flex items-center gap-2 text-xs text-blue-600 pt-1">
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>
                    {mode === 'rasterize' && progress.total > 0
                      ? `Rasterizing page ${progress.current} of ${progress.total}...`
                      : 'Optimizing PDF object streams...'}
                  </span>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
