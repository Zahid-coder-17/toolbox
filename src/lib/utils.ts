import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { trackFileDownload, trackResultCopy } from '@/lib/analytics';
import { type AnalyticsFormat, inferSafeFormatFromMime } from '@/lib/analytics-contract';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatBytes(bytes: number, decimals = 2): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export function copyToClipboard(text: string, toolId?: string): Promise<boolean> {
  const onSuccess = (ok: boolean): boolean => {
    if (ok && toolId) {
      trackResultCopy(toolId);
    }
    return ok;
  };

  if (navigator?.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).then(
      () => onSuccess(true),
      () => false
    );
  }
  // Fallback
  try {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.left = '-999999px';
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    const successful = document.execCommand('copy');
    document.body.removeChild(textArea);
    return Promise.resolve(onSuccess(Boolean(successful)));
  } catch {
    return Promise.resolve(false);
  }
}

export interface DownloadAnalyticsContext {
  toolId: string;
  outputFormat?: AnalyticsFormat;
}

export function downloadBlob(
  blob: Blob,
  filename: string,
  analytics?: DownloadAnalyticsContext
): void {
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    if (analytics?.toolId) {
      trackFileDownload(
        analytics.toolId,
        analytics.outputFormat ?? inferSafeFormatFromMime(blob.type),
        blob.size
      );
    }
  } catch {
    // Do not emit file_download if download initiation failed
  }
}

export function downloadText(
  text: string,
  filename: string,
  mimeType = 'text/plain',
  analytics?: DownloadAnalyticsContext
): void {
  const blob = new Blob([text], { type: `${mimeType};charset=utf-8` });
  downloadBlob(blob, filename, analytics);
}
