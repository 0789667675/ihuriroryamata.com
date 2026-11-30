import { test, expect } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs';

const collectionCenterUser = {
  id: 88001,
  name: 'Koperative Nyanza MCC',
  email: 'mcc@ihuriroryamata.com',
  role: 'user',
  accountType: 'COLLECTION_CENTER',
  emailVerified: true,
};

const mockCollectors = Array.from({ length: 25 }, (_, i) => {
  const id = i + 1;
  return {
    id,
    collectorId: id,
    collectorCode: `COL-${String(id).padStart(3, '0')}`,
    collectorName: `Umucunda ${String(id).padStart(3, '0')}`,
    name: `Umucunda ${String(id).padStart(3, '0')}`,
    phone: `0788${String(100000 + id).slice(1)}`,
    nationalId: `1198580000000${String(id).padStart(3, '0')}`,
    bankName: id % 2 === 0 ? 'Bank of Kigali' : 'Cogebanque',
    accountNumber: `4000100${String(id).padStart(5, '0')}`,
    totalLiters: 1500 + id * 50,
    grossAmount: (1500 + id * 50) * 400,
    ejohezaAmount: (1500 + id * 50) * 50,
    otherDeductionsAmount: id <= 10 ? 10000 : 0,
    deductionsAmount: (1500 + id * 50) * 50 + (id <= 10 ? 10000 : 0),
    netAmount: (1500 + id * 50) * 350 - (id <= 10 ? 10000 : 0),
    paymentStatus: 'Approved',
    deliveryDaysCount: 15,
    assignedFarmersCount: id === 1 ? 35 : id <= 5 ? 15 : id <= 15 ? 5 : 0,
  };
});

const mockFarmersCol1 = Array.from({ length: 35 }, (_, i) => {
  const id = 1001 + i;
  return {
    farmerId: id,
    id,
    farmerCode: `FAR-${String(id).padStart(5, '0')}`,
    farmerName: `Farmer ${id}`,
    name: `Farmer ${id}`,
    nationalId: `1199080000000${String(id).slice(1)}`,
    phone: `0789${String(200000 + (id % 10000)).slice(1)}`,
    bankName: 'Bank of Kigali',
    accountNumber: `0002900${String(id).padStart(5, '0')}`,
    collectorId: 1,
    collectorName: 'Umucunda 001',
    collectorCode: 'COL-001',
    morningLiters: 60,
    eveningLiters: 30,
    totalLiters: 90,
    pricePerLiter: 400,
    grossAmount: 36000,
    ejohezaRate: 50,
    ejohezaAmount: 4500,
    otherDeductionsAmount: i % 3 === 0 ? 2000 : 0,
    deductionsAmount: 4500 + (i % 3 === 0 ? 2000 : 0),
    netAmount: 36000 - (4500 + (i % 3 === 0 ? 2000 : 0)),
  };
});

test.describe('MCC Reporting UX & Pagination Visual Inspection', () => {
  test('Renders compact reporting interface with tabs, pagination, and no endless scrolling', async ({ page }) => {
    // Intercept auth
    await page.route('**/api/auth/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, user: collectionCenterUser }),
      });
    });

    // Intercept settings
    await page.route('**/api/mcc/settings', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          accountingMode: 'MODE_B',
          farmerAccountingEnabled: true,
          baseMilkPrice: 400,
          additionalRate: 0,
          orgName: 'Koperative Nyanza MCC',
        }),
      });
    });

    // Intercept collectors list
    await page.route('**/api/mcc/collectors*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ collectors: mockCollectors }),
      });
    });

    // Intercept MCC reports
    await page.route('**/api/mcc/reports*', async (route) => {
      const url = new URL(route.request().url());
      const collectorId = url.searchParams.get('collectorId');

      if (collectorId) {
        const col = mockCollectors.find((c) => c.id === Number(collectorId)) || mockCollectors[0];
        const farmers = col.id === 1 ? mockFarmersCol1 : [];
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            org: { name: 'Koperative Nyanza MCC', code: 'MCC-NYANZA' },
            period: { periodType: 'first-half', year: 2026, month: 11, label: 'Icyiciro cya 1 (1–15 Ugushyingo 2026)' },
            collector: col,
            milkEntries: [],
            farmers,
            farmerTotals: {
              totalVolume: farmers.reduce((s, f) => s + f.totalLiters, 0),
              totalGross: farmers.reduce((s, f) => s + f.grossAmount, 0),
              totalEjoheza: farmers.reduce((s, f) => s + f.ejohezaAmount, 0),
              totalOtherDeductions: farmers.reduce((s, f) => s + f.otherDeductionsAmount, 0),
              totalDeductions: farmers.reduce((s, f) => s + f.deductionsAmount, 0),
              totalNet: farmers.reduce((s, f) => s + f.netAmount, 0),
              farmersCount: farmers.length,
            },
          }),
        });
      } else {
        const totalVolume = mockCollectors.reduce((s, c) => s + c.totalLiters, 0);
        const totalGross = mockCollectors.reduce((s, c) => s + c.grossAmount, 0);
        const totalEjoheza = mockCollectors.reduce((s, c) => s + c.ejohezaAmount, 0);
        const totalOther = mockCollectors.reduce((s, c) => s + c.otherDeductionsAmount, 0);
        const totalDed = mockCollectors.reduce((s, c) => s + c.deductionsAmount, 0);
        const totalNet = mockCollectors.reduce((s, c) => s + c.netAmount, 0);

        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            mode: 'MODE_B',
            periodType: 'first-half',
            year: 2026,
            month: 11,
            startDate: '2026-11-01',
            endDate: '2026-11-15',
            settings: { baseMilkPrice: 400, additionalRate: 0, organizationName: 'Koperative Nyanza MCC' },
            collectors: mockCollectors,
            farmers: mockFarmersCol1,
            totalVolume,
            totalGross,
            totalEjoheza,
            totalOtherDeductions: totalOther,
            totalDeductions: totalDed,
            totalNet,
            totalFarmerVolume: mockFarmersCol1.reduce((s, f) => s + f.totalLiters, 0),
            totalFarmerGross: mockFarmersCol1.reduce((s, f) => s + f.grossAmount, 0),
            totalFarmerEjoheza: mockFarmersCol1.reduce((s, f) => s + f.ejohezaAmount, 0),
            totalFarmerOtherDeductions: mockFarmersCol1.reduce((s, f) => s + f.otherDeductionsAmount, 0),
            totalFarmerDeductions: mockFarmersCol1.reduce((s, f) => s + f.deductionsAmount, 0),
            totalFarmerNet: mockFarmersCol1.reduce((s, f) => s + f.netAmount, 0),
          }),
        });
      }
    });

    // Add init script for local storage
    await page.addInitScript(() => {
      localStorage.setItem('milkSystem.language', 'rw');
      localStorage.setItem('lastMeaningfulActivity', String(Date.now()));
    });

    // Navigate to the authenticated workspace and open the MCC reports tab.
    await page.goto('/dashboard?tab=reports', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Raporo n'ibaruramari rusange|Reports|Raporo/i }).first().click();

    // Wait for the MCC Reports component to be visible
    const reportsHeading = page.locator('h1, h2, h3').filter({ hasText: /Raporo z'Ubwishyu bw'Ukwezi|MCC/i });
    await expect(reportsHeading.first()).toBeVisible({ timeout: 15000 });

    // Verify Period Selector
    const periodTypeSelect = page.locator('select').first();
    await expect(periodTypeSelect).toBeVisible();

    // Verify the compact KPI cards are visible
    const kpiCards = page.locator('.mcc-stat-card');
    await expect(kpiCards).toHaveCount(6);

    // Verify Tab Pills: "Raporo y'Umucunda Ku Giti Cye" & "Incamake y'Ikigo Cyose"
    const tabIndividual = page.locator('.mcc-tab-pill').first();
    const tabConsolidated = page.locator('.mcc-tab-pill').nth(1);
    await expect(tabIndividual).toBeVisible();
    await expect(tabConsolidated).toBeVisible();

    // --- SECTION 1: Individual Collector Report View ---
    await tabIndividual.click();

    // Verify Searchable Collector Selector Bar
    const searchCollectorInput = page.locator('input[placeholder*="Shakisha umucunda"]');
    await expect(searchCollectorInput).toBeVisible();

    // Verify Collector Profile card
    const profileCard = page.locator('.mcc-card-title').filter({ hasText: /Umucunda 001/i });
    await expect(profileCard).toBeVisible();

    // Verify PDF & Excel download buttons exist
    const pdfBtn = page.locator('button').filter({ hasText: /Gukuramo PDF|PDF Report/i }).first();
    const excelBtn = page.locator('button').filter({ hasText: /Gukuramo Excel|Excel Workbook/i }).first();
    await expect(pdfBtn).toBeVisible();
    await expect(excelBtn).toBeVisible();
    const visibleExportCounts = await page.evaluate(() => {
      const visible = (buttons: NodeListOf<HTMLButtonElement>, pattern: RegExp) =>
        Array.from(buttons).filter((button) => pattern.test(button.textContent || '') && getComputedStyle(button).display !== 'none').length;
      return {
        pdf: visible(document.querySelectorAll('button'), /Gukuramo PDF|PDF Report/i),
        excel: visible(document.querySelectorAll('button'), /Gukuramo Excel|Excel Workbook/i),
      };
    });
    expect(visibleExportCounts.pdf).toBe(1);
    expect(visibleExportCounts.excel).toBe(1);

    // Verify Assigned Farmers Table & Pagination
    const farmerRows = page.locator('.mcc-table tbody tr');
    // Default page size is 10, so exactly 10 rows should be visible out of 35
    await expect(farmerRows).toHaveCount(10);

    // Verify pagination controls: Next page
    const nextBtn = page.locator('.mcc-pagination-btn').filter({ hasText: /Komeza|Next/i });
    await expect(nextBtn).toBeEnabled();
    await nextBtn.click();

    // Now showing rows 11 to 20
    const pageInfo = page.locator('.mcc-pagination-info');
    await expect(pageInfo).toContainText('11–20 kuri 35');

    // Screenshot 1: Individual Collector Report View (Compact, Paginated)
    const screenshotDir = 'C:\\Users\\sam\\.gemini\\antigravity\\brain\\1d564af7-8266-4aef-b61b-fc7fcd5240bf\\screenshots';
    if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({
      path: path.join(screenshotDir, 'individual_collector_report_view.png'),
      fullPage: true,
    });

    // --- SECTION 2: Consolidated MCC Overview View ---
    await tabConsolidated.click();

    // Verify collectors table in consolidated tab is paginated (10 rows out of 25)
    const collectorTableRows = page.locator('.mcc-table tbody tr');
    // First page shows 10 collectors
    await expect(collectorTableRows).toHaveCount(10);

    // Expand Collector 1 drawer to see farmers without leaving the consolidated page
    const expandBtn = page.locator('tbody tr button').filter({ hasText: /^Fungura$|^View Farmers$/i }).first();
    await expect(expandBtn).toBeVisible();
    await expandBtn.click();

    // Drawer should now be visible with farmers breakdown for that collector
    const drawer = page.locator('.mcc-expanded-drawer');
    await expect(drawer).toBeVisible();

    // Screenshot 2: Consolidated Overview View with Expanded Drawer
    await page.screenshot({
      path: path.join(screenshotDir, 'consolidated_mcc_overview_view.png'),
      fullPage: true,
    });
  });
});
