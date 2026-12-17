import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { CharacterCounter, countSentences, countGraphemes } from '@/components/tools/text/CharacterCounter';
import {
  TextDiffChecker,
  buildLineDiffRows,
  formatDiffForCopy,
  readValidatedTextFile,
  MAX_DIFF_FILE_SIZE_BYTES,
  MAX_RENDERED_DIFF_ROWS,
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

    it('tracks empty, remaining, exact limit reached, exceeded, and clear custom limit states for limit 100', () => {
      render(<CharacterCounter />);
      const textarea = screen.getByLabelText('Character counter input') as HTMLTextAreaElement;
      const limitInput = screen.getByLabelText('Custom character limit') as HTMLInputElement;

      fireEvent.change(limitInput, { target: { value: '100' } });
      expect(screen.getByText('100 characters remaining')).toBeInTheDocument();

      fireEvent.change(textarea, { target: { value: 'a'.repeat(80) } });
      expect(screen.getByText('20 characters remaining')).toBeInTheDocument();

      fireEvent.change(textarea, { target: { value: 'a'.repeat(100) } });
      expect(screen.getByText('Limit reached (0 characters remaining)')).toBeInTheDocument();

      fireEvent.change(textarea, { target: { value: 'a'.repeat(120) } });
      expect(screen.getByText('Limit exceeded by 20 characters')).toBeInTheDocument();
      expect(textarea.value.length).toBe(120);

      fireEvent.click(screen.getByRole('button', { name: 'Clear custom limit' }));
      expect(limitInput.value).toBe('');
      expect(screen.queryByText(/Limit exceeded/i)).not.toBeInTheDocument();
    });

    it('handles Unicode scripts, diacritics, emojis, flags, and whitespace types consistently', () => {
      expect(countGraphemes('👍🏽')).toBe(1);
      expect([... '👍🏽'].length).toBe(2);
      expect(countGraphemes('🇮🇳')).toBe(1);
      expect([... '🇮🇳'].length).toBe(2);
      expect(countGraphemes('مَرْحَبًا')).toBe(5);
      expect(countGraphemes('తెలుగు')).toBe(3);

      render(<CharacterCounter />);
      const textarea = screen.getByLabelText('Character counter input') as HTMLTextAreaElement;
      // Spaces, tabs, newlines, and non-breaking spaces are all excluded from No Spaces
      fireEvent.change(textarea, { target: { value: 'a b\tc\nd\u00A0e' } });
      expect(screen.getByText('9')).toBeInTheDocument(); // 5 letters + 4 whitespace chars
    });

    it('falls back cleanly when Intl.Segmenter is unavailable', () => {
      const origSegmenter = Intl.Segmenter;
      vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined });
      try {
        expect(countGraphemes('👨‍👩‍👧‍👦')).toBe(7); // Falls back to code points
        expect(countSentences('First sentence. Second sentence!')).toBe(2);
      } finally {
        vi.stubGlobal('Intl', { ...Intl, Segmenter: origSegmenter });
      }
    });

    it('supports interactive platform limit presets, exact/over-limit status, Unicode, and custom override without truncating text', () => {
      render(<CharacterCounter />);
      const textarea = screen.getByLabelText('Character counter input') as HTMLTextAreaElement;
      const limitInput = screen.getByLabelText('Custom character limit') as HTMLInputElement;

      const seoTitleBtn = screen.getByRole('button', { name: 'Google SEO Title (60)' });
      const smsBtn = screen.getByRole('button', { name: 'SMS GSM-7 (160)' });
      const metaBtn = screen.getByRole('button', { name: 'Meta Description (160)' });

      // Empty input + preset selection
      fireEvent.click(seoTitleBtn);
      expect(limitInput.value).toBe('60');
      expect(seoTitleBtn).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByText('60 characters remaining')).toBeInTheDocument();

      // Exact limit (60 chars)
      const exact60 = 'a'.repeat(60);
      fireEvent.change(textarea, { target: { value: exact60 } });
      expect(screen.getByText('Limit reached (0 characters remaining)')).toBeInTheDocument();
      expect(textarea.value).toBe(exact60);

      // Over limit (65 chars including Unicode emoji & spaces -> no truncation)
      const over65 = 'a'.repeat(63) + ' 😀';
      fireEvent.change(textarea, { target: { value: over65 } });
      expect(screen.getByText('Limit exceeded by 5 characters')).toBeInTheDocument();
      expect(textarea.value).toBe(over65);

      // Switch to SMS GSM-7 (160) vs Meta Description (160) -> distinct aria-pressed state
      fireEvent.click(smsBtn);
      expect(limitInput.value).toBe('160');
      expect(smsBtn).toHaveAttribute('aria-pressed', 'true');
      expect(metaBtn).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByText('95 characters remaining')).toBeInTheDocument();

      fireEvent.click(metaBtn);
      expect(metaBtn).toHaveAttribute('aria-pressed', 'true');
      expect(smsBtn).toHaveAttribute('aria-pressed', 'false');

      // Manual custom limit clears preset selection
      fireEvent.change(limitInput, { target: { value: '50' } });
      expect(metaBtn).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByText('Limit exceeded by 15 characters')).toBeInTheDocument();
      expect(textarea.value).toBe(over65);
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

    it('validates UTF-8 text files, empty files, Unicode/BOM, and rejects oversized, binary, and invalid UTF-8 files', async () => {
      const utf8File = new File(['مرحبا\nతెలుగు\n👨‍👩‍👧‍👦\t  '], 'notes.txt', { type: 'text/plain' });
      expect(await readValidatedTextFile(utf8File)).toBe('مرحبا\nతెలుగు\n👨‍👩‍👧‍👦\t  ');

      const emptyFile = new File([], 'empty.log', { type: 'text/plain' });
      expect(await readValidatedTextFile(emptyFile)).toBe('');

      const bomBytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x62, 0x63]);
      const bomFile = new File([bomBytes], 'bom.txt', { type: 'text/plain' });
      expect(await readValidatedTextFile(bomFile)).toBe('abc');

      const oversized = new File(['x'], 'big.txt', { type: 'text/plain' });
      Object.defineProperty(oversized, 'size', { value: MAX_DIFF_FILE_SIZE_BYTES + 1 });
      await expect(readValidatedTextFile(oversized)).rejects.toThrow(/1 MiB/i);

      const pdfFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])], 'fake.txt', { type: 'text/plain' });
      await expect(readValidatedTextFile(pdfFile)).rejects.toThrow(/binary/i);

      const badUtf8 = new File([new Uint8Array([0xff, 0xfe, 0x80])], 'bad.txt', { type: 'text/plain' });
      await expect(readValidatedTextFile(badUtf8)).rejects.toThrow(/UTF-8/i);
    });

    it('imports original and modified files independently, marks edits, and guards against stale async reads', async () => {
      render(<TextDiffChecker />);
      const origInput = screen.getByLabelText('Original text input') as HTMLTextAreaElement;
      const modInput = screen.getByLabelText('Modified text input') as HTMLTextAreaElement;
      const origFileEl = screen.getByLabelText('Original text file input') as HTMLInputElement;
      const modFileEl = screen.getByLabelText('Modified text file input') as HTMLInputElement;

      const f1 = new File(['alpha\nbeta'], 'a.txt', { type: 'text/plain' });
      const f2 = new File(['alpha\ngamma'], 'b.txt', { type: 'text/plain' });

      fireEvent.change(origFileEl, { target: { files: [f1] } });
      fireEvent.change(modFileEl, { target: { files: [f2] } });

      await waitFor(() => {
        expect(origInput.value).toBe('alpha\nbeta');
        expect(modInput.value).toBe('alpha\ngamma');
      });
      expect(screen.getByText('File: a.txt')).toBeInTheDocument();
      expect(screen.getByText('File: b.txt')).toBeInTheDocument();

      // Editing imported text marks 'Edited since import'
      fireEvent.change(origInput, { target: { value: 'alpha\ndelta' } });
      expect(screen.getByText('Edited since import')).toBeInTheDocument();

      // Stale async read protection: slow read resolves after newer manual edit
      let resolveSlow!: (buf: ArrayBuffer) => void;
      const slowFile = new File(['slow'], 'slow.txt', { type: 'text/plain' });
      Object.defineProperty(slowFile, 'arrayBuffer', {
        value: () => new Promise<ArrayBuffer>((res) => { resolveSlow = res; }),
      });
      fireEvent.change(origFileEl, { target: { files: [slowFile] } });
      fireEvent.change(origInput, { target: { value: 'newer-manual-text' } });
      resolveSlow(new TextEncoder().encode('stale-file-text').buffer);
      await waitFor(() => {
        expect(origInput.value).toBe('newer-manual-text');
      });
    });

    it('protects against File A->File B race, Clear during read, invalid newer file, read failure, unmount, and 150k boundary', async () => {
      const { unmount } = render(<TextDiffChecker />);
      const origInput = screen.getByLabelText('Original text input') as HTMLTextAreaElement;
      const modInput = screen.getByLabelText('Modified text input') as HTMLTextAreaElement;
      const origFileEl = screen.getByLabelText('Original text file input') as HTMLInputElement;

      // 1. File A slow read vs File B fast read -> B wins
      let resA!: (b: ArrayBuffer) => void;
      const fileA = new File(['A'], 'a.txt', { type: 'text/plain' });
      Object.defineProperty(fileA, 'arrayBuffer', { value: () => new Promise<ArrayBuffer>((r) => { resA = r; }) });
      const fileB = new File(['file-B-content'], 'b.txt', { type: 'text/plain' });

      fireEvent.change(origFileEl, { target: { files: [fileA] } });
      fireEvent.change(origFileEl, { target: { files: [fileB] } });
      await waitFor(() => expect(origInput.value).toBe('file-B-content'));
      resA(new TextEncoder().encode('stale-A').buffer);
      await waitFor(() => expect(origInput.value).toBe('file-B-content'));

      // 2. Clear during pending read
      let resC!: (b: ArrayBuffer) => void;
      const fileC = new File(['C'], 'c.txt', { type: 'text/plain' });
      Object.defineProperty(fileC, 'arrayBuffer', { value: () => new Promise<ArrayBuffer>((r) => { resC = r; }) });
      fireEvent.change(origFileEl, { target: { files: [fileC] } });
      fireEvent.click(screen.getByRole('button', { name: 'Clear both texts' }));
      resC(new TextEncoder().encode('stale-C').buffer);
      await waitFor(() => expect(origInput.value).toBe(''));

      // 3. Simulated read failure preserves valid existing text
      fireEvent.change(origInput, { target: { value: 'valid-kept' } });
      const failFile = new File(['x'], 'fail.txt', { type: 'text/plain' });
      Object.defineProperty(failFile, 'arrayBuffer', { value: () => Promise.reject(new Error('Disk read error')) });
      fireEvent.change(origFileEl, { target: { files: [failFile] } });
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Failed to read/i));
      expect(origInput.value).toBe('valid-kept');

      // 4. Exact 150,000 boundary runs; 150,001 pauses
      fireEvent.change(origInput, { target: { value: 'a'.repeat(75000) } });
      fireEvent.change(modInput, { target: { value: 'a'.repeat(75000) } });
      expect(screen.getByText('1 Unchanged')).toBeInTheDocument();
      fireEvent.change(modInput, { target: { value: 'a'.repeat(75001) } });
      expect(screen.getByText(/Combined input exceeds 150,000 characters/i)).toBeInTheDocument();

      // 5. Unmount during pending read causes no crash
      let resU!: (b: ArrayBuffer) => void;
      const fileU = new File(['U'], 'u.txt', { type: 'text/plain' });
      Object.defineProperty(fileU, 'arrayBuffer', { value: () => new Promise<ArrayBuffer>((r) => { resU = r; }) });
      fireEvent.change(origFileEl, { target: { files: [fileU] } });
      unmount();
      resU(new TextEncoder().encode('after-unmount').buffer);
    });

    it('bounds rendered diff rows to MAX_RENDERED_DIFF_ROWS and paginates accurately', () => {
      expect(MAX_RENDERED_DIFF_ROWS).toBe(1000);
      const { unmount } = render(<TextDiffChecker />);
      const origInput = screen.getByLabelText('Original text input');
      const modInput = screen.getByLabelText('Modified text input');

      // 1. 999 logical rows -> no pagination
      const text999 = Array.from({ length: 999 }, (_, i) => `row-${i + 1}`).join('\n');
      fireEvent.change(origInput, { target: { value: text999 } });
      fireEvent.change(modInput, { target: { value: text999 } });
      expect(screen.queryByRole('region', { name: 'Comparison preview pagination' })).not.toBeInTheDocument();

      // 2. 1,000 logical rows -> no pagination
      const text1000 = Array.from({ length: 1000 }, (_, i) => `row-${i + 1}`).join('\n');
      fireEvent.change(origInput, { target: { value: text1000 } });
      fireEvent.change(modInput, { target: { value: text1000 } });
      expect(screen.queryByRole('region', { name: 'Comparison preview pagination' })).not.toBeInTheDocument();

      // 3. 1,001 logical rows -> 2 pages (1-1000, then 1001-1001)
      const text1001 = Array.from({ length: 1001 }, (_, i) => `row-${i + 1}`).join('\n');
      fireEvent.change(origInput, { target: { value: text1001 } });
      fireEvent.change(modInput, { target: { value: text1001 } });
      const pagination = screen.getByRole('region', { name: 'Comparison preview pagination' });
      expect(screen.getByText('Showing rows 1–1,000 of 1,001')).toBeInTheDocument();
      expect(pagination).toHaveTextContent('Page 1 of 2');
      const prevBtn = screen.getByRole('button', { name: 'Previous diff page' });
      const nextBtn = screen.getByRole('button', { name: 'Next diff page' });
      expect(prevBtn).toBeDisabled();
      expect(nextBtn).toBeEnabled();

      fireEvent.click(nextBtn);
      expect(screen.getByText('Showing rows 1,001–1,001 of 1,001')).toBeInTheDocument();
      expect(pagination).toHaveTextContent('Page 2 of 2');
      expect(prevBtn).toBeEnabled();
      expect(nextBtn).toBeDisabled();

      // 4. Multi-page fixture (2,500 lines with change on line 2,499) preserves full stats & Copy Diff
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: writeTextMock },
        configurable: true,
      });

      const orig2500 = Array.from({ length: 2500 }, (_, i) => `line-${i + 1}`).join('\n');
      const mod2500Arr = Array.from({ length: 2500 }, (_, i) => (i === 2498 ? 'line-2499-edited' : `line-${i + 1}`));
      const mod2500 = mod2500Arr.join('\n');
      fireEvent.change(origInput, { target: { value: orig2500 } });
      fireEvent.change(modInput, { target: { value: mod2500 } });

      // Reset to page 1 on edit
      expect(screen.getByRole('region', { name: 'Comparison preview pagination' })).toHaveTextContent('Page 1 of 3');
      // Full statistics preserved across all pages
      expect(screen.getByText('+1 Additions')).toBeInTheDocument();
      expect(screen.getByText('-1 Deletions')).toBeInTheDocument();

      // Copy Diff includes change beyond page 1 (line 2499)
      fireEvent.click(screen.getByRole('button', { name: 'Copy comparison results' }));
      expect(writeTextMock).toHaveBeenCalledTimes(1);
      const copied = writeTextMock.mock.calls[0][0] as string;
      expect(copied).toContain('- line-2499');
      expect(copied).toContain('+ line-2499-edited');

      // Navigate to page 2, then toggle Unified View -> resets to page 1 and still paginates
      fireEvent.click(screen.getByRole('button', { name: 'Next diff page' }));
      expect(screen.getByRole('region', { name: 'Comparison preview pagination' })).toHaveTextContent('Page 2 of 3');
      fireEvent.click(screen.getByRole('button', { name: 'Unified View' }));
      expect(screen.getByRole('region', { name: 'Comparison preview pagination' })).toHaveTextContent('Page 1 of 3');

      // Navigate to page 2, then toggle Ignore Case -> resets to page 1
      fireEvent.click(screen.getByRole('button', { name: 'Next diff page' }));
      expect(screen.getByRole('region', { name: 'Comparison preview pagination' })).toHaveTextContent('Page 2 of 3');
      fireEvent.click(screen.getByLabelText(/Ignore Case/i));
      expect(screen.getByRole('region', { name: 'Comparison preview pagination' })).toHaveTextContent('Page 1 of 3');

      unmount();
    }, 15000);

    it('filters Changed Lines Only while preserving line numbers, full statistics, identical-input feedback, and full restoration', () => {
      render(<TextDiffChecker />);
      const origInput = screen.getByLabelText('Original text input');
      const modInput = screen.getByLabelText('Modified text input');
      const changedOnlyCheckbox = screen.getByLabelText('Changed Lines Only') as HTMLInputElement;

      // Mixed changes: line 1 unchanged, line 2 modified, line 3 unchanged, line 4 added
      fireEvent.change(origInput, { target: { value: 'alpha\nbeta\ngamma\n' } });
      fireEvent.change(modInput, { target: { value: 'alpha\nbeta-v2\ngamma\ndelta\n' } });

      expect(screen.getByText('+2 Additions')).toBeInTheDocument();
      expect(screen.getByText('-1 Deletions')).toBeInTheDocument();
      expect(screen.getByText('2 Unchanged')).toBeInTheDocument();

      // Enable Changed Lines Only -> unchanged lines hidden, full stats preserved, original line numbers preserved
      fireEvent.click(changedOnlyCheckbox);
      expect(changedOnlyCheckbox).toBeChecked();
      expect(screen.getByText('+2 Additions')).toBeInTheDocument();
      expect(screen.getByText('-1 Deletions')).toBeInTheDocument();
      expect(screen.getByText('2 Unchanged')).toBeInTheDocument();
      expect(screen.getByText('beta-v2')).toBeInTheDocument();
      expect(screen.getByText('delta')).toBeInTheDocument();
      expect(screen.queryByText('alpha')).not.toBeInTheDocument();
      expect(screen.queryByText('gamma')).not.toBeInTheDocument();

      // Restore full comparison
      fireEvent.click(changedOnlyCheckbox);
      expect(screen.getAllByText('alpha').length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByText('gamma').length).toBeGreaterThanOrEqual(2);

      // Identical inputs with Changed Lines Only -> clear status message
      fireEvent.change(origInput, { target: { value: 'same-1\nsame-2' } });
      fireEvent.change(modInput, { target: { value: 'same-1\nsame-2' } });
      fireEvent.click(changedOnlyCheckbox);
      expect(screen.getByText(/No changed lines found \(2 unchanged lines hidden\)/i)).toBeInTheDocument();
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

    it('scales a 400x300 image by percentage (100%, 50% -> 200x150, 25% -> 100x75) with matching canvas dimensions', async () => {
      let urlCounter = 0;
      const activeUrls = new Set<string>();
      const canvasSizes: Array<{ width: number; height: number }> = [];

      vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
        const u = `blob:pct-test-${++urlCounter}`;
        activeUrls.add(u);
        return u;
      });
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u: string) => {
        activeUrls.delete(u);
      });

      const origImage = globalThis.Image;
      class MockImage400x300 {
        naturalWidth = 400;
        naturalHeight = 300;
        crossOrigin = '';
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        private _src = '';
        set src(val: string) {
          this._src = val;
          setTimeout(() => {
            if (activeUrls.has(val)) this.onload?.();
            else this.onerror?.();
          }, 0);
        }
        get src() {
          return this._src;
        }
      }
      globalThis.Image = MockImage400x300 as unknown as typeof Image;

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
      HTMLCanvasElement.prototype.toBlob = vi.fn(function (this: HTMLCanvasElement, cb: BlobCallback) {
        canvasSizes.push({ width: this.width, height: this.height });
        setTimeout(() => cb(new Blob(['png'], { type: 'image/png' })), 0);
      }) as unknown as typeof HTMLCanvasElement.prototype.toBlob;

      try {
        const { container } = render(<ImageResizer />);
        const input = container.querySelector('input[type="file"]') as HTMLInputElement;
        const file = new File(['img'], 'sample-400x300.png', { type: 'image/png' });
        fireEvent.change(input, { target: { files: [file] } });

        await waitFor(() => {
          expect(screen.getByRole('button', { name: /Download Resized/i })).not.toBeDisabled();
        });

        fireEvent.click(screen.getByRole('button', { name: /By Percentage/i }));
        const slider = screen.getByLabelText(/Scale Percentage/i) as HTMLInputElement;
        expect(slider.value).toBe('100');

        // 50% -> 200 x 150
        fireEvent.change(slider, { target: { value: '50' } });
        expect(slider.value).toBe('50');
        await waitFor(() => {
          expect(container.textContent).toMatch(/200\s*×\s*150\s*px/);
          expect(canvasSizes.some((s) => s.width === 200 && s.height === 150)).toBe(true);
        });

        // 25% -> 100 x 75
        fireEvent.change(slider, { target: { value: '25' } });
        expect(slider.value).toBe('25');
        await waitFor(() => {
          expect(container.textContent).toMatch(/100\s*×\s*75\s*px/);
          expect(canvasSizes.some((s) => s.width === 100 && s.height === 75)).toBe(true);
        });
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
