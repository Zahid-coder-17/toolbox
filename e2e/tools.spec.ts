import { test, expect } from '@playwright/test';

test.describe('ToolBox Application E2E Test Suite', () => {
  test('home page renders with 24 tools and hero branding', async ({ page }) => {
    await page.goto('/');

    // Check title & branding
    await expect(page).toHaveTitle(/ToolBox/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Smart, Fast & Private');

    // Check 24 tools available
    await expect(page.getByText('All Tools (24)')).toBeVisible();
    await expect(page.getByText('Showing 24 tools')).toBeVisible();
  });

  test('quick search modal filters tools interactively', async ({ page }) => {
    await page.goto('/');

    // Dismiss first-visit consent modal if visible so header controls are interactive
    const rejectConsent = page.getByRole('button', { name: /reject non-essential/i });
    if (await rejectConsent.isVisible()) {
      await rejectConsent.click();
    }

    // Open quick search modal
    const searchTrigger = page.getByRole('button', { name: /search tools/i });
    await searchTrigger.click();

    // Type query
    const searchInput = page.getByPlaceholder(/search 24 tools/i);
    await expect(searchInput).toBeVisible();
    await searchInput.fill('diff');

    // Should show Text Diff Checker inside the quick search modal
    const searchModal = searchInput.locator('xpath=ancestor::div[contains(@class,"fixed")]');
    await expect(searchModal.getByRole('link', { name: /text diff checker/i })).toBeVisible();
  });

  test('category navigation across all 4 hubs', async ({ page }) => {
    // 1. Text
    await page.goto('/category/text');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Text Utilities');
    await expect(page.getByText('8 Tools Available')).toBeVisible();

    // 2. Image
    await page.goto('/category/image');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Image Utilities');
    await expect(page.getByText('8 Tools Available')).toBeVisible();

    // 3. PDF
    await page.goto('/category/pdf');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('PDF Utilities');
    await expect(page.getByText('4 Tools Available')).toBeVisible();

    // 4. Calculators
    await page.goto('/category/calculators');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calculators');
    await expect(page.getByText('4 Tools Available')).toBeVisible();
  });

  test('individual text tool page renders interactive workspace and updates statistics', async ({ page }) => {
    await page.goto('/tools/text/word-counter');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Word Counter');
    await expect(page.getByRole('navigation', { name: /breadcrumb/i })).toBeVisible();

    // Type into textarea and verify live metric update
    const textarea = page.getByRole('textbox', { name: /text editor for word counting/i });
    await textarea.fill('Testing Playwright on ToolBox application.');

    // 5 words
    await expect(page.getByText('5', { exact: true })).toBeVisible();
  });

  test('calculator tool computes loan EMI correctly with amortization', async ({ page }) => {
    await page.goto('/tools/calculators/emi-calculator');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('EMI Calculator (Loan Calculator)');
    await expect(page.getByText('Monthly EMI Payment')).toBeVisible();
    await expect(page.getByText('$2,177.77')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Amortization Schedule', exact: true })).toBeVisible();
  });

  test('percentage calculator solves multiple scenarios', async ({ page }) => {
    await page.goto('/tools/calculators/percentage-calculator');

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Percentage Calculator');
    await expect(page.getByText('Result', { exact: true }).locator('..').getByText('30.00', { exact: true })).toBeVisible();
  });

  test('legal and trust pages render with valid headings', async ({ page }) => {
    // Privacy
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy Policy');

    // Terms
    await page.goto('/terms');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Terms of Service');

    // Disclaimer
    await page.goto('/disclaimer');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Disclaimer');

    // Contact
    await page.goto('/contact');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Contact & Feedback');
  });

  test('image resizer scales a 400x300 image to 200x150 at 50% percentage mode', async ({ page }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await page.route(/google-analytics\.com|googletagmanager\.com|googlesyndication\.com/, (route) => route.abort());

    await page.goto('/tools/image/image-resizer', { waitUntil: 'networkidle' });
    const rejectConsent = page.getByRole('button', { name: /reject non-essential/i });
    if (await rejectConsent.isVisible().catch(() => false)) {
      await rejectConsent.click();
    }

    const pngBase64 = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 400;
      c.height = 300;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#4f46e5';
        ctx.fillRect(0, 0, 400, 300);
      }
      return c.toDataURL('image/png').split(',')[1];
    });

    await page.locator('input[type="file"]').setInputFiles({
      name: 'fixture-400x300.png',
      mimeType: 'image/png',
      buffer: Buffer.from(pngBase64, 'base64'),
    });

    const downloadBtn = page.getByRole('button', { name: /Download Resized/i });
    await expect(downloadBtn).toBeEnabled();

    await page.getByRole('button', { name: /By Percentage/i }).click();
    const slider = page.getByLabel(/Scale Percentage/i);
    await expect(slider).toBeVisible();
    await expect(slider).toHaveValue('100');

    await slider.fill('50');
    await expect(slider).toHaveValue('50');
    await expect(page.getByText(/200\s*×\s*150\s*px/)).toBeVisible();
    await expect(downloadBtn).toBeEnabled();

    const resizedImg = page.locator('img[alt*="Resized" i], img[src^="blob:"]').last();
    await expect(resizedImg).toBeVisible();
    await expect
      .poll(async () =>
        resizedImg.evaluate((el: HTMLImageElement) => ({ w: el.naturalWidth, h: el.naturalHeight }))
      )
      .toEqual({ w: 200, h: 150 });

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
