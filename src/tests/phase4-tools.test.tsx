import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { CharacterCounter, countSentences, countGraphemes } from '@/components/tools/text/CharacterCounter';
import {
  TextDiffChecker,
  buildLineDiffRows,
  formatDiffForCopy,
} from '@/components/tools/text/TextDiffChecker';
import { ImageResizer } from '@/components/tools/image/ImageResizer';
import { PdfCompressor, optimizePdfStructure } from '@/components/tools/pdf/PdfCompressor';
import { diffLines } from 'diff';

describe('PHASE 4: SEARCH-INTENT TOOL IMPROVEMENTS & REGRESSION SUITE', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('Character Counter: Sentence Counting, Unicode & Custom Limit', () => {
    it('counts English, multiline, multiple-punctuation, Unicode, Arabic, and empty text', () => {
      expect(countSentences('')).toBe(0);
      expect(countSentences('   \n  ')).toBe(0);
      expect(countSentences('Hello world. How are you? Great!')).toBe(3);
      expect(countSentences('Wait... really?! Yes.')).toBeGreaterThanOrEqual(2);
      expect(countSentences('Line one.\nLine two.\nLine three!')).toBeGreaterThanOrEqual(3);
      expect(countSentences('Dr. Smith went to Washington.')).toBeGreaterThanOrEqual(1);
      expect(countSentences('مرحبا بكم! كيف حالكم؟ بخير.')).toBe(3);
      expect(countSentences('తెలుగు వాక్యం. మరో వాక్యం!')).toBe(2);
      expect(countSentences('你好。世界！')).toBe(2);
    });

    it('distinguishes UTF-16 code units, Unicode code points, and grapheme clusters for combined emoji', () => {
      const familyEmoji = '👨‍👩‍👧‍👦';
      expect(familyEmoji.length).toBe(11); // UTF-16 code units
      expect([...familyEmoji].length).toBe(7); // Unicode code points
      expect(countGraphemes(familyEmoji)).toBe(1); // User-perceived grapheme cluster
      expect(countGraphemes('e\u0301')).toBe(1);
      expect(countGraphemes('Hello 🚀')).toBe(7);
    });

    it('supports custom character limit without truncating user text', () => {
      render(<CharacterCounter />);
      const textarea = screen.getByLabelText('Character counter input') as HTMLTextAreaElement;
      const limitInput = screen.getByLabelText('Custom character limit') as HTMLInputElement;

      fireEvent.change(textarea, { target: { value: 'Hello World!' } }); // 12 chars
      fireEvent.change(limitInput, { target: { value: '20' } });

      expect(screen.getByText('8 characters remaining')).toBeInTheDocument();
      expect(textarea.value).toBe('Hello World!');

      fireEvent.change(limitInput, { target: { value: '5' } });
      expect(screen.getByText('Limit exceeded by 7 characters')).toBeInTheDocument();
      expect(textarea.value).toBe('Hello World!'); // Never truncated

      fireEvent.change(limitInput, { target: { value: '0' } });
      expect(screen.getByRole('alert')).toHaveTextContent(/between 1 and 10,000,000/i);
    });
  });

  describe('Text Diff Checker: Line Numbers, Ignore Case & Copy Diff', () => {
    it('builds accurate line numbers for original, modified, added, removed, and unchanged lines', () => {
      const changes = diffLines('line1\nline2\nline3\n', 'line1\nline2-edited\nline3\nline4\n');
      const rows = buildLineDiffRows(changes);

      expect(rows.some((r) => r.type === 'unchanged' && r.origLine === 1 && r.modLine === 1)).toBe(true);
      expect(rows.some((r) => r.type === 'removed' && r.origLine === 2 && r.modLine === null)).toBe(true);
      expect(rows.some((r) => r.type === 'added' && r.origLine === null && r.modLine === 2)).toBe(true);
      expect(rows.some((r) => r.type === 'added' && r.origLine === null && r.modLine === 4)).toBe(true);

      const copiedText = formatDiffForCopy('lines', rows, changes);
      expect(copiedText).toContain('- line2');
      expect(copiedText).toContain('+ line2-edited');
      expect(copiedText).toContain('+ line4');
    });

    it('handles Ignore Case without altering displayed original or modified text', () => {
      render(<TextDiffChecker />);
      const origInput = screen.getByLabelText('Original text input') as HTMLTextAreaElement;
      const modInput = screen.getByLabelText('Modified text input') as HTMLTextAreaElement;
      const ignoreCaseCheckbox = screen.getByLabelText('Ignore Case') as HTMLInputElement;

      fireEvent.change(origInput, { target: { value: 'Hello World' } });
      fireEvent.change(modInput, { target: { value: 'hello world' } });

      expect(screen.getByText('+1 Additions')).toBeInTheDocument();
      fireEvent.click(ignoreCaseCheckbox);

      // Case-insensitive comparison treats them as unchanged while preserving user input casing
      expect(screen.getByText('1 Unchanged')).toBeInTheDocument();
      expect(origInput.value).toBe('Hello World');
      expect(modInput.value).toBe('hello world');
    });

    it('handles empty original, empty modified, and 150,000-character guard cleanly', () => {
      render(<TextDiffChecker />);
      const origInput = screen.getByLabelText('Original text input') as HTMLTextAreaElement;
      const modInput = screen.getByLabelText('Modified text input') as HTMLTextAreaElement;

      fireEvent.change(origInput, { target: { value: '' } });
      fireEvent.change(modInput, { target: { value: 'added line' } });
      expect(screen.getByText('+1 Additions')).toBeInTheDocument();

      fireEvent.change(origInput, { target: { value: 'removed line' } });
      fireEvent.change(modInput, { target: { value: '' } });
      expect(screen.getByText('-1 Deletions')).toBeInTheDocument();

      const huge = 'a'.repeat(150001);
      fireEvent.change(origInput, { target: { value: huge } });
      expect(screen.getByRole('alert')).toHaveTextContent(/150,000 characters/i);
    });
  });

  describe('Image Resizer: Presets, Aspect Modes & Validation', () => {
    it('renders upload dropzone initially and validates image file type', () => {
      const { container } = render(<ImageResizer />);
      expect(screen.getByText(/Select or drop an image to resize/i)).toBeInTheDocument();
      const input = container.querySelector('input[type="file"]') as HTMLInputElement;
      const badFile = new File(['hello'], 'test.txt', { type: 'text/plain' });
      fireEvent.change(input, { target: { files: [badFile] } });
      expect(screen.getByRole('alert')).toHaveTextContent(/Unsupported file type/i);
    });

    it('preserves active sourceUrl across repeated resizing, revokes replaced URLs, and cleans up on unmount', async () => {
      let urlCounter = 0;
      const activeUrls = new Set<string>();
      const revokedUrls: string[] = [];

      vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
        const u = `blob:test-${++urlCounter}`;
        activeUrls.add(u);
        return u;
      });
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u: string) => {
        activeUrls.delete(u);
        revokedUrls.push(u);
      });

      const origImage = globalThis.Image;
      class MockImage {
        naturalWidth = 400;
        naturalHeight = 300;
        crossOrigin = '';
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        private _src = '';
        set src(val: string) {
          this._src = val;
          setTimeout(() => {
            if (activeUrls.has(val)) {
              this.onload?.();
            } else {
              this.onerror?.();
            }
          }, 0);
        }
        get src() {
          return this._src;
        }
      }
      globalThis.Image = MockImage as unknown as typeof Image;

      const origGetContext = HTMLCanvasElement.prototype.getContext;
      const origToBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
        fillStyle: '',
        fillRect: vi.fn(),
        clearRect: vi.fn(),
        drawImage: vi.fn(),
        imageSmoothingEnabled: true,
        imageSmoothingQuality: 'high',
      })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.toBlob = vi.fn((cb: BlobCallback) => {
        setTimeout(() => cb(new Blob(['png'], { type: 'image/png' })), 0);
      }) as unknown as typeof HTMLCanvasElement.prototype.toBlob;

      try {
        const { container, unmount } = render(<ImageResizer />);
        const input = container.querySelector('input[type="file"]') as HTMLInputElement;
        const file1 = new File(['img1'], 'photo1.png', { type: 'image/png' });
        fireEvent.change(input, { target: { files: [file1] } });

        await waitFor(() => {
          expect(screen.getByText(/100 × 100 px/)).toBeInTheDocument();
          expect(screen.getByRole('button', { name: /Download Resized/i })).not.toBeDisabled();
        });

        expect(activeUrls.has('blob:test-1')).toBe(true);
        expect(revokedUrls).not.toContain('blob:test-1');

        fireEvent.click(screen.getByRole('button', { name: '100 × 100 px' }));
        await waitFor(() => {
          expect(revokedUrls).toContain('blob:test-2');
        });
        expect(activeUrls.has('blob:test-1')).toBe(true);
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Reset/i }));
        await waitFor(() => {
          expect(revokedUrls).toContain('blob:test-1');
        });

        unmount();
        expect(activeUrls.size).toBe(0);
      } finally {
        globalThis.Image = origImage;
        HTMLCanvasElement.prototype.getContext = origGetContext;
        HTMLCanvasElement.prototype.toBlob = origToBlob;
      }
    });
  });

  describe('PDF Compressor: Real Synthetic PDF Benchmarks & Honest Error Handling', () => {
    it('renders upload dropzone cleanly without fake Standard/High/Maximum presets', () => {
      render(<PdfCompressor />);
      expect(screen.getByText(/Select or drop a PDF document to compress/i)).toBeInTheDocument();
      expect(screen.queryByText('Maximum Compression')).not.toBeInTheDocument();
    });

    it('benchmarks optimizePdfStructure across text, multi-page, mixed/landscape, and already-optimized PDFs', async () => {
      // 1. Text-based single-page PDF
      const doc1 = await PDFDocument.create();
      const font = await doc1.embedFont(StandardFonts.Helvetica);
      const p1 = doc1.addPage([612, 792]);
      p1.drawText('ToolBox Phase 4 Benchmark Text PDF', { x: 50, y: 700, size: 16, font });
      const raw1 = await doc1.save({ useObjectStreams: false });
      const res1 = await optimizePdfStructure(raw1);
      expect(res1.valid).toBe(true);
      expect(res1.pageCount).toBe(1);
      expect(res1.pageSizes[0]).toEqual({ width: 612, height: 792 });

      // 2. Multi-page (5 pages) + mixed landscape/portrait sizes
      const doc2 = await PDFDocument.create();
      doc2.addPage([612, 792]); // Letter portrait
      doc2.addPage([792, 612]); // Letter landscape
      doc2.addPage([595, 842]); // A4 portrait
      doc2.addPage([842, 595]); // A4 landscape
      doc2.addPage([400, 400]); // Square
      const raw2 = await doc2.save({ useObjectStreams: false });
      const res2 = await optimizePdfStructure(raw2);
      expect(res2.valid).toBe(true);
      expect(res2.pageCount).toBe(5);
      expect(res2.pageSizes[1]).toEqual({ width: 792, height: 612 });

      // 3. Already-optimized PDF (idempotent check)
      const res3 = await optimizePdfStructure(res2.bytes);
      expect(res3.valid).toBe(true);
      expect(res3.pageCount).toBe(5);

      // 4. Corrupted PDF rejection
      const badBytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
      await expect(optimizePdfStructure(badBytes)).rejects.toThrow(/Failed to process PDF/i);

      console.info(
        `[PDF BENCHMARK] Text 1p: ${raw1.length} -> ${res1.bytes.length} B | Mixed 5p: ${raw2.length} -> ${res2.bytes.length} B | Already-opt 5p: ${res2.bytes.length} -> ${res3.bytes.length} B`
      );
    });
  });
});
