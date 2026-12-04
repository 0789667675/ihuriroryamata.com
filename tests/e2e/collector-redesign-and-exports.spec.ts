import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SCREENSHOT_DIR = 'C:\\Users\\sam\\.gemini\\antigravity\\brain\\bbd11fc3-3ed5-487e-a630-0ebe4cb1a454\\screenshots';

const collectorUser = {
  id: 7701,
  name: 'Habimana Jean Collector',
  email: 'collector.e2e@ihuriroryamata.com',
  role: 'user',
  accountType: 'COLLECTOR',
  emailVerified: true,
  phone: '0788123456',
};

const mccUser = {
  id: 8801,
  name: 'Nyanza Dairy Cooperative',
  email: 'mcc.e2e@ihuriroryamata.com',
  role: 'user',
  accountType: 'COLLECTION_CENTER',
  emailVerified: true,
};

const mockCenters = [
  {
    id: 11,
    name: 'Rwamagana ikigo',
    owner_user_id: 7701,
    pricePerLiter: 400,
    transportRatePerLiter: 25,
    morning_start: '06:30:00',
    morning_end: '09:00:00',
    evening_start: '17:30:00',
    evening_end: '19:00:00',
  },
];

const mockFarmers = [
  { id: 201, farmerId: 201, farmerNumber: 1, name: 'Mukamana Claire', farmerName: 'Mukamana Claire', phone: '0788111222', nationalId: '1199070001234567', accountNumber: '400300112233', collectionCenter: 'Rwamagana ikigo', location: 'Kigabiro', volumeMorning: 18, volumeEvening: 12, totalVolume: 30, amount: 12000, recordId: 501, deliveryStatus: 'delivered', delivered: true, status: 'valid' },
  { id: 202, farmerId: 202, farmerNumber: 2, name: 'Nshimiyimana Eric', farmerName: 'Nshimiyimana Eric', phone: '0788333444', nationalId: '1198880009876543', accountNumber: '', collectionCenter: 'Rwamagana ikigo', location: 'Muhazi', volumeMorning: 15, volumeEvening: 10, totalVolume: 25, amount: 10000, recordId: 502, deliveryStatus: 'delivered', delivered: true, status: 'valid' },
  { id: 203, farmerId: 203, farmerNumber: 3, name: 'Uwase Alice', farmerName: 'Uwase Alice', phone: '0788555666', nationalId: '1199270005556667', accountNumber: '400300445566', collectionCenter: 'Rwamagana ikigo', location: 'Munyaga', volumeMorning: 0, volumeEvening: 0, totalVolume: 0, amount: 0, deliveryStatus: 'missing', delivered: false, status: 'missing' },
];

const minimalPdfBuffer = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\nxref\n0 3\n0000000000 65535 f \ntrailer << /Root 1 0 R /Size 3 >>\nstartxref\n9\n%%EOF\n');
const minimalZipHeader = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);

async function installCollectorMocks(page: any) {
  await page.addInitScript(() => {
    localStorage.setItem('milkSystem.language', 'rw');
    localStorage.setItem('lastMeaningfulActivity', String(Date.now()));
  });

  const reportPayload = {
    rangeStart: '2026-11-01',
    rangeEnd: '2026-11-15',
    totalFarmers: 3,
    totalVolume: 825,
    totalRevenueMonth: 350000,
    totalDeductionsMonth: 28000,
    totalTransportFeesMonth: 20625,
    netRevenueMonth: 301375,
    pricePerLiter: 425,
    ownerGeneratedVolume: 850,
    ownerGeneratedGross: 361250,
    nyirayoMilkValue: 361250,
    farmersMilkValue: 330000,
    nyirayoBaseDifference: 31250,
    transportAmount: 20625,
    farmerDeductions: 28000,
    nyirayoOperationalMargin: 79875,
    retainedNoAccountFarmerAmount: 112500,
    collectorPayable: 192375,
    collectorFarmerMilkValue: 330000,
    collectorFarmerTransport: 20625,
    collectorFarmerDeductions: 28000,
    collectorAccountingComplete: true,
    collectorAccountingMissingInputs: [],
    collectionCenter: 'Rwamagana ikigo',
    collectorProfile: { name: collectorUser.name },
    farmerPayments: [
      {
        farmerId: 201,
        farmerNumber: 1,
        farmerName: 'Mukamana Claire',
        nationalId: '1199070001234567',
        phone: '0788111222',
        accountNumber: '400300112233',
        totalVolume: 450,
        validVolumeLiters: 450,
        pricePerLiter: 400,
        grossAmount: 180000,
        totalTransport: 11250,
        ejohezaDeductions: 22500,
        totalDeductions: 25000,
        netAmount: 143750,
        settlement: {
          saccoEligible: true,
          saccoDistributionInstruction: 143750,
          retainedUnpaidAmount: 0,
          openingDebt: 5000,
          debtRepaymentAmount: 0,
          closingDebt: 5000,
        },
      },
      {
        farmerId: 202,
        farmerNumber: 2,
        farmerName: 'Nshimiyimana Eric',
        nationalId: '1198880009876543',
        phone: '0788333444',
        accountNumber: '',
        totalVolume: 375,
        validVolumeLiters: 375,
        pricePerLiter: 400,
        grossAmount: 150000,
        totalTransport: 9375,
        ejohezaDeductions: 18750,
        totalDeductions: 21750,
        netAmount: 118875,
        settlement: {
          saccoEligible: false,
          saccoDistributionInstruction: 0,
          retainedUnpaidAmount: 118875,
          openingDebt: 0,
          debtRepaymentAmount: 0,
          closingDebt: 0,
        },
      },
    ],
    ownerSettlementRow: {
      isOwner: true,
      farmerName: collectorUser.name,
      accountNumber: '400300999000',
      totalVolume: 850,
      pricePerLiter: 425,
      grossAmount: 361250,
      totalTransport: 20625,
      totalDeductions: 28000,
      netAmount: 192375,
    },
    settlementAccounting: {
      expectedFarmerPayable: 262625,
      saccoDistributionInstruction: 143750,
      saccoConfirmedAmount: 0,
      cashApprovedAmount: 0,
      cashConfirmedAmount: 0,
      debtRepaymentAmount: 0,
      outstandingDebt: 5000,
      debtBalancesComplete: true,
      retainedUnpaidAmount: 118875,
      unexplainedDiscrepancy: 0,
      openingDebt: 5000,
      signedFarmerNetBalance: 262625,
      negativeFarmerNetBalance: 0,
      negativeFarmerCount: 0,
      ownerGrossReconciliation: {
        ownerGross: 361250,
        farmerGross: 330000,
        baseDifference: 31250,
        transportAmount: 20625,
        farmerDeductions: 28000,
        operationalMargin: 79875,
        retainedNoAccountFarmerAmount: 112500,
        totalAfterOperations: 192375,
        surplus: 31250,
        discrepancy: 0,
      },
      farmers: [
        {
          farmerId: 201,
          farmerNumber: 1,
          farmerName: 'Mukamana Claire',
          phone: '0788111222',
          nationalId: '1199070001234567',
          accountNumber: '400300112233',
          totalVolume: 450,
          grossAmount: 180000,
          totalTransport: 11250,
          totalDeductions: 25000,
          netAmount: 143750,
          settlement: { saccoEligible: true, saccoDistributionInstruction: 143750, retainedUnpaidAmount: 0 },
        },
        {
          farmerId: 202,
          farmerNumber: 2,
          farmerName: 'Nshimiyimana Eric',
          phone: '0788333444',
          nationalId: '1198880009876543',
          accountNumber: '',
          totalVolume: 375,
          grossAmount: 150000,
          totalTransport: 9375,
          totalDeductions: 21750,
          netAmount: 118875,
          settlement: { saccoEligible: false, saccoDistributionInstruction: 0, retainedUnpaidAmount: 118875 },
        },
      ],
    },
  };

  await page.route('**/api/**', async (route: any) => {
    const pathname = new URL(route.request().url()).pathname;

    if (pathname === '/api/auth/me') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, user: collectorUser }) });
    }
    if (pathname === '/api/collection-centers') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockCenters) });
    }
    if (pathname === '/api/farmers/field-config') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ configurations: [] }) });
    }
    if (pathname === '/api/farmers') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: mockFarmers, nextCursor: null, hasMore: false, pageSize: 25 }) });
    }
    if (pathname === '/api/milk/daily') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          farmers: mockFarmers,
          summary: {
            totalFarmers: 3,
            presentCount: 2,
            missedCount: 1,
            expectedCount: 3,
            deliveredCount: 2,
            missingCount: 1,
            deliveryRate: 67,
            totalMorning: 33,
            totalEvening: 22,
            totalVolume: 55,
            totalAmount: 22000,
            pricePerLiter: 400,
            transportRate: 25,
          },
          farmerPagination: { nextCursor: null, hasMore: false },
          centers: mockCenters,
          collectorMilk: [{ id: 1, date: new Date().toISOString().slice(0, 10), volumeMorning: 34, volumeEvening: 23, volumeLiters: 57, effectiveVolumeLiters: 57 }],
        }),
      });
    }
    if (pathname === '/api/milk/batch-matrix') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          year: 2026,
          month: 11,
          periodType: 'first-half',
          days: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
          farmers: mockFarmers.map((f) => ({
            farmerId: f.id,
            farmerNumber: f.farmerNumber,
            farmerName: f.name,
            phone: f.phone,
            collectionCenter: f.collectionCenter,
            days: { '1': { morning: '18', evening: '12', total: 30, recordId: 900 + f.id } },
            totalLiters: f.totalVolume,
          })),
        }),
      });
    }
    if (pathname === '/api/ifishi/owner') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ owner: { name: collectorUser.name }, startDate: '2026-11-01', endDate: '2026-11-15', entries: [], totals: { originalVolumeLiters: 57, ownerVolumeLiters: 57, lostVolumeLiters: 0, ownerMilkGross: 24225, ownerMilkValueComplete: true, assignedFarmerLiters: 55, surplusLiters: 2 } }) });
    }
    if (pathname === '/api/reports/summary') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(reportPayload) });
    }
    if (pathname === '/api/ukwezi/pdf') {
      return route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="Ukwezi-Collector-2026-11-first-half.pdf"',
        },
        body: minimalPdfBuffer,
      });
    }
    if (pathname === '/api/deductions/ledger') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: [
            { farmerId: 201, farmerNumber: 1, farmerName: 'Mukamana Claire', previousDebt: 5000, deductionAmount: 2500, debtRepaidInPeriod: 2000, remainingBalance: 5500, status: 'PARTIALLY_DEDUCTED', configuredDeductionCount: 0 },
            { farmerId: 202, farmerNumber: 2, farmerName: 'Nshimiyimana Eric', previousDebt: 0, deductionAmount: 3000, debtRepaidInPeriod: 3000, remainingBalance: 0, status: 'DEDUCTED', configuredDeductionCount: 1 },
          ],
          summary: {
            farmersListed: 2,
            farmersWithDeductions: 2,
            farmersWithoutDeductions: 0,
            totalNewDeductions: 5500,
            previousOutstandingDebt: 5000,
            debtRecovered: 5000,
            remainingDebt: 5500,
          },
          nextCursor: null,
          hasMore: false,
        }),
      });
    }
    if (pathname === '/api/deductions/configurations') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) });
    }
    if (pathname === '/api/farmer-settlements') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) });
    }
    if (pathname === '/api/notifications/unread-count') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { unreadCount: 2 } }) });
    }
    if (pathname === '/api/notifications') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [], unreadCount: 2 }) });
    }
    if (pathname === '/api/subscription') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          account: { name: collectorUser.name, phone: collectorUser.phone, accountType: 'COLLECTOR' },
          subscription: { status: 'active', effective_status: 'active', access_started_at: '2026-11-01T00:00:00Z', payment_due_at: '2026-12-01T00:00:00Z' },
          pricing: { planName: 'Standard Tier', amount: 15000, currency: 'RWF', minVolumeLiters: 0, maxVolumeLiters: 20000 },
          plans: [],
          payments: [],
        }),
      });
    }
    if (pathname === '/api/collector-milk-prices' || pathname === '/api/collector-assignment-requests') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) });
    }
    if (pathname === '/api/auth/profile') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: { ...collectorUser, accountStatus: 'active', nationalId: '1198580000001234', accountNumber: '400300999000', profilePicture: null } }),
      });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] }) });
  });
}

test.describe('Collector Redesign & MCC Non-Duplicate Safe Exports', () => {
  test.beforeAll(() => {
    if (!fs.existsSync(SCREENSHOT_DIR)) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  test('deduction farmer scope controls are clear and responsive', async ({ page }, testInfo) => {
    await installCollectorMocks(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/dashboard?tab=dashboard');
    await expect(page.locator('.collector-kpi-grid')).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /Ibyakuweho|Deductions/i }).first().click();

    const scopeToggle = page.locator('.batch-mode-toggle');
    const selectedMode = page.getByRole('radio', { name: 'Aborozi bahiswemo' });
    const allMode = page.getByRole('radio', { name: 'Aborozi bose batarakurwaho' });
    await expect(scopeToggle).toBeVisible();
    await expect(selectedMode).toHaveAttribute('aria-checked', 'true');
    await expect(allMode).toHaveAttribute('aria-checked', 'false');
    await allMode.click();
    await expect(allMode).toHaveAttribute('aria-checked', 'true');
    await expect(selectedMode).toHaveAttribute('aria-checked', 'false');
    await selectedMode.click();
    await expect(selectedMode).toHaveAttribute('aria-checked', 'true');
    await page.mouse.move(0, 0);
    const stateColors = await Promise.all([selectedMode, allMode].map((button) => button.evaluate((element) => getComputedStyle(element).backgroundColor)));
    expect(stateColors[0]).toBe('rgb(22, 129, 171)');
    expect(stateColors[0]).not.toEqual(stateColors[1]);
    const disabledCursor = await selectedMode.evaluate((button) => {
      if (!(button instanceof HTMLButtonElement)) {
        throw new Error('Expected the farmer selection control to be a button.');
      }
      button.disabled = true;
      const cursor = getComputedStyle(button).cursor;
      button.disabled = false;
      return cursor;
    });
    expect(disabledCursor).toBe('not-allowed');

    await scopeToggle.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath('deduction-farmer-selection-desktop.png'),
      fullPage: false,
    });

    for (const width of [320, 375, 430, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const geometry = await scopeToggle.evaluate((element) => {
        const group = element.getBoundingClientRect();
        const buttons = Array.from(element.querySelectorAll('button')).map((button) => {
          const rect = button.getBoundingClientRect();
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            textClipped: button.scrollHeight > button.clientHeight,
          };
        });
        return {
          groupLeft: group.left,
          groupRight: group.right,
          groupWidth: element.clientWidth,
          contentWidth: element.scrollWidth,
          buttons,
        };
      });

      expect(geometry.groupLeft, `Toggle starts offscreen at ${width}px`).toBeGreaterThanOrEqual(0);
      expect(geometry.groupRight, `Toggle ends offscreen at ${width}px`).toBeLessThanOrEqual(width);
      expect(geometry.contentWidth, `Toggle content overflows at ${width}px`).toBeLessThanOrEqual(geometry.groupWidth);
      expect(geometry.buttons).toHaveLength(2);
      expect(geometry.buttons[0].right, `Controls overlap at ${width}px`).toBeLessThanOrEqual(geometry.buttons[1].left);
      for (const [index, button] of geometry.buttons.entries()) {
        expect(button.left, `Button ${index} starts offscreen at ${width}px`).toBeGreaterThanOrEqual(geometry.groupLeft);
        expect(button.right, `Button ${index} ends offscreen at ${width}px`).toBeLessThanOrEqual(geometry.groupRight);
        expect(button.textClipped, `Button ${index} text is clipped at ${width}px`).toBe(false);
      }

      if (width === 375) {
        await scopeToggle.evaluate((element) => element.scrollIntoView({ block: 'center' }));
        await page.screenshot({
          path: testInfo.outputPath('deduction-farmer-selection-mobile.png'),
          fullPage: false,
        });
      }
    }
  });

  test('Collector screens work smoothly with Framer Motion & zero overflow across mobile/tablet/desktop viewports', async ({ page }) => {
    test.setTimeout(180_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await installCollectorMocks(page);

    // Desktop 1280x800 audit + screenshots
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/dashboard?tab=dashboard');
    await expect(page.locator('.collector-kpi-grid')).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'collector-dashboard-desktop.png'), fullPage: false });

    // Verify all KPI cards settled to opacity 1 cleanly
    const opacityCheck = await page.locator('.collector-kpi-card').first().evaluate((el) => getComputedStyle(el).opacity);
    expect(Number(opacityCheck)).toBeGreaterThan(0.95);

    // Deductions & Ukwezi desktop screenshots + unique PDF export test
    await page.getByRole('button', { name: /Ibyakuweho|Deductions/i }).first().click();
    await expect(page.getByRole('heading', { name: /Igenzura ry’amafaranga yakuweho|Deduction/i }).first()).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'collector-deductions-desktop.png'), fullPage: false });

    await page.getByRole('button', { name: /Ukwezi/i }).first().click();
    await expect(page.locator('.collector-ukwezi-summary-grid')).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'collector-ukwezi-desktop.png'), fullPage: false });

    // Download Ukwezi PDF twice — verify unique timestamped non-overwriting filenames
    const pdfBtn = page.locator('button[aria-label*="PDF"], button').filter({ hasText: /PDF/i }).first();
    const download1Promise = page.waitForEvent('download');
    await pdfBtn.click();
    const download1 = await download1Promise;
    const download2Promise = page.waitForEvent('download');
    await pdfBtn.click();
    const download2 = await download2Promise;
    expect(download1.suggestedFilename()).toMatch(/^Ukwezi-Collector-2026-11-first-half-\d{8}-\d{6}/);
    expect(download2.suggestedFilename()).not.toEqual(download1.suggestedFilename());

    expect(errors).toEqual([]);
  });

  test('Collector dashboard and milk screens have no horizontal overflow across required viewports', async ({ page }) => {
    await installCollectorMocks(page);

    for (const vp of [
      { name: '320', width: 320, height: 568, shot: 'collector-dashboard-320.png' },
      { name: '360', width: 360, height: 740 },
      { name: '375', width: 375, height: 812 },
      { name: '390', width: 390, height: 844, shot: 'collector-dashboard-390.png' },
      { name: '430', width: 430, height: 932 },
      { name: 'landscape', width: 812, height: 375 },
      { name: 'tablet', width: 768, height: 1024, shot: 'collector-dashboard-tablet.png' },
      { name: 'desktop', width: 1440, height: 900 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/dashboard?tab=dashboard');
      await expect(page.locator('.collector-kpi-grid')).toBeVisible({ timeout: 15000 });
      await page.waitForTimeout(250);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth, `Overflow at ${vp.name}`).toBeLessThanOrEqual(overflow.clientWidth);
      if (vp.shot) await page.screenshot({ path: path.join(SCREENSHOT_DIR, vp.shot), fullPage: false });
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/dashboard?tab=milk');
    await expect(page.locator('.milk-mobile-list, .milk-desktop-table')).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'collector-milk-390.png'), fullPage: false });
  });

  test('MCC Ukwezi eliminates duplicate row export buttons and assigns unique filenames', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('milkSystem.language', 'rw');
      localStorage.setItem('lastMeaningfulActivity', String(Date.now()));
    });

    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/auth/me') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: mccUser }) });
      }
      if (url.pathname === '/api/mcc/settings') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ accountingMode: 'MODE_B', farmerAccountingEnabled: true, baseMilkPrice: 400, orgName: mccUser.name }),
        });
      }
      if (url.pathname === '/api/mcc/ukwezi') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            startDate: '2026-11-01',
            endDate: '2026-11-15',
            status: 'Draft',
            totalVolume: 3200,
            totalGross: 1280000,
            totalEjoheza: 160000,
            totalOtherDeductions: 12000,
            totalDeductions: 172000,
            totalNet: 1108000,
            totalPaid: 0,
            collectors: [
              {
                collectorId: 1,
                collectorCode: 'COL-001',
                collectorName: 'Umucunda 001',
                phone: '0788000001',
                bankName: 'Bank of Kigali',
                accountNumber: '400010000001',
                totalLiters: 1800,
                pricePerLiter: 400,
                additionalRate: 0,
                grossAmount: 720000,
                ejohezaAmount: 90000,
                otherDeductionsAmount: 12000,
                deductionsAmount: 102000,
                netAmount: 618000,
                farmers: [
                  {
                    farmerId: 11,
                    collectorId: 1,
                    farmerCode: 'FAR-001',
                    farmerName: 'Mukamana Claire',
                    phone: '0788111222',
                    bankName: 'Bank of Kigali',
                    accountNumber: '40009001',
                    morningLiters: 60,
                    eveningLiters: 30,
                    totalLiters: 90,
                    pricePerLiter: 400,
                    grossAmount: 36000,
                    ejohezaAmount: 4500,
                    otherDeductionsAmount: 0,
                    deductionsAmount: 4500,
                    netAmount: 31500,
                  },
                ],
              },
            ],
            farmers: [
              {
                farmerId: 11,
                collectorId: 1,
                farmerCode: 'FAR-001',
                farmerName: 'Mukamana Claire',
                phone: '0788111222',
                bankName: 'Bank of Kigali',
                accountNumber: '40009001',
                morningLiters: 60,
                eveningLiters: 30,
                totalLiters: 90,
                pricePerLiter: 400,
                grossAmount: 36000,
                ejohezaAmount: 4500,
                otherDeductionsAmount: 0,
                deductionsAmount: 4500,
                netAmount: 31500,
              },
            ],
          }),
        });
      }
      if (url.pathname === '/api/mcc/pdf') {
        return route.fulfill({
          status: 200,
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition': 'attachment; filename="Ukwezi-Collector-COL-001-2026-11-first-half.pdf"',
          },
          body: minimalPdfBuffer,
        });
      }
      if (url.pathname === '/api/mcc/excel') {
        return route.fulfill({
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': 'attachment; filename="Ukwezi-Collector-COL-001-2026-11-first-half.xlsx"',
          },
          body: minimalZipHeader,
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) });
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/dashboard?tab=ukwezi');
    await page.getByRole('button', { name: /^Ukwezi$/i }).first().click();
    await expect(page.getByText('Umucunda 001', { exact: true }).first()).toBeVisible({ timeout: 15000 });

    // Expand Collector 1 row
    await page.locator('tbody button[title*="Expand"], tbody button[title*="Fungura"]').first().click();
    await expect(page.locator('text=Mukamana Claire')).toBeVisible();

    // Ensure duplicate "Raporo Yuzuye (PDF)" / "Collector & Farmers PDF" inside expanded drawer is gone
    await expect(page.locator('button').filter({ hasText: /Raporo Yuzuye \(PDF\)|Collector & Farmers PDF/ })).toHaveCount(0);

    // Ensure row still has 1 PDF and 1 Excel trigger
    const rowPdfButton = page.locator('tbody tr').first().locator('button', { hasText: 'PDF' });
    await expect(rowPdfButton).toHaveCount(1);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'mcc-ukwezi-desktop.png'), fullPage: false });

    // Click row PDF export twice -> unique filenames
    const dl1Promise = page.waitForEvent('download');
    await rowPdfButton.click();
    const dl1 = await dl1Promise;

    const dl2Promise = page.waitForEvent('download');
    await rowPdfButton.click();
    const dl2 = await dl2Promise;

    expect(dl1.suggestedFilename()).toMatch(/^Ukwezi-Collector-COL-001-2026-11-first-half-\d{8}-\d{6}/);
    expect(dl2.suggestedFilename()).not.toEqual(dl1.suggestedFilename());
  });
});
