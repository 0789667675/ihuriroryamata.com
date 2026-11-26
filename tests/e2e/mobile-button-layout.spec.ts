import { expect, test } from '@playwright/test';

test.describe('Mobile-First Layout and Button Architecture', () => {
  test.use({ viewport: { width: 390, height: 844 } }); // iPhone 12/13/14 / Pixel standard mobile viewport

  test('landing page header and hero stack cleanly on mobile without horizontal overflow', async ({ page }) => {
    await page.goto('/');

    const header = page.locator('.lp-header');
    await expect(header).toBeVisible();
    await expect(page.locator('.lp-brand-name')).toBeVisible();
    await expect(page.locator('.lp-lang')).toBeVisible();
    await expect(page.locator('.lp-menu-btn')).toBeVisible();

    const heroActions = page.locator('.lp-hero-actions');
    await expect(heroActions).toBeVisible();

    const buttons = heroActions.locator('.lp-btn');
    await expect(buttons).toHaveCount(2);

    const firstBox = await buttons.nth(0).boundingBox();
    const secondBox = await buttons.nth(1).boundingBox();
    expect(firstBox).not.toBeNull();
    expect(secondBox).not.toBeNull();

    // Must meet 44px min-height touch target
    expect(firstBox!.height).toBeGreaterThanOrEqual(44);
    expect(secondBox!.height).toBeGreaterThanOrEqual(44);

    // Vertically stacked on narrow phone viewports (< 480px)
    expect(secondBox!.y).toBeGreaterThanOrEqual(firstBox!.y + firstBox!.height);

    const overflow = await page.evaluate(() => ({
      vw: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.vw);
  });

  test('single-row mobile topbar inside workspace remains visible and within 56px', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('milkSystem.language', 'en');
      localStorage.setItem('lastMeaningfulActivity', String(Date.now()));
    });
    await page.route('**/api/**', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/api/auth/me') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            user: { id: 990001, name: 'Test Collector', email: 'test@example.invalid', role: 'user', accountType: 'COLLECTOR' },
          }),
        });
        return;
      }
      if (pathname === '/api/collection-centers') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
        return;
      }
      if (pathname === '/api/milk/daily') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            farmers: [],
            summary: { totalFarmers: 0, presentCount: 0, totalMorning: 0, totalEvening: 0, totalVolume: 0, totalAmount: 0, pricePerLiter: 0, transportRate: 0 },
            farmerPagination: { nextCursor: null, hasMore: false },
            centers: [],
            collectorMilk: [],
          }),
        });
        return;
      }
      if (pathname === '/api/ifishi/owner') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ owner: { name: 'Test Collector' }, entries: [], totals: {} }) });
        return;
      }
      if (pathname === '/api/reports/summary') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ totalFarmers: 0, totalVolume: 0, farmerPayments: [] }) });
        return;
      }
      if (pathname === '/api/subscription') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ account: { phone: null }, subscription: null, payments: [] }) });
        return;
      }
      if (pathname === '/api/notifications/unread-count') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { unreadCount: 0 } }) });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) });
    });

    await page.goto('/login?tab=dashboard&flow=synthetic', { waitUntil: 'domcontentloaded' });
    const topbar = page.locator('.topbar');
    await expect(topbar).toBeVisible();
    const box = await topbar.boundingBox();
    expect(box?.height).toBeCloseTo(56, 2);

    await expect(page.locator('.topbar-brand')).toBeVisible();
    await expect(page.locator('.topbar-brand .brand-lockup-copy strong')).toBeVisible();
    await expect(page.locator('.topbar-language-switch')).toBeVisible();
  });
});
