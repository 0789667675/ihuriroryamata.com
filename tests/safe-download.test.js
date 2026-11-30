const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

test('MCC export components eliminate duplicate actions and raw window.open', () => {
  const ukweziSource = fs.readFileSync(path.join(ROOT, 'components/mcc/mcc-ukwezi.tsx'), 'utf8');
  const reportsSource = fs.readFileSync(path.join(ROOT, 'components/mcc/mcc-reports.tsx'), 'utf8');
  const payrollSource = fs.readFileSync(path.join(ROOT, 'components/mcc/mcc-payroll.tsx'), 'utf8');
  const cardsSource = fs.readFileSync(path.join(ROOT, 'components/mcc/mcc-farmer-cards.tsx'), 'utf8');

  for (const [name, src] of [
    ['mcc-ukwezi.tsx', ukweziSource],
    ['mcc-reports.tsx', reportsSource],
    ['mcc-payroll.tsx', payrollSource],
    ['mcc-farmer-cards.tsx', cardsSource],
  ]) {
    assert.equal(src.includes('window.open('), false, `${name} must not open raw window.open exports`);
    assert.equal(src.includes('downloadReportFile'), true, `${name} must use safe downloadReportFile helper`);
  }

  // Expanded drawer inside mcc-ukwezi.tsx must not repeat the parent row's Collector & Farmers PDF button
  assert.equal(ukweziSource.includes('Collector & Farmers PDF'), false);
  assert.equal(ukweziSource.includes('Raporo Yuzuye (PDF)'), false);

  // Per-row export calls remain once per collector
  const collectorPdfCallCount = (ukweziSource.match(/downloadCollectorPdf\(/g) || []).length;
  const collectorExcelCallCount = (ukweziSource.match(/downloadCollectorExcel\(/g) || []).length;
  assert.equal(collectorPdfCallCount, 1, 'mcc-ukwezi row should have exactly one downloadCollectorPdf trigger');
  assert.equal(collectorExcelCallCount, 1, 'mcc-ukwezi row should have exactly one downloadCollectorExcel trigger');
});

test('Safe download helper generates unique non-overwriting filenames with timestamp & collision sequence', () => {
  const helperSource = fs.readFileSync(path.join(ROOT, 'lib/utils/safe-download.ts'), 'utf8');

  assert.equal(helperSource.includes('activeDownloadKeys'), true);
  assert.equal(helperSource.includes('issuedDownloadCounts'), true);
  assert.equal(helperSource.includes('buildUniqueDownloadFilename'), true);
  assert.equal(helperSource.includes('%PDF-'), true);
  assert.equal(helperSource.includes('0x50') && helperSource.includes('0x4b'), true);
});
