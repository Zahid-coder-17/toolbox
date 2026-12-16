import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PDFDocument } from 'pdf-lib';
import { saveConsent } from '@/components/consent/ConsentManager';
import { setInternalOptOutEnabled } from '@/lib/analytics';
import { JsonFormatter } from '@/components/tools/text/JsonFormatter';
import { Base64Tool } from '@/components/tools/text/Base64Tool';
import { CaseConverter } from '@/components/tools/text/CaseConverter';
import { UuidGenerator } from '@/components/tools/text/UuidGenerator';
import { PdfCompressor } from '@/components/tools/pdf/PdfCompressor';
import { PdfMerger } from '@/components/tools/pdf/PdfMerger';
import { PdfSplitter } from '@/components/tools/pdf/PdfSplitter';
import { PdfToJpg } from '@/components/tools/pdf/PdfToJpg';
import { ImageCompressor } from '@/components/tools/image/ImageCompressor';
import { ImageResizer } from '@/components/tools/image/ImageResizer';
import { JpgToPng } from '@/components/tools/image/JpgToPng';
import { PngToWebp } from '@/components/tools/image/PngToWebp';
import { HeicToJpg } from '@/components/tools/image/HeicToJpg';
import { FaviconGenerator } from '@/components/tools/image/FaviconGenerator';

vi.mock('heic2any', () => ({
  default: vi.fn(async ({ blob }: { blob: Blob }) => {
    if (blob.size === 13) throw new Error('PL842_EXCEPTION_SENTINEL');
    return new Blob(['jpg-data'], { type: 'image/jpeg' });
  }),
}));

vi.mock('pdfjs-dist', () => ({
  version: '4.10.38',
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: vi.fn(() => ({
    promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({
        getViewport: () => ({ width: 100, height: 100 }),
        render: () => ({ promise: Promise.resolve() }),
      }),
      destroy: async () => {},
    }),
  })),
}));

async function makeValidPdfFile(name = 'PL842_FILENAME_SENTINEL.pdf'): Promise<File> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]).drawText('ToolBox');
  const bytes = await doc.save();
  const file = new File([bytes as unknown as BlobPart], name, { type: 'application/pdf' });
  if (typeof file.arrayBuffer !== 'function') {
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    });
  }
  return file;
}

describe('PL-8.4.2: ALL 18 OPERATION LIFECYCLE INTEGRATION SUITE', () => {
  const origGaId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
  const origSynthMode = process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE;
  const origImage = globalThis.Image;

  beforeEach(() => {
    localStorage.clear();
    process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = 'G-TEST123456';
    process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE = '1';
    window.gtag = vi.fn();
    setInternalOptOutEnabled(false);
    saveConsent({
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'granted',
    });
    vi.clearAllMocks();

    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:mock-url') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      fillRect: vi.fn(),
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
      cb(new Blob(['img-bytes'], { type: 'image/png' }));
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,/9j/4AAQ');

    globalThis.Image = class MockImage {
      naturalWidth = 400;
      naturalHeight = 300;
      crossOrigin = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onload?.());
      }
    } as unknown as typeof Image;
  });

  afterEach(() => {
    globalThis.Image = origImage;
    if (origGaId === undefined) delete process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
    else process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = origGaId;
    if (origSynthMode === undefined) delete process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE;
    else process.env.NEXT_PUBLIC_ANALYTICS_SYNTHETIC_MODE = origSynthMode;
    vi.restoreAllMocks();
  });

  function emittedEvents(toolId?: string) {
    return (window.gtag as ReturnType<typeof vi.fn>).mock.calls
      .filter((c) => c[0] === 'event' && (!toolId || c[2]?.tool_id === toolId))
      .map((c) => ({ name: c[1], params: c[2] }));
  }

  it('OP11 & OP12: JsonFormatter formatJson and minifyJson emit start -> success / parse_failed without raw JSON', () => {
    render(<JsonFormatter />);
    const ta = screen.getByRole('textbox');
    fireEvent.change(ta, { target: { value: '{"secret":"PL842_RAW_JSON_SENTINEL"}' } });

    fireEvent.click(screen.getByRole('button', { name: /prettify/i }));
    fireEvent.click(screen.getByRole('button', { name: /minify/i }));
    fireEvent.change(ta, { target: { value: '{invalid' } });
    fireEvent.click(screen.getByRole('button', { name: /prettify/i }));

    const evs = emittedEvents('json-formatter');
    expect(evs.map((e) => e.name)).toEqual(['tool_start', 'tool_success', 'tool_start', 'tool_success', 'tool_start', 'tool_error']);
    expect(evs[5].params.error_code).toBe('parse_failed');
    expect(JSON.stringify(evs)).not.toContain('PL842_RAW_JSON_SENTINEL');
  });

  it('OP13, OP14 & OP15: Base64Tool encodeText, decodeText, and decodeDataUriToFile emit lifecycle without raw content', () => {
    render(<Base64Tool />);
    const ta = screen.getAllByRole('textbox')[0];
    fireEvent.change(ta, { target: { value: 'PL842_RAW_TEXT_SENTINEL' } });
    fireEvent.click(screen.getByRole('button', { name: /encode/i }));

    fireEvent.change(ta, { target: { value: 'SGVsbG8=' } });
    fireEvent.click(screen.getByRole('button', { name: /decode/i }));

    fireEvent.change(ta, { target: { value: '!!!bad-base64!!!' } });
    fireEvent.click(screen.getByRole('button', { name: /decode/i }));

    const evs = emittedEvents('base64-encoder-decoder');
    expect(evs.map((e) => e.name)).toEqual(['tool_start', 'tool_success', 'tool_start', 'tool_success', 'tool_start', 'tool_error']);
    expect(evs[5].params.error_code).toBe('decode_failed');
    expect(JSON.stringify(evs)).not.toContain('PL842_RAW_TEXT_SENTINEL');
  });

  it('OP16: CaseConverter convertCase emits start -> success without raw text', () => {
    render(<CaseConverter />);
    const ta = screen.getByRole('textbox');
    fireEvent.change(ta, { target: { value: 'PL842_RAW_TEXT_SENTINEL' } });
    fireEvent.click(screen.getByRole('button', { name: /upper case/i }));

    const evs = emittedEvents('case-converter');
    expect(evs.map((e) => e.name)).toEqual(['tool_start', 'tool_success']);
    expect(JSON.stringify(evs)).not.toContain('PL842_RAW_TEXT_SENTINEL');
  });

  it('OP17: UuidGenerator generateBatch emits lifecycle only on explicit Generate click (not on hydration)', () => {
    render(<UuidGenerator />);
    expect(emittedEvents('uuid-generator')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /generate/i }));
    expect(emittedEvents('uuid-generator').map((e) => e.name)).toEqual(['tool_start', 'tool_success']);
  });

  it('OP01 & OP18: PdfCompressor runStructureOptimization and runRasterizedCompression emit single lifecycle each', async () => {
    const file = await makeValidPdfFile();
    const { container } = render(<PdfCompressor />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(emittedEvents('pdf-compressor').map((e) => e.name)).toEqual(['tool_start', 'tool_success']);
    });
  });

  it('OP02: PdfMerger handleMerge emits one lifecycle sequence for multi-file merge', async () => {
    const f1 = await makeValidPdfFile('a.pdf');
    const f2 = await makeValidPdfFile('b.pdf');
    const { container } = render(<PdfMerger />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [f1, f2] } });

    await waitFor(() => expect(screen.getByRole('button', { name: /merge/i })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: /merge/i }));

    await waitFor(() => {
      expect(emittedEvents('pdf-merger').map((e) => e.name)).toEqual(['tool_start', 'tool_success']);
    });
  });

  it('OP03: PdfSplitter processSplit emits lifecycle for valid split', async () => {
    const file = await makeValidPdfFile();
    const { container } = render(<PdfSplitter />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(screen.getByRole('button', { name: /split/i })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: /split/i }));

    await waitFor(() => {
      expect(emittedEvents('pdf-splitter').map((e) => e.name)).toEqual(['tool_start', 'tool_success']);
    });
  });

  it('OP04: PdfToJpg renders PDF pages and emits one logical start -> success', async () => {
    const file = await makeValidPdfFile();
    const { container } = render(<PdfToJpg />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(emittedEvents('pdf-to-jpg').map((e) => e.name)).toEqual(['tool_start', 'tool_success']);
    });
  });

  it('OP05–OP10: Image tools (ImageCompressor, ImageResizer, JpgToPng, PngToWebp, HeicToJpg, FaviconGenerator) emit start -> success & error safely', async () => {
    const imgFile = new File(['pngdata'], 'PL842_FILENAME_SENTINEL.png', { type: 'image/png' });
    const jpgFile = new File(['jpgdata'], 'PL842_FILENAME_SENTINEL.jpg', { type: 'image/jpeg' });
    const heicFile = new File(['heicdata'], 'PL842_FILENAME_SENTINEL.heic', { type: 'image/heic' });
    const badHeic = new File(['1234567890123'], 'bad.heic', { type: 'image/heic' });

    const c1 = render(<ImageCompressor />).container;
    fireEvent.change(c1.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [imgFile] } });
    await waitFor(() => expect(emittedEvents('image-compressor').map((e) => e.name)).toEqual(['tool_start', 'tool_success']));

    const c2 = render(<ImageResizer />).container;
    fireEvent.change(c2.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [imgFile] } });
    await waitFor(() => expect(emittedEvents('image-resizer').map((e) => e.name)).toEqual(['tool_start', 'tool_success']));

    const c3 = render(<JpgToPng />).container;
    fireEvent.change(c3.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [jpgFile] } });
    await waitFor(() => expect(emittedEvents('jpg-to-png').map((e) => e.name)).toEqual(['tool_start', 'tool_success']));

    const c4 = render(<PngToWebp />).container;
    fireEvent.change(c4.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [imgFile] } });
    await waitFor(() => expect(emittedEvents('png-to-webp').map((e) => e.name)).toEqual(['tool_start', 'tool_success']));

    const c5 = render(<HeicToJpg />).container;
    fireEvent.change(c5.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [heicFile] } });
    await waitFor(() => expect(emittedEvents('heic-to-jpg').map((e) => e.name)).toEqual(['tool_start', 'tool_success']));
    const c5Err = render(<HeicToJpg />).container;
    fireEvent.change(c5Err.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [badHeic] } });
    await waitFor(() => expect(emittedEvents('heic-to-jpg').map((e) => e.name)).toEqual(['tool_start', 'tool_success', 'tool_start', 'tool_error']));
    expect(JSON.stringify(emittedEvents('heic-to-jpg'))).not.toContain('PL842_EXCEPTION_SENTINEL');

    const c6 = render(<FaviconGenerator />).container;
    fireEvent.change(c6.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [imgFile] } });
    await waitFor(() => expect(emittedEvents('favicon-generator').map((e) => e.name)).toEqual(['tool_start', 'tool_success']));
  });

  it('OP15: Base64Tool decodeDataUriToFile emits tool_start, tool_success, and file_download on valid Data URI without raw leakage', async () => {
    const origFileReader = globalThis.FileReader;
    const validDataUri = 'data:text/plain;base64,UEw4NDNfT1AxNV9QQVlMT0FEX1NFTlRJTkVM';
    class MockFileReader {
      result: string | ArrayBuffer | null = null;
      onload: (() => void) | null = null;
      readAsDataURL() {
        this.result = validDataUri;
        this.onload?.();
      }
    }
    globalThis.FileReader = MockFileReader as unknown as typeof FileReader;

    try {
      const { container } = render(<Base64Tool />);
      fireEvent.click(screen.getByRole('button', { name: /file to base64/i }));
      const file = new File(['hello'], 'PL843_OP15_FILENAME_SENTINEL.txt', { type: 'text/plain' });
      const input = container.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [file] } });

      await waitFor(() => expect(screen.getByRole('button', { name: /download file/i })).toBeTruthy());
      fireEvent.click(screen.getByRole('button', { name: /download file/i }));

      const evs = emittedEvents('base64-encoder-decoder');
      expect(evs.map((e) => e.name)).toEqual(['tool_start', 'tool_success', 'file_download']);
      expect(evs[0].params.operation).toBe('decode');
      expect(evs[1].params.operation).toBe('decode');
      expect(evs[2].params.tool_id).toBe('base64-encoder-decoder');
      expect(JSON.stringify(evs)).not.toContain('PL843_OP15_PAYLOAD_SENTINEL');
      expect(JSON.stringify(evs)).not.toContain('PL843_OP15_FILENAME_SENTINEL');
      expect(JSON.stringify(evs)).not.toContain(validDataUri);
    } finally {
      globalThis.FileReader = origFileReader;
    }
  });

  it('OP15 failure: Base64Tool decodeDataUriToFile emits tool_start -> tool_error without false success or download on malformed Data URI', async () => {
    const origFileReader = globalThis.FileReader;
    const badDataUri = 'data:text/plain;base64,!!!PL843_OP15_BAD_INPUT_SENTINEL!!!';
    class MockBadFileReader {
      result: string | ArrayBuffer | null = null;
      onload: (() => void) | null = null;
      readAsDataURL() {
        this.result = badDataUri;
        this.onload?.();
      }
    }
    globalThis.FileReader = MockBadFileReader as unknown as typeof FileReader;

    try {
      const { container } = render(<Base64Tool />);
      fireEvent.click(screen.getByRole('button', { name: /file to base64/i }));
      const file = new File(['bad'], 'PL843_OP15_FILENAME_SENTINEL.txt', { type: 'text/plain' });
      const input = container.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [file] } });

      await waitFor(() => expect(screen.getByRole('button', { name: /download file/i })).toBeTruthy());
      fireEvent.click(screen.getByRole('button', { name: /download file/i }));

      const evs = emittedEvents('base64-encoder-decoder');
      expect(evs.map((e) => e.name)).toEqual(['tool_start', 'tool_error']);
      expect(evs[1].params.error_code).toBe('decode_failed');
      expect(evs.filter((e) => e.name === 'tool_success')).toHaveLength(0);
      expect(evs.filter((e) => e.name === 'file_download')).toHaveLength(0);
      expect(JSON.stringify(evs)).not.toContain('PL843_OP15_BAD_INPUT_SENTINEL');
      expect(JSON.stringify(evs)).not.toContain('PL843_OP15_FILENAME_SENTINEL');
    } finally {
      globalThis.FileReader = origFileReader;
    }
  });

  it('suppresses terminal events when consent is withdrawn mid-operation even after re-grant', async () => {
    const file = await makeValidPdfFile();
    const { container } = render(<PdfCompressor />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    // Withdraw consent immediately before async arrayBuffer/pdf-lib finishes, then regrant
    saveConsent({ ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' });
    saveConsent({ ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });

    await new Promise((r) => setTimeout(r, 150));
    expect(emittedEvents('pdf-compressor').filter((e) => e.name === 'tool_success')).toHaveLength(0);
  });
});
