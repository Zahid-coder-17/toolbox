'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { FileUpload } from '@/components/ui/file-upload';
import { downloadBlob, formatBytes } from '@/lib/utils';
import { beginTrackedOperation, completeTrackedOperation, failTrackedOperation } from '@/lib/analytics';
import { Download, Trash2, Lock, Unlock, AlertCircle, ArrowRight, Info } from 'lucide-react';

const DIMENSION_PRESETS = [
  { label: '100 × 100 px', width: 100, height: 100 },
  { label: '300 × 300 px', width: 300, height: 300 },
  { label: '600 × 600 px', width: 600, height: 600 },
  { label: '1080 × 1080 px', width: 1080, height: 1080 },
  { label: '1280 × 720 px', width: 1280, height: 720 },
  { label: '1920 × 1080 px', width: 1920, height: 1080 },
] as const;

type PresetFitMode = 'contain' | 'cover-crop' | 'stretch';

const MAX_DIMENSION = 10000;
const DESKTOP_MAX_PIXELS = 36_000_000; // 36 MP (~144 MB RGBA buffer)
const MOBILE_MAX_PIXELS = 16_000_000; // 16 MP (~64 MB RGBA buffer)

function getMaxTotalPixels(): number {
  if (typeof window === 'undefined') return DESKTOP_MAX_PIXELS;
  const isSmallViewport = window.innerWidth < 768;
  const deviceMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (isSmallViewport || (typeof deviceMem === 'number' && deviceMem <= 4)) {
    return MOBILE_MAX_PIXELS;
  }
  return DESKTOP_MAX_PIXELS;
}

export function ImageResizer() {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string>('');
  const [originalWidth, setOriginalWidth] = useState(0);
  const [originalHeight, setOriginalHeight] = useState(0);

  const [targetWidth, setTargetWidth] = useState(0);
  const [targetHeight, setTargetHeight] = useState(0);
  const [lockAspect, setLockAspect] = useState(true);
  const [presetFitMode, setPresetFitMode] = useState<PresetFitMode>('contain');
  const [activePresetLabel, setActivePresetLabel] = useState<string | null>(null);
  const [percentage, setPercentage] = useState(100);
  const [resizeMode, setResizeMode] = useState<'dimensions' | 'percentage'>('dimensions');
  const [format, setFormat] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png');
  const [quality, setQuality] = useState(90);

  const [resizedBlob, setResizedBlob] = useState<Blob | null>(null);
  const [resizedUrl, setResizedUrl] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resizeRequestIdRef = useRef(0);

  // Independent object URL cleanup effects (changing resizedUrl must not revoke active sourceUrl)
  useEffect(() => {
    return () => {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    };
  }, [sourceUrl]);

  useEffect(() => {
    return () => {
      if (resizedUrl) URL.revokeObjectURL(resizedUrl);
    };
  }, [resizedUrl]);

  const validateDimensions = (w: number, h: number): string | null => {
    if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) {
      return 'Width and height must be positive integers of at least 1 px.';
    }
    if (w > MAX_DIMENSION || h > MAX_DIMENSION) {
      return `Dimensions cannot exceed ${MAX_DIMENSION.toLocaleString()} px per side.`;
    }
    const maxPixels = getMaxTotalPixels();
    if (w * h > maxPixels) {
      const mp = Math.round(maxPixels / 1_000_000);
      return `Output resolution exceeds the ${mp}-megapixel browser memory limit for this device.`;
    }
    return null;
  };

  const handleFilesSelected = (files: File[]) => {
    if (files.length === 0) return;
    const file = files[0];
    setError(null);

    if (file.type && !file.type.startsWith('image/')) {
      setError('Unsupported file type. Please select a valid image file (PNG, JPG, WebP, GIF).');
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      setError('Selected image exceeds 50 MB limit. Please select a smaller file.');
      return;
    }

    setResizedBlob(null);
    setResizedUrl('');
    setSourceFile(file);
    setActivePresetLabel(null);
    const url = URL.createObjectURL(file);
    setSourceUrl(url);

    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth < 1 || img.naturalHeight < 1) {
        setError('Loaded image has invalid dimensions.');
        return;
      }
      setOriginalWidth(img.naturalWidth);
      setOriginalHeight(img.naturalHeight);
      setTargetWidth(img.naturalWidth);
      setTargetHeight(img.naturalHeight);
      setPercentage(100);
    };
    img.onerror = () => {
      setError('Failed to load image. File may be corrupt or an unsupported format.');
    };
    img.src = url;
  };

  const handleWidthChange = (raw: string) => {
    setActivePresetLabel(null);
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) {
      setTargetWidth(0);
      setError('Please enter a valid positive integer width.');
      return;
    }
    const clamped = Math.max(1, Math.min(MAX_DIMENSION, parsed));
    let nextHeight = targetHeight;
    if (lockAspect && originalWidth > 0) {
      const ratio = originalHeight / originalWidth;
      nextHeight = Math.max(1, Math.min(MAX_DIMENSION, Math.round(clamped * ratio)));
      setTargetHeight(nextHeight);
    }
    setTargetWidth(clamped);
    setError(validateDimensions(clamped, nextHeight));
  };

  const handleHeightChange = (raw: string) => {
    setActivePresetLabel(null);
    const parsed = parseInt(raw, 10);
    if (Number.isNaN(parsed)) {
      setTargetHeight(0);
      setError('Please enter a valid positive integer height.');
      return;
    }
    const clamped = Math.max(1, Math.min(MAX_DIMENSION, parsed));
    let nextWidth = targetWidth;
    if (lockAspect && originalHeight > 0) {
      const ratio = originalWidth / originalHeight;
      nextWidth = Math.max(1, Math.min(MAX_DIMENSION, Math.round(clamped * ratio)));
      setTargetWidth(nextWidth);
    }
    setTargetHeight(clamped);
    setError(validateDimensions(nextWidth, clamped));
  };

  const handlePercentageChange = (pct: number) => {
    setActivePresetLabel(null);
    setPercentage(pct);
    const scale = pct / 100;
    const w = Math.max(1, Math.min(MAX_DIMENSION, Math.round(originalWidth * scale)));
    const h = Math.max(1, Math.min(MAX_DIMENSION, Math.round(originalHeight * scale)));
    setTargetWidth(w);
    setTargetHeight(h);
    setError(validateDimensions(w, h));
  };

  const applyPreset = (presetW: number, presetH: number, label: string, modeOverride?: PresetFitMode) => {
    const mode = modeOverride ?? presetFitMode;
    setResizeMode('dimensions');
    setActivePresetLabel(label);

    if (mode === 'contain' && originalWidth > 0 && originalHeight > 0) {
      const scale = Math.min(presetW / originalWidth, presetH / originalHeight);
      const w = Math.max(1, Math.round(originalWidth * scale));
      const h = Math.max(1, Math.round(originalHeight * scale));
      setLockAspect(true);
      setTargetWidth(w);
      setTargetHeight(h);
      setError(validateDimensions(w, h));
    } else if (mode === 'cover-crop') {
      setLockAspect(false);
      setTargetWidth(presetW);
      setTargetHeight(presetH);
      setError(validateDimensions(presetW, presetH));
    } else {
      setLockAspect(false);
      setTargetWidth(presetW);
      setTargetHeight(presetH);
      setError(validateDimensions(presetW, presetH));
    }
  };

  const processResize = (isCancelled?: () => boolean) => {
    if (!sourceUrl || validateDimensions(targetWidth, targetHeight)) return;

    const requestId = ++resizeRequestIdRef.current;
    const isStale = () => requestId !== resizeRequestIdRef.current || Boolean(isCancelled?.());
    const op = beginTrackedOperation('image-resizer', 'resize', {
      fileSizeBytes: sourceFile?.size,
    });

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (isStale()) return;
      setIsProcessing(true);
      setError(null);

      try {
        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          if (!isStale()) {
            failTrackedOperation(op, 'processing_failed');
            setIsProcessing(false);
            setError('Canvas 2D context is unavailable in this browser.');
          }
          return;
        }

        if (format === 'image/jpeg') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetWidth, targetHeight);
        } else {
          ctx.clearRect(0, 0, targetWidth, targetHeight);
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        if (activePresetLabel && presetFitMode === 'cover-crop' && img.naturalWidth > 0 && img.naturalHeight > 0) {
          // Center-crop source image to match exact preset dimensions without stretching
          const scale = Math.max(targetWidth / img.naturalWidth, targetHeight / img.naturalHeight);
          const cropW = targetWidth / scale;
          const cropH = targetHeight / scale;
          const sx = (img.naturalWidth - cropW) / 2;
          const sy = (img.naturalHeight - cropH) / 2;
          ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, targetWidth, targetHeight);
        } else {
          ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
        }

        canvas.toBlob(
          (blob) => {
            if (isStale()) return;
            if (blob) {
              setResizedBlob(blob);
              setResizedUrl(URL.createObjectURL(blob));
              completeTrackedOperation(op, { fileSizeBytes: blob.size });
            } else {
              failTrackedOperation(op, 'encoding_failed');
              setError('Failed to encode resized image.');
            }
            setIsProcessing(false);
          },
          format,
          format === 'image/png' ? undefined : quality / 100
        );
      } catch (err) {
        if (!isStale()) {
          failTrackedOperation(op, 'processing_failed');
          setError('Canvas resize failed: ' + (err instanceof Error ? err.message : 'Unknown error'));
          setIsProcessing(false);
        }
      }
    };
    img.onerror = () => {
      if (!isStale()) {
        failTrackedOperation(op, 'decode_failed');
        setError('Failed to decode image for resizing.');
        setIsProcessing(false);
      }
    };
    img.src = sourceUrl;
  };

  useEffect(() => {
    let cancelled = false;
    if (sourceUrl && targetWidth > 0 && targetHeight > 0 && !validateDimensions(targetWidth, targetHeight)) {
      processResize(() => cancelled);
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceUrl, targetWidth, targetHeight, format, quality, presetFitMode, activePresetLabel]);

  const handleDownload = () => {
    if (!resizedBlob || !sourceFile) return;
    const ext = format === 'image/jpeg' ? 'jpg' : format === 'image/webp' ? 'webp' : 'png';
    const baseName = sourceFile.name.replace(/\.[^/.]+$/, '');
    downloadBlob(resizedBlob, `${baseName}-${targetWidth}x${targetHeight}.${ext}`, { toolId: 'image-resizer' });
  };

  const handleReset = () => {
    resizeRequestIdRef.current++;
    setSourceFile(null);
    setSourceUrl('');
    setResizedBlob(null);
    setResizedUrl('');
    setActivePresetLabel(null);
    setError(null);
  };

  const formatLabel = format === 'image/jpeg' ? 'JPG' : format === 'image/webp' ? 'WebP' : 'PNG';

  return (
    <div className="space-y-6">
      {!sourceFile ? (
        <Card>
          <CardContent className="p-8">
            <FileUpload
              accept="image/*"
              maxSizeBytes={50 * 1024 * 1024}
              onFilesSelected={handleFilesSelected}
              title="Select or drop an image to resize"
              description="Resize by exact pixels, presets, or percentage scale with aspect ratio lock"
            />
            {error && (
              <div role="alert" className="mt-4 flex items-center gap-2 rounded-lg bg-red-50 p-3 text-xs text-red-700 border border-red-200">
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
            <CardContent className="p-4 sm:p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-center gap-3">
                  <div>
                    <span className="text-xs font-semibold uppercase text-slate-500">Original</span>
                    <div className="text-sm font-bold text-slate-800">
                      {originalWidth}×{originalHeight} px ({formatBytes(sourceFile.size)})
                    </div>
                  </div>

                  <ArrowRight className="h-4 w-4 text-slate-400" />

                  <div>
                    <span className="text-xs font-semibold uppercase text-slate-500">Output ({formatLabel})</span>
                    <div className="text-sm font-bold text-blue-600">
                      {targetWidth}×{targetHeight} px {resizedBlob ? `(${formatBytes(resizedBlob.size)})` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleDownload}
                    disabled={!resizedBlob || isProcessing || Boolean(error)}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Resized
                  </Button>
                  <Button variant="ghost" size="sm" onClick={handleReset} className="text-red-600">
                    <Trash2 className="h-3.5 w-3.5" />
                    Reset
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                <span>Need a smaller file size (KB/MB) while keeping your resized pixel dimensions?</span>
                <Link
                  href="/tools/image/image-compressor"
                  className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:text-indigo-700 hover:underline"
                >
                  Open Image Compressor
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </div>

              {/* Mode Selection */}
              <div className="flex items-center gap-2">
                <Button
                  variant={resizeMode === 'dimensions' ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setResizeMode('dimensions')}
                >
                  By Dimensions (px)
                </Button>
                <Button
                  variant={resizeMode === 'percentage' ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setResizeMode('percentage')}
                >
                  By Percentage (%)
                </Button>
              </div>

              {/* Quick Dimension Presets */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Quick Dimension Presets
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Preset aspect ratio mode">
                    {[
                      { id: 'contain', label: 'Fit Inside (Keep Aspect)' },
                      { id: 'cover-crop', label: 'Center Crop (Exact)' },
                      { id: 'stretch', label: 'Stretch (Exact)' },
                    ].map((m) => (
                      <Button
                        key={m.id}
                        variant={presetFitMode === m.id ? 'primary' : 'outline'}
                        size="sm"
                        onClick={() => {
                          const nextMode = m.id as PresetFitMode;
                          setPresetFitMode(nextMode);
                          if (activePresetLabel) {
                            const found = DIMENSION_PRESETS.find((p) => p.label === activePresetLabel);
                            if (found) applyPreset(found.width, found.height, found.label, nextMode);
                          }
                        }}
                      >
                        {m.label}
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {DIMENSION_PRESETS.map((preset) => (
                    <Button
                      key={preset.label}
                      variant={activePresetLabel === preset.label ? 'primary' : 'outline'}
                      size="sm"
                      onClick={() => applyPreset(preset.width, preset.height, preset.label)}
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>

                <p className="text-[11px] text-slate-500 flex items-start gap-1.5">
                  <Info className="h-3.5 w-3.5 shrink-0 text-blue-600 mt-0.5" />
                  <span>
                    {presetFitMode === 'contain'
                      ? 'Fit Inside preserves original aspect ratio without cropping or stretching, so one side may be smaller than the preset.'
                      : presetFitMode === 'cover-crop'
                      ? 'Center Crop outputs exact preset pixels by trimming edges proportionally without stretching.'
                      : 'Stretch outputs exact preset pixels by unlocking aspect ratio, which may distort non-matching proportions.'}
                  </span>
                </p>
              </div>

              {/* Dimension Controls */}
              {resizeMode === 'dimensions' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
                  <div className="space-y-1.5">
                    <label htmlFor="resize-width-input" className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Width (px)
                    </label>
                    <Input
                      id="resize-width-input"
                      type="number"
                      min={1}
                      max={MAX_DIMENSION}
                      value={targetWidth || ''}
                      onChange={(e) => handleWidthChange(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="resize-height-input" className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Height (px)
                    </label>
                    <Input
                      id="resize-height-input"
                      type="number"
                      min={1}
                      max={MAX_DIMENSION}
                      value={targetHeight || ''}
                      onChange={(e) => handleHeightChange(e.target.value)}
                    />
                  </div>

                  <div className="pb-1">
                    <Button
                      variant={lockAspect ? 'primary' : 'outline'}
                      size="sm"
                      onClick={() => setLockAspect(!lockAspect)}
                      className="w-full"
                    >
                      {lockAspect ? <Lock className="h-3.5 w-3.5 mr-1" /> : <Unlock className="h-3.5 w-3.5 mr-1" />}
                      {lockAspect ? 'Aspect Ratio Locked' : 'Aspect Ratio Unlocked'}
                    </Button>
                  </div>
                </div>
              ) : (
                <Slider
                  label="Scale Percentage"
                  valueDisplay={`${percentage}%`}
                  min={10}
                  max={500}
                  value={percentage}
                  onChange={(e) => handlePercentageChange(Number(e.target.value))}
                />
              )}

              {/* Format & Quality Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
                <div className="space-y-1.5">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
                    Output Format
                  </span>
                  <div className="flex gap-2">
                    {[
                      { id: 'image/png', label: 'PNG' },
                      { id: 'image/jpeg', label: 'JPG' },
                      { id: 'image/webp', label: 'WebP' },
                    ].map((fmt) => (
                      <Button
                        key={fmt.id}
                        variant={format === fmt.id ? 'primary' : 'outline'}
                        size="sm"
                        onClick={() => setFormat(fmt.id as 'image/png' | 'image/jpeg' | 'image/webp')}
                      >
                        {fmt.label}
                      </Button>
                    ))}
                  </div>
                </div>

                {format !== 'image/png' && (
                  <Slider
                    label="Quality"
                    valueDisplay={`${quality}%`}
                    min={10}
                    max={100}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                  />
                )}
              </div>

              <p className="text-[11px] text-slate-500">
                Note: Resizing changes pixel dimensions (width × height). Output file size (KB/MB) also depends on output format and quality and is not guaranteed to hit a specific byte size.
              </p>
            </CardContent>
          </Card>

          {/* Previews */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card>
              <CardContent className="p-4 space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 flex justify-between">
                  <span>Original ({originalWidth}×{originalHeight})</span>
                  <span>{formatBytes(sourceFile.size)}</span>
                </div>
                <div className="flex items-center justify-center rounded-lg bg-slate-100/70 p-2 min-h-[300px] overflow-hidden">
                  {sourceUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={sourceUrl}
                      alt="Original Preview"
                      className="max-h-[300px] max-w-full rounded object-contain"
                    />
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4 space-y-2">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-500 flex justify-between">
                  <span>Resized ({targetWidth}×{targetHeight} {formatLabel})</span>
                  <span>{resizedBlob ? formatBytes(resizedBlob.size) : '...'}</span>
                </div>
                <div className="flex items-center justify-center rounded-lg bg-slate-100/70 p-2 min-h-[300px] overflow-hidden">
                  {resizedUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={resizedUrl}
                      alt="Resized Preview"
                      className="max-h-[300px] max-w-full rounded object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-400">
                      {isProcessing ? 'Rendering resized image...' : 'Ready'}
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
