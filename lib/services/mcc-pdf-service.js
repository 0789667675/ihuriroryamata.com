const PDFDocument = require('pdfkit');
const fs = require('node:fs');
const path = require('node:path');
const { filterRecordedFarmerPeriodEntries } = require('../utils/mcc-farmer-period-accounting.js');

const COLORS = {
  blue: '#1681ab',
  blueDark: '#105a78',
  bluePale: '#eaf4f8',
  ink: '#20323b',
  muted: '#637782',
  line: '#cad9df',
  white: '#ffffff',
  altRow: '#f8fafc',
  border: '#cbd5e1',
};

const formatRwf = (num) => {
  const val = Number(num || 0);
  return `${val.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} RWF`;
};

const formatLiters = (num) => {
  const val = Number(num || 0);
  return `${val.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} L`;
};

const formatRegisterRwf = (num) => Number(num || 0).toLocaleString('en-US', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const formatRegisterLiters = (num) => Number(num || 0).toLocaleString('en-US', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const formatPeriodString = (p) => {
  if (!p) return '—';
  if (typeof p === 'string') return p;
  if (p.startDate && p.endDate) return `${p.startDate} kugeza ${p.endDate}`;
  return '—';
};

const LOGO_PATHS = [
  path.join(process.cwd(), 'public', 'brand-logo.png'),
  path.join(process.cwd(), 'public', 'logo.png'),
  path.join(process.cwd(), 'public', 'icon.png'),
];

const resolveLogo = () => {
  for (const p of LOGO_PATHS) {
    if (fs.existsSync(p)) return p;
  }
  return null;
};

function createDoc({ landscape = false } = {}) {
  const doc = new PDFDocument({
    size: 'A4',
    layout: landscape ? 'landscape' : 'portrait',
    margin: 30,
    bufferPages: true,
  });
  const chunks = [];
  const promise = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  return { doc, promise };
}

function drawHeader(doc, { title, subtitle, org, period, isLandscape = false }) {
  const pageWidth = doc.page.width;
  const leftMargin = 30;
  const rightMargin = 30;
  const contentWidth = pageWidth - leftMargin - rightMargin;

  doc.save();
  // Top bar
  doc.rect(0, 0, pageWidth, 8).fill(COLORS.blue);

  const logo = resolveLogo();
  if (logo) {
    try {
      doc.image(logo, leftMargin, 16, { fit: [36, 36] });
    } catch {}
  }

  // System identity
  doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(12)
    .text("IHURIRO RY'AMATA", leftMargin + 44, 18);
  doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8)
    .text(org?.orgName || 'Milk Collection Center (MCC)', leftMargin + 44, 32);
  if (org?.orgCode || org?.district) {
    doc.text(`${org.orgCode ? `Code: ${org.orgCode} | ` : ''}${org.district ? `Akarere: ${org.district}` : ''}${org.sector ? `, Umurenge: ${org.sector}` : ''}`, leftMargin + 44, 43);
  }

  // Title on right
  doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(13)
    .text(title, pageWidth - rightMargin - 320, 18, { width: 320, align: 'right' });
  if (subtitle) {
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(8)
      .text(subtitle, pageWidth - rightMargin - 320, 32, { width: 320, align: 'right' });
  }
  if (period) {
    doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(8)
      .text(`Igihe: ${period}`, pageWidth - rightMargin - 320, 43, { width: 320, align: 'right' });
  }

  // Divider line
  doc.moveTo(leftMargin, 58).lineTo(pageWidth - rightMargin, 58).strokeColor(COLORS.line).stroke();
  doc.restore();
  doc.y = 66;
}

const round2 = (num) => Math.round((Number(num || 0) + Number.EPSILON) * 100) / 100;

const maskAccountNumber = (acc) => {
  if (!acc || typeof acc !== 'string') return '—';
  const clean = acc.trim();
  if (clean.length === 0 || clean === '—') return '—';
  if (clean.length <= 4) return clean;
  return `•••• ${clean.slice(-4)}`;
};

function drawContinuationHeader(doc, { title, collector, period, org, isLandscape = true } = {}) {
  const pageWidth = doc.page.width;
  const leftMargin = 30;
  const rightMargin = 30;

  doc.save();
  doc.rect(0, 0, pageWidth, 5).fill(COLORS.blue);

  doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(8.5)
    .text(`IHURIRO RY'AMATA — ${org?.orgName || 'MCC'}`, leftMargin, 12);

  const colInfo = collector
    ? `UMUCUNDA: ${(collector.collectorName || collector.name || '').toUpperCase()} (${collector.collectorCode || 'COL'}) — KOMEZA / CONTINUED`
    : `${title || 'RAPORO RUSANGE'} — KOMEZA / CONTINUED`;

  doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(8)
    .text(colInfo, leftMargin, 24);

  if (period) {
    const periodStr = typeof period === 'string' ? period : formatPeriodString(period);
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
      .text(`Igihe: ${periodStr}`, pageWidth - rightMargin - 260, 12, { width: 260, align: 'right' });
  }

  doc.moveTo(leftMargin, 35).lineTo(pageWidth - rightMargin, 35).strokeColor(COLORS.line).stroke();
  doc.restore();
  doc.y = 40;
}

function drawFarmerTableHeader(doc, leftMargin, contentWidth, rowY, cols) {
  doc.rect(leftMargin, rowY, contentWidth, 18).fillColor(COLORS.bluePale).fill();
  let cx = leftMargin + 4;
  cols.forEach((col) => {
    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(6.5)
      .text(col.title, cx, rowY + 5, { width: col.width - 4, align: col.align });
    cx += col.width;
  });
  return rowY + 18;
}

function drawEndorsements(doc, { isLandscape = false, includeCollector = false } = {}) {
  const pageWidth = doc.page.width;
  const pageHeight = doc.page.height;
  const bottomMargin = 45;
  const leftMargin = 30;
  const rightMargin = 30;
  const width = pageWidth - leftMargin - rightMargin;

  // Check if we need a new page for signatures
  if (doc.y > pageHeight - 110) {
    doc.addPage();
  }

  const startY = Math.max(doc.y + 15, pageHeight - 110);
  const roles = includeCollector
    ? [
        { title: 'Ibyateguwe na (Prepared By)', role: 'Umubaruramari / Accountant' },
        { title: "Ibyemejwe n'Umucunda (Collector)", role: "Umukono w'Umucunda / Signature" },
        { title: "Ibyemejwe na (Approved By)", role: "Umuyobozi w'Ikigo / MCC Manager" },
      ]
    : [
        { title: 'Ibyateguwe na (Prepared By)', role: 'Umubaruramari / Accountant' },
        { title: 'Ibyasuzumwe na (Reviewed By)', role: 'Umugenzuzi / Internal Auditor' },
        { title: 'Ibyemejwe na (Approved By)', role: 'Umuyobozi w\'Ikigo / MCC Manager' },
      ];
  const colWidth = (width - 20) / roles.length;

  doc.save();
  roles.forEach((r, i) => {
    const x = leftMargin + i * (colWidth + 10);
    doc.rect(x, startY, colWidth, 54).strokeColor(COLORS.line).fillColor(COLORS.white).fillAndStroke();
    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(7.5).text(r.title, x + 6, startY + 5, { width: colWidth - 12 });
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(6.5).text(r.role, x + 6, startY + 16, { width: colWidth - 12 });
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(6.5).text('Umukono / Date: ........................', x + 6, startY + 38, { width: colWidth - 12 });
  });
  doc.restore();
}

function drawPageNumbers(doc) {
  const range = doc.bufferedPageRange();
  const pageWidth = doc.page.width;
  const pageHeight = doc.page.height;
  const leftMargin = 30;
  const rightMargin = 30;

  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const origBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const footerY = pageHeight - 20;
    doc.save();
    doc.moveTo(leftMargin, footerY - 4).lineTo(pageWidth - rightMargin, footerY - 4).strokeColor(COLORS.line).stroke();
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(6.5)
      .text('IHURIRO RY\'AMATA — Official MCC Cooperative Accounting Document', leftMargin, footerY, { lineBreak: false });
    doc.text(`Ipaji ${i - range.start + 1} kuri ${range.count}`, pageWidth - rightMargin - 100, footerY, { width: 100, align: 'right', lineBreak: false });
    doc.restore();
    doc.page.margins.bottom = origBottom;
  }
}

function drawModeBFarmerAccountingSection(doc, { org, period, farmers = [], finalized, title }) {
  const leftMargin = 30;
  const contentWidth = doc.page.width - 60;
  const sectionTitle = title || 'FARMER ACCOUNTING — SEPARATE FROM COLLECTOR PAYROLL';
  const startNewPage = () => {
    doc.addPage();
    drawContinuationHeader(doc, { title: sectionTitle, period, org, isLandscape: true });
  };
  if (doc.y + 44 > doc.page.height - 70) startNewPage();
  doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(9).text(sectionTitle, leftMargin, doc.y);
  doc.moveDown(0.35);

  if (!finalized) {
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7)
      .text('No finalized farmer register snapshot is available. Draft registers are excluded from official totals.', leftMargin, doc.y, { width: contentWidth });
    doc.y += 24;
    return;
  }

  const cols = [
    { title: 'Collector', width: 92, key: 'collectorName', align: 'left' },
    { title: 'Farmer', width: 130, key: 'farmerName', align: 'left' },
    { title: 'Code', width: 54, key: 'farmerCode', align: 'left' },
    { title: 'Litres', width: 52, key: 'totalLiters', align: 'right' },
    { title: 'Gross RWF', width: 78, key: 'grossAmount', align: 'right' },
    { title: 'Ejoheza', width: 66, key: 'ejohezaAmount', align: 'right' },
    { title: 'Transport', width: 60, key: 'transportAmount', align: 'right' },
    { title: 'Manual deductions', width: 78, key: 'otherDeductionsAmount', align: 'right' },
    { title: 'Total deductions', width: 78, key: 'deductionsAmount', align: 'right' },
    { title: 'Net payable', width: 78, key: 'netAmount', align: 'right' },
  ];
  const drawHeader = (y) => {
    doc.rect(leftMargin, y, contentWidth, 18).fillColor(COLORS.bluePale).fill();
    let x = leftMargin + 4;
    cols.forEach((col) => {
      doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(6.5)
        .text(col.title, x, y + 5, { width: col.width - 4, align: col.align });
      x += col.width;
    });
  };
  let rowY = doc.y;
  drawHeader(rowY);
  rowY += 18;
  farmers.forEach((farmer, index) => {
    if (rowY > doc.page.height - 55) {
      startNewPage();
      rowY = doc.y;
      drawHeader(rowY);
      rowY += 18;
    }
    if (index % 2 === 1) doc.rect(leftMargin, rowY, contentWidth, 16).fillColor(COLORS.altRow).fill();
    let x = leftMargin + 4;
    doc.fillColor(COLORS.ink).font('Helvetica').fontSize(6.5);
    cols.forEach((col) => {
      const value = col.key === 'totalLiters'
        ? formatRegisterLiters(farmer[col.key])
        : col.key === 'farmerCode'
          ? (farmer[col.key] || '—')
          : col.key === 'collectorName' || col.key === 'farmerName'
            ? (farmer[col.key] || '—')
            : formatRegisterRwf(farmer[col.key]);
      doc.text(String(value), x, rowY + 4, { width: col.width - 4, align: col.align });
      x += col.width;
    });
    rowY += 16;
  });

  const totals = {
    totalLiters: farmers.reduce((sum, farmer) => sum + Number(farmer.totalLiters || 0), 0),
    grossAmount: farmers.reduce((sum, farmer) => sum + Number(farmer.grossAmount || 0), 0),
    ejohezaAmount: farmers.reduce((sum, farmer) => sum + Number(farmer.ejohezaAmount || 0), 0),
    transportAmount: farmers.reduce((sum, farmer) => sum + Number(farmer.transportAmount || 0), 0),
    otherDeductionsAmount: farmers.reduce((sum, farmer) => sum + Number(farmer.otherDeductionsAmount || 0), 0),
    deductionsAmount: farmers.reduce((sum, farmer) => sum + Number(farmer.deductionsAmount || 0), 0),
    netAmount: farmers.reduce((sum, farmer) => sum + Number(farmer.netAmount || 0), 0),
  };
  if (rowY > doc.page.height - 55) {
    startNewPage();
    rowY = doc.y;
    drawHeader(rowY);
    rowY += 18;
  }
  doc.rect(leftMargin, rowY, contentWidth, 20).fillColor(COLORS.blueDark).fill();
  let totalX = leftMargin + 4;
  doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(6.5)
    .text('FARMER TOTALS', totalX, rowY + 6, { width: cols[0].width + cols[1].width + cols[2].width - 8 });
  totalX += cols[0].width + cols[1].width + cols[2].width;
  for (const col of cols.slice(3)) {
    doc.text(col.key === 'totalLiters' ? formatRegisterLiters(totals[col.key]) : formatRegisterRwf(totals[col.key]),
      totalX, rowY + 6, { width: col.width - 4, align: col.align });
    totalX += col.width;
  }
  doc.y = rowY + 24;
  const creditsByCollector = new Map();
  for (const farmer of farmers) {
    const collectorName = farmer.collectorName || '—';
    creditsByCollector.set(collectorName, (creditsByCollector.get(collectorName) || 0) + Number(farmer.transportAmount || 0));
  }
  const creditSummary = Array.from(creditsByCollector, ([collectorName, amount]) => (
    `${collectorName}: ${formatRegisterRwf(amount)} RWF`
  )).join(' · ');
  doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(6.5)
    .text(`Transport deducted from farmers and credited separately from Collector payroll: ${creditSummary || '0 RWF'}`, leftMargin, doc.y, { width: contentWidth });
  doc.y += 18;
}

const mccPdfService = {
  async renderFarmerPeriodRegister({ org, register, collector, entries = [] }) {
    const { doc, promise } = createDoc({ landscape: true });
    entries = filterRecordedFarmerPeriodEntries(entries);
    const transportCredit = round2(Number(
      register.snapshotData?.transportCreditAmount
      ?? entries.reduce((sum, entry) => sum + Number(entry.transportAmount || 0), 0)
    ));
    const title = "URUTONDE RW'IBARURAMARI RY'ABOROZI";
    const subtitle = `MCC FARMER PERIOD REGISTER · ${register.status}`;
    drawHeader(doc, {
      title,
      subtitle,
      org,
      period: formatPeriodString(register),
      isLandscape: true,
    });

    const leftMargin = 30;
    const contentWidth = doc.page.width - 60;
    doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(9)
      .text(`UMUCUNDA / COLLECTOR: ${collector.name || '—'} (${collector.collectorCode || '—'})`, leftMargin, doc.y);
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7.5)
      .text(`Transport credited to this Collector (separate from payroll): ${formatRegisterRwf(transportCredit)} RWF`, leftMargin, doc.y + 2);
    doc.moveDown(0.5);
    if (entries.length === 0) {
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(9)
        .text('No farmer entries have been recorded for this period.', leftMargin, doc.y);
      drawPageNumbers(doc);
      doc.end();
      return promise;
    }

    const cols = [
      { title: 'No', width: 20, align: 'center' },
      { title: 'Code', width: 38, align: 'left' },
      { title: 'Umworozi / Farmer', width: 95, align: 'left' },
      { title: 'ID', width: 48, align: 'left' },
      { title: 'Telefoni', width: 45, align: 'left' },
      { title: 'Litiro', width: 43, align: 'right' },
      { title: 'Igiciro', width: 42, align: 'right' },
      { title: 'Mbisi', width: 50, align: 'right' },
      { title: 'Transport', width: 52, align: 'right' },
      { title: 'Igipande', width: 42, align: 'right' },
      { title: 'Avance', width: 42, align: 'right' },
      { title: 'Ibindi', width: 42, align: 'right' },
      { title: 'Ejoheza', width: 48, align: 'right' },
      { title: 'Ayishyurwa', width: 56, align: 'right' },
      { title: 'Banki', width: 64, align: 'left' },
    ];
    const drawColumns = (y) => drawFarmerTableHeader(doc, leftMargin, contentWidth, y, cols);
    let rowY = drawColumns(doc.y + 6);
    const totals = { liters: 0, gross: 0, transport: 0, igipande: 0, avance: 0, ibindi: 0, ejoheza: 0, net: 0 };

    entries.forEach((entry, index) => {
      const accountNumber = typeof entry.accountNumber === 'string' && entry.accountNumber.length > 0
        ? entry.accountNumber
        : '—';
      doc.font('Helvetica').fontSize(6.5);
      const accountDetail = `Account: ${accountNumber}`;
      const detailHeight = Math.max(8, doc.heightOfString(accountDetail, { width: contentWidth - 8 }) + 2);
      const rowHeight = 17 + detailHeight;
      if (rowY + rowHeight > doc.page.height - 70) {
        doc.addPage();
        drawContinuationHeader(doc, {
          title,
          collector,
          period: register,
          org,
          isLandscape: true,
        });
        rowY = drawColumns(doc.y + 4);
      }
      if (index % 2 === 1) doc.rect(leftMargin, rowY, contentWidth, rowHeight).fillColor(COLORS.altRow).fill();
      const values = [
        String(index + 1),
        entry.farmerCode || '—',
        entry.farmerName || '—',
        entry.nationalId || '—',
        entry.phone || '—',
        formatRegisterLiters(entry.milkQuantity),
        formatRegisterRwf(entry.milkPrice),
        formatRegisterRwf(entry.grossAmount),
        formatRegisterRwf(entry.transportAmount),
        formatRegisterRwf(entry.igipande),
        formatRegisterRwf(entry.avance),
        formatRegisterRwf(entry.ibindi),
        formatRegisterRwf(entry.ejoheza),
        formatRegisterRwf(entry.netPayable),
        entry.bankName || '—',
      ];
      let x = leftMargin + 4;
      values.forEach((value, cellIndex) => {
        const col = cols[cellIndex];
        doc.fillColor(COLORS.ink).font(cellIndex === 2 || cellIndex === 12 ? 'Helvetica-Bold' : 'Helvetica').fontSize(6.5)
          .text(String(value), x, rowY + 4, { width: col.width - 4, align: col.align, lineBreak: false, ellipsis: true });
        x += col.width;
      });
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(6.5)
        .text(accountDetail, leftMargin + 4, rowY + 18, {
          width: contentWidth - 8,
          lineGap: 0,
        });
      totals.liters += Number(entry.milkQuantity || 0);
      totals.gross += Number(entry.grossAmount || 0);
      totals.transport += Number(entry.transportAmount || 0);
      totals.igipande += Number(entry.igipande || 0);
      totals.avance += Number(entry.avance || 0);
      totals.ibindi += Number(entry.ibindi || 0);
      totals.ejoheza += Number(entry.ejoheza || 0);
      totals.net += Number(entry.netPayable || 0);
      rowY += rowHeight;
    });

    if (rowY > doc.page.height - 70) {
      doc.addPage();
      drawContinuationHeader(doc, { title, collector, period: register, org, isLandscape: true });
      rowY = doc.y + 6;
    }
    doc.rect(leftMargin, rowY, contentWidth, 19).fillColor(COLORS.blueDark).fill();
    doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(7);
    const totalValues = [
      'TOTAL', '', '', '', '',
      formatRegisterLiters(round2(totals.liters)),
      '',
      formatRegisterRwf(round2(totals.gross)),
      formatRegisterRwf(round2(totals.transport)),
      formatRegisterRwf(round2(totals.igipande)),
      formatRegisterRwf(round2(totals.avance)),
      formatRegisterRwf(round2(totals.ibindi)),
      formatRegisterRwf(round2(totals.ejoheza)),
      formatRegisterRwf(round2(totals.net)),
      '',
    ];
    let totalX = leftMargin + 4;
    totalValues.forEach((value, index) => {
      doc.text(value, totalX, rowY + 5, { width: cols[index].width - 4, align: cols[index].align, lineBreak: false });
      totalX += cols[index].width;
    });

    doc.y = rowY + 28;
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7)
      .text(register.finalizedAt
        ? `Finalized by MCC Manager · ${new Date(register.finalizedAt).toISOString()}`
        : 'Draft report · Not finalized', leftMargin, doc.y);
    drawPageNumbers(doc);
    doc.end();
    return promise;
  },

  // 0. Individual Collector Ukwezi Report (Comprehensive A4 Landscape with Assigned Farmers)
  async renderIndividualCollectorUkweziReport({ org, period, collector = {}, milkEntries = [], farmers = [] }) {
    const { doc, promise } = createDoc({ landscape: true });
    const colName = (collector.collectorName || collector.name || 'Umucunda').toUpperCase();
    const colCode = collector.collectorCode || 'COL';
    const periodStr = formatPeriodString(period);

    drawHeader(doc, {
      title: "RAPORO Y'UMUCUNDA N'ABOROZI ASHAMIKIYEHO",
      subtitle: 'INDIVIDUAL COLLECTOR UKWEZI REPORT & ASSIGNED FARMERS',
      org,
      period: periodStr,
      isLandscape: true,
    });

    const leftMargin = 30;
    const rightMargin = 30;
    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const contentWidth = pageWidth - 60;

    // Collector Profile & Financial Summary Card
    const colY = doc.y;
    doc.rect(leftMargin, colY, contentWidth, 50).fillColor(COLORS.altRow).fill();
    doc.rect(leftMargin, colY, contentWidth, 50).strokeColor(COLORS.border).stroke();

    // Profile Details
    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(10)
      .text(`${colName} (${colCode})`, leftMargin + 8, colY + 6);
    doc.fillColor(COLORS.ink).font('Helvetica').fontSize(7.5);
    doc.text(`Indangamuntu: ${collector.nationalId || '—'}  |  Tel: ${collector.phone || '—'}  |  Iminsi y'amata: ${collector.deliveryDaysCount ?? '—'}`, leftMargin + 8, colY + 20);
    doc.text(`Banki: ${collector.bankName || 'BK'}  |  Konti (Account): ${collector.accountNumber || '—'}  |  Imiterere: ${collector.paymentStatus || 'Draft'}`, leftMargin + 8, colY + 32);

    // 5 Mini KPI boxes for Collector's Own Calculations
    const ejohezaCol = collector.ejohezaAmount !== undefined ? Number(collector.ejohezaAmount) : (collector.totalLiters ? round2(Number(collector.totalLiters) * 50) : 0);
    const otherDedCol = collector.otherDeductionsAmount !== undefined ? Number(collector.otherDeductionsAmount) : Math.max(0, round2(Number(collector.deductionsAmount || 0) - ejohezaCol));
    const kpiStartX = leftMargin + 250;
    const kpiBoxWidth = (contentWidth - 256) / 5;
    const kpis = [
      { label: "AMATA Y'UMUCUNDA", val: formatLiters(collector.totalLiters) },
      { label: 'AGACIRO MBISI (GROSS)', val: formatRwf(collector.grossAmount) },
      { label: 'EJOHEZA (50 RWF/L)', val: formatRwf(ejohezaCol), isEjoheza: true },
      { label: 'IBINDI BIKURWAMO', val: formatRwf(otherDedCol) },
      { label: 'AYISHYURWA / NET', val: formatRwf(collector.netAmount), isNet: true },
    ];

    kpis.forEach((kpi, idx) => {
      const kx = kpiStartX + idx * (kpiBoxWidth + 1.5);
      if (kpi.isNet) {
        doc.rect(kx, colY + 3, kpiBoxWidth, 44).fillColor(COLORS.blueDark).fill();
        doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(6).text(kpi.label, kx + 3, colY + 7, { width: kpiBoxWidth - 6 });
        doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(9).text(kpi.val, kx + 3, colY + 22, { width: kpiBoxWidth - 6 });
      } else {
        doc.rect(kx, colY + 3, kpiBoxWidth, 44).fillColor(kpi.isEjoheza ? COLORS.bluePale : COLORS.white).fill();
        doc.rect(kx, colY + 3, kpiBoxWidth, 44).strokeColor(COLORS.border).stroke();
        doc.fillColor(kpi.isEjoheza ? COLORS.blueDark : COLORS.muted).font('Helvetica-Bold').fontSize(6).text(kpi.label, kx + 3, colY + 7, { width: kpiBoxWidth - 6 });
        doc.fillColor(kpi.isEjoheza ? COLORS.blueDark : COLORS.ink).font('Helvetica-Bold').fontSize(9).text(kpi.val, kx + 3, colY + 22, { width: kpiBoxWidth - 6 });
      }
    });

    doc.y = colY + 58;

    // Assigned Farmers Section Header
    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(8.5)
      .text(`ABOROZI BASHAMIKIYE KURI UYU MUCUNDA (ASSIGNED FARMERS REGISTER — ${farmers.length})`, leftMargin, doc.y);
    doc.moveDown(0.2);

    const cols = [
      { title: 'No', width: 24, align: 'center' },
      { title: 'Code', width: 48, align: 'left' },
      { title: 'Umworozi (Farmer Name)', width: 120, align: 'left' },
      { title: 'Telefoni', width: 66, align: 'left' },
      { title: 'Banki & Konti', width: 100, align: 'left' },
      { title: 'Igitondo', width: 42, align: 'right' },
      { title: 'Umugoroba', width: 42, align: 'right' },
      { title: 'Litiro (L)', width: 48, align: 'right' },
      { title: 'Igiciro', width: 40, align: 'right' },
      { title: 'Mbisi', width: 64, align: 'right' },
      { title: 'Ejoheza (50)', width: 64, align: 'right' },
      { title: 'Ibindi', width: 54, align: 'right' },
      { title: 'Ayishyurwa', width: 68, align: 'right' },
    ];

    let rowY = doc.y + 4;
    rowY = drawFarmerTableHeader(doc, leftMargin, contentWidth, rowY, cols);

    if (farmers.length === 0) {
      doc.rect(leftMargin, rowY, contentWidth, 24).fillColor(COLORS.altRow).fill();
      doc.fillColor(COLORS.muted).font('Helvetica-Oblique').fontSize(8)
        .text('Nta borozi bashamikiye kuri uyu mucunda muri iki gihe (No assigned farmers recorded for this collector in this period).', leftMargin + 10, rowY + 7);
      rowY += 28;
    } else {
      farmers.forEach((f, idx) => {
        const rowHeight = 16;
        if (rowY + rowHeight > pageHeight - 45) {
          doc.addPage();
          drawContinuationHeader(doc, {
            title: "RAPORO Y'UMUCUNDA N'ABOROZI BE",
            collector,
            period: periodStr,
            org,
            isLandscape: true,
          });
          rowY = drawFarmerTableHeader(doc, leftMargin, contentWidth, doc.y, cols);
        }

        if (idx % 2 === 1) doc.rect(leftMargin, rowY, contentWidth, rowHeight).fillColor(COLORS.altRow).fill();
        const ejoheza = f.ejohezaAmount !== undefined ? f.ejohezaAmount : (f.totalLiters ? round2(Number(f.totalLiters) * 50) : 0);
        const otherDed = f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, round2(Number(f.deductionsAmount || 0) - ejoheza));

        let x = leftMargin + 4;
        doc.fillColor(COLORS.ink).font('Helvetica').fontSize(7);
        doc.text(String(idx + 1), x, rowY + 4, { width: cols[0].width - 4, align: cols[0].align });
        x += cols[0].width;
        doc.text(f.farmerCode || '—', x, rowY + 4, { width: cols[1].width - 4, align: cols[1].align });
        x += cols[1].width;
        doc.font('Helvetica-Bold').text(f.farmerName || f.name, x, rowY + 4, { width: cols[2].width - 4, align: cols[2].align });
        x += cols[2].width;
        doc.font('Helvetica').text(f.phone || '—', x, rowY + 4, { width: cols[3].width - 4, align: cols[3].align });
        x += cols[3].width;
        const bankAcc = `${f.bankName || 'BK'} ${maskAccountNumber(f.accountNumber)}`;
        doc.text(bankAcc, x, rowY + 4, { width: cols[4].width - 4, align: cols[4].align });
        x += cols[4].width;
        doc.text(formatLiters(f.morningLiters || 0), x, rowY + 4, { width: cols[5].width - 4, align: cols[5].align });
        x += cols[5].width;
        doc.text(formatLiters(f.eveningLiters || 0), x, rowY + 4, { width: cols[6].width - 4, align: cols[6].align });
        x += cols[6].width;
        doc.font('Helvetica-Bold').text(formatLiters(f.totalLiters), x, rowY + 4, { width: cols[7].width - 4, align: cols[7].align });
        x += cols[7].width;
        doc.font('Helvetica').text(formatRwf(f.pricePerLiter || collector.pricePerLiter || 400), x, rowY + 4, { width: cols[8].width - 4, align: cols[8].align });
        x += cols[8].width;
        doc.text(formatRwf(f.grossAmount), x, rowY + 4, { width: cols[9].width - 4, align: cols[9].align });
        x += cols[9].width;
        doc.text(formatRwf(ejoheza), x, rowY + 4, { width: cols[10].width - 4, align: cols[10].align });
        x += cols[10].width;
        doc.text(formatRwf(otherDed), x, rowY + 4, { width: cols[11].width - 4, align: cols[11].align });
        x += cols[11].width;
        doc.font('Helvetica-Bold').text(formatRwf(f.netAmount), x, rowY + 4, { width: cols[12].width - 4, align: cols[12].align });

        rowY += rowHeight;
      });

      // Farmer Subtotals Row
      const totMorn = farmers.reduce((s, f) => s + Number(f.morningLiters || 0), 0);
      const totEve = farmers.reduce((s, f) => s + Number(f.eveningLiters || 0), 0);
      const totLiters = farmers.reduce((s, f) => s + Number(f.totalLiters || 0), 0);
      const totGross = farmers.reduce((s, f) => s + Number(f.grossAmount || 0), 0);
      const totEjoheza = farmers.reduce((s, f) => s + Number(f.ejohezaAmount !== undefined ? f.ejohezaAmount : (f.totalLiters ? Number(f.totalLiters) * 50 : 0)), 0);
      const totOther = farmers.reduce((s, f) => s + Number(f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, Number(f.deductionsAmount || 0) - (f.ejohezaAmount || 0))), 0);
      const totNet = farmers.reduce((s, f) => s + Number(f.netAmount || 0), 0);

      if (rowY + 20 > pageHeight - 45) {
        doc.addPage();
        drawContinuationHeader(doc, { title: "RAPORO Y'UMUCUNDA N'ABOROZI BE", collector, period: periodStr, org, isLandscape: true });
        rowY = doc.y + 4;
      }

      doc.rect(leftMargin, rowY, contentWidth, 18).fillColor(COLORS.bluePale).fill();
      let tx = leftMargin + 4;
      doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(6.5);
      const prefixW = cols[0].width + cols[1].width + cols[2].width + cols[3].width + cols[4].width;
      doc.text("IGITERANYO CY'ABOROZI (FARMERS SUBTOTAL)", tx, rowY + 5, { width: prefixW - 6, align: 'right' });
      tx += prefixW;
      doc.text(formatLiters(totMorn), tx, rowY + 5, { width: cols[5].width - 4, align: cols[5].align });
      tx += cols[5].width;
      doc.text(formatLiters(totEve), tx, rowY + 5, { width: cols[6].width - 4, align: cols[6].align });
      tx += cols[6].width;
      doc.text(formatLiters(totLiters), tx, rowY + 5, { width: cols[7].width - 4, align: cols[7].align });
      tx += cols[7].width;
      doc.text('—', tx, rowY + 5, { width: cols[8].width - 4, align: cols[8].align });
      tx += cols[8].width;
      doc.text(formatRwf(totGross), tx, rowY + 5, { width: cols[9].width - 4, align: cols[9].align });
      tx += cols[9].width;
      doc.text(formatRwf(totEjoheza), tx, rowY + 5, { width: cols[10].width - 4, align: cols[10].align });
      tx += cols[10].width;
      doc.text(formatRwf(totOther), tx, rowY + 5, { width: cols[11].width - 4, align: cols[11].align });
      tx += cols[11].width;
      doc.text(formatRwf(totNet), tx, rowY + 5, { width: cols[12].width - 4, align: cols[12].align });
      rowY += 22;
    }

    // Accounting Integrity & Reconciliation Banner
    if (rowY + 34 > pageHeight - 110) {
      doc.addPage();
      drawContinuationHeader(doc, { title: "RAPORO Y'UMUCUNDA N'ABOROZI BE", collector, period: periodStr, org, isLandscape: true });
      rowY = doc.y + 6;
    }

    doc.rect(leftMargin, rowY, contentWidth, 30).fillColor('#f1f5f9').fill();
    doc.rect(leftMargin, rowY, contentWidth, 30).strokeColor(COLORS.line).stroke();
    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(7.5)
      .text('ISUZUMANYISHA RY\'IBARURAMARI (FINANCIAL RECONCILIATION & INTEGRITY)', leftMargin + 8, rowY + 5);
    doc.fillColor(COLORS.ink).font('Helvetica').fontSize(6.5)
      .text(`Umucunda Net: ${formatRwf(collector.netAmount)}  |  Aborozi Bose Net: ${formatRwf(farmers.reduce((s, f) => s + Number(f.netAmount || 0), 0))}  |  Ejoheza y'Umucunda: ${formatRwf(ejohezaCol)}  |  Ejoheza y'Aborozi: ${formatRwf(farmers.reduce((s, f) => s + Number(f.ejohezaAmount || 0), 0))}`, leftMargin + 8, rowY + 14);
    doc.fillColor(COLORS.muted).font('Helvetica-Oblique').fontSize(6)
      .text('Ibyakuwe ku borozi ntibyiyongera ku mushahara w\'umucunda. Ejoheza ni 50 RWF/L kuri buri muntu ku giti cye.', leftMargin + 8, rowY + 22);

    doc.y = rowY + 36;
    drawEndorsements(doc, { isLandscape: true, includeCollector: true });
    drawPageNumbers(doc);
    doc.end();
    return promise;
  },

  // 0.1 Overall Consolidated MCC Collectors & Farmers Report (A4 Landscape Multi-Page)
  async renderOverallCollectorsReport({ org, period, collectors = [], farmers = [] }) {
    const { doc, promise } = createDoc({ landscape: true });
    const periodStr = formatPeriodString(period);

    // Page 1: MCC Heading & Overall Summary
    drawHeader(doc, {
      title: "RAPORO RUSANGE Y'IKIGO CY'IKUSANYIRIZO",
      subtitle: 'CONSOLIDATED MCC COLLECTORS & FARMERS REPORT',
      org,
      period: periodStr,
      isLandscape: true,
    });

    const leftMargin = 30;
    const rightMargin = 30;
    const pageWidth = doc.page.width;
    const pageHeight = doc.page.height;
    const contentWidth = pageWidth - 60;

    // Organization Overall Summary KPIs
    const totalVolume = round2(collectors.reduce((s, c) => s + Number(c.totalLiters || 0), 0));
    const totalGross = round2(collectors.reduce((s, c) => s + Number(c.grossAmount || 0), 0));
    const totalEjoheza = round2(collectors.reduce((s, c) => s + Number(c.ejohezaAmount !== undefined ? c.ejohezaAmount : (c.totalLiters ? Number(c.totalLiters) * 50 : 0)), 0));
    const totalOtherDed = round2(collectors.reduce((s, c) => s + Number(c.otherDeductionsAmount !== undefined ? c.otherDeductionsAmount : Math.max(0, Number(c.deductionsAmount || 0) - (c.ejohezaAmount || 0))), 0));
    const totalNet = round2(collectors.reduce((s, c) => s + Number(c.netAmount || 0), 0));

    const kpiY = doc.y;
    const kpiWidth = (contentWidth - 25) / 6;
    const orgKpis = [
      { label: 'AMATA YOSE (L)', val: formatLiters(totalVolume) },
      { label: 'AGACIRO MBISI (RWF)', val: formatRwf(totalGross) },
      { label: 'EJOHEZA (50 RWF/L)', val: formatRwf(totalEjoheza), isEjoheza: true },
      { label: 'IBINDI BIKURWAMO', val: formatRwf(totalOtherDed) },
      { label: 'AYISHYURWA (NET RWF)', val: formatRwf(totalNet), isNet: true },
      { label: 'ABACUNDA / ABOROZI', val: `${collectors.length} / ${farmers.length}` },
    ];

    orgKpis.forEach((kpi, idx) => {
      const x = leftMargin + idx * (kpiWidth + 5);
      if (kpi.isNet) {
        doc.rect(x, kpiY, kpiWidth, 38).fillColor(COLORS.blueDark).fill();
        doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(6).text(kpi.label, x + 3, kpiY + 6, { width: kpiWidth - 6 });
        doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(8.5).text(kpi.val, x + 3, kpiY + 20, { width: kpiWidth - 6 });
      } else {
        doc.rect(x, kpiY, kpiWidth, 38).fillColor(kpi.isEjoheza ? COLORS.bluePale : COLORS.white).fill();
        doc.rect(x, kpiY, kpiWidth, 38).strokeColor(COLORS.border).stroke();
        doc.fillColor(kpi.isEjoheza ? COLORS.blueDark : COLORS.muted).font('Helvetica-Bold').fontSize(6).text(kpi.label, x + 3, kpiY + 6, { width: kpiWidth - 6 });
        doc.fillColor(kpi.isEjoheza ? COLORS.blueDark : COLORS.ink).font('Helvetica-Bold').fontSize(8.5).text(kpi.val, x + 3, kpiY + 20, { width: kpiWidth - 6 });
      }
    });

    doc.y = kpiY + 46;
    const totalFarmerTransport = round2(farmers.reduce((sum, farmer) => sum + Number(farmer.transportAmount || 0), 0));
    doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(7)
      .text(`TRANSPORT DEDUCTED FROM FARMERS / CREDITED TO COLLECTORS (SEPARATE FROM PAYROLL): ${formatRwf(totalFarmerTransport)} RWF`, leftMargin, doc.y);
    doc.moveDown(0.6);

    // Concise Overview Table of all Collectors
    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(8.5)
      .text('INCAMAKE Y\'ABACUNDA BOSE (OVERALL COLLECTORS SUMMARY ROSTER)', leftMargin, doc.y);
    doc.moveDown(0.2);

    const sumCols = [
      { title: 'No', width: 24, align: 'center' },
      { title: 'Code', width: 48, align: 'left' },
      { title: 'Umucunda (Collector)', width: 130, align: 'left' },
      { title: 'Banki & Konti', width: 110, align: 'left' },
      { title: 'Aborozi', width: 44, align: 'center' },
      { title: 'Litiro (L)', width: 60, align: 'right' },
      { title: 'Mbisi (RWF)', width: 72, align: 'right' },
      { title: 'Ejoheza (50)', width: 68, align: 'right' },
      { title: 'Ibindi', width: 64, align: 'right' },
      { title: 'Ayishyurwa', width: 80, align: 'right' },
      { title: 'Imiterere', width: 70, align: 'center' },
    ];

    let rowY = doc.y + 4;
    doc.rect(leftMargin, rowY, contentWidth, 18).fillColor(COLORS.bluePale).fill();
    let scx = leftMargin + 4;
    sumCols.forEach((col) => {
      doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(6.5)
        .text(col.title, scx, rowY + 5, { width: col.width - 4, align: col.align });
      scx += col.width;
    });
    rowY += 18;

    collectors.forEach((col, idx) => {
      if (rowY + 16 > pageHeight - 45) {
        doc.addPage();
        drawContinuationHeader(doc, { title: 'INCAMAKE Y\'ABACUNDA BOSE', period: periodStr, org, isLandscape: true });
        doc.rect(leftMargin, doc.y, contentWidth, 18).fillColor(COLORS.bluePale).fill();
        let hcx = leftMargin + 4;
        sumCols.forEach((c) => {
          doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(6.5)
            .text(c.title, hcx, doc.y + 5, { width: c.width - 4, align: c.align });
          hcx += c.width;
        });
        rowY = doc.y + 18;
      }

      if (idx % 2 === 1) doc.rect(leftMargin, rowY, contentWidth, 16).fillColor(COLORS.altRow).fill();
      const ejoheza = col.ejohezaAmount !== undefined ? col.ejohezaAmount : (col.totalLiters ? round2(Number(col.totalLiters) * 50) : 0);
      const otherDed = col.otherDeductionsAmount !== undefined ? col.otherDeductionsAmount : Math.max(0, round2(Number(col.deductionsAmount || 0) - ejoheza));
      const colFarmerCount = farmers.filter((f) => Number(f.collectorId) === Number(col.collectorId || col.id)).length;

      let x = leftMargin + 4;
      doc.fillColor(COLORS.ink).font('Helvetica').fontSize(7);
      doc.text(String(idx + 1), x, rowY + 4, { width: sumCols[0].width - 4, align: sumCols[0].align });
      x += sumCols[0].width;
      doc.text(col.collectorCode || '—', x, rowY + 4, { width: sumCols[1].width - 4, align: sumCols[1].align });
      x += sumCols[1].width;
      doc.font('Helvetica-Bold').text(col.collectorName || col.name || '—', x, rowY + 4, { width: sumCols[2].width - 4, align: sumCols[2].align });
      x += sumCols[2].width;
      const bankAcc = `${col.bankName || 'BK'} ${maskAccountNumber(col.accountNumber)}`;
      doc.font('Helvetica').text(bankAcc, x, rowY + 4, { width: sumCols[3].width - 4, align: sumCols[3].align });
      x += sumCols[3].width;
      doc.font('Helvetica-Bold').text(String(colFarmerCount), x, rowY + 4, { width: sumCols[4].width - 4, align: sumCols[4].align });
      x += sumCols[4].width;
      doc.text(formatLiters(col.totalLiters), x, rowY + 4, { width: sumCols[5].width - 4, align: sumCols[5].align });
      x += sumCols[5].width;
      doc.font('Helvetica').text(formatRwf(col.grossAmount), x, rowY + 4, { width: sumCols[6].width - 4, align: sumCols[6].align });
      x += sumCols[6].width;
      doc.text(formatRwf(ejoheza), x, rowY + 4, { width: sumCols[7].width - 4, align: sumCols[7].align });
      x += sumCols[7].width;
      doc.text(formatRwf(otherDed), x, rowY + 4, { width: sumCols[8].width - 4, align: sumCols[8].align });
      x += sumCols[8].width;
      doc.font('Helvetica-Bold').text(formatRwf(col.netAmount), x, rowY + 4, { width: sumCols[9].width - 4, align: sumCols[9].align });
      x += sumCols[9].width;
      doc.font('Helvetica').text(col.paymentStatus || 'Draft', x, rowY + 4, { width: sumCols[10].width - 4, align: sumCols[10].align });
      rowY += 16;
    });

    // Grand Totals for Overview Table
    doc.rect(leftMargin, rowY, contentWidth, 18).fillColor(COLORS.blueDark).fill();
    let stx = leftMargin + 4;
    doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(7);
    const sumPrefixW = sumCols[0].width + sumCols[1].width + sumCols[2].width + sumCols[3].width + sumCols[4].width;
    doc.text('TOTAL / IGITERANYO CYOSE', stx, rowY + 5, { width: sumPrefixW - 6, align: 'right' });
    stx += sumPrefixW;
    doc.text(formatLiters(totalVolume), stx, rowY + 5, { width: sumCols[5].width - 4, align: sumCols[5].align });
    stx += sumCols[5].width;
    doc.text(formatRwf(totalGross), stx, rowY + 5, { width: sumCols[6].width - 4, align: sumCols[6].align });
    stx += sumCols[6].width;
    doc.text(formatRwf(totalEjoheza), stx, rowY + 5, { width: sumCols[7].width - 4, align: sumCols[7].align });
    stx += sumCols[7].width;
    doc.text(formatRwf(totalOtherDed), stx, rowY + 5, { width: sumCols[8].width - 4, align: sumCols[8].align });
    stx += sumCols[8].width;
    doc.text(formatRwf(totalNet), stx, rowY + 5, { width: sumCols[9].width - 4, align: sumCols[9].align });
    rowY += 24;

    // NOW: Collector-by-Collector Detailed Sections
    const fCols = [
      { title: 'No', width: 24, align: 'center' },
      { title: 'Code', width: 48, align: 'left' },
      { title: 'Umworozi (Farmer Name)', width: 100, align: 'left' },
      { title: 'Telefoni', width: 56, align: 'left' },
      { title: 'Banki & Konti', width: 92, align: 'left' },
      { title: 'Igitondo', width: 42, align: 'right' },
      { title: 'Umugoroba', width: 42, align: 'right' },
      { title: 'Litiro (L)', width: 48, align: 'right' },
      { title: 'Igiciro', width: 40, align: 'right' },
      { title: 'Mbisi', width: 64, align: 'right' },
      { title: 'Ejoheza (50)', width: 64, align: 'right' },
      { title: 'Transport', width: 48, align: 'right' },
      { title: 'Ibindi', width: 50, align: 'right' },
      { title: 'Ayishyurwa', width: 64, align: 'right' },
    ];

    collectors.forEach((col, cIdx) => {
      const colFarmers = farmers.filter((f) => Number(f.collectorId) === Number(col.collectorId || col.id));
      const colName = (col.collectorName || col.name || `Umucunda ${cIdx + 1}`).toUpperCase();
      const colCode = col.collectorCode || `COL-${cIdx + 1}`;

      // Start each collector on a fresh page or clear section break
      if (rowY + 110 > pageHeight - 45 || cIdx === 0) {
        doc.addPage();
        drawContinuationHeader(doc, {
          title: `ICYICIRO CY'UMUCUNDA: ${colName}`,
          collector: col,
          period: periodStr,
          org,
          isLandscape: true,
        });
        rowY = doc.y;
      } else {
        rowY += 10;
        doc.moveTo(leftMargin, rowY).lineTo(pageWidth - rightMargin, rowY).strokeColor(COLORS.line).stroke();
        rowY += 8;
      }

      // Collector Header Banner
      const colY = rowY;
      doc.rect(leftMargin, colY, contentWidth, 42).fillColor(COLORS.altRow).fill();
      doc.rect(leftMargin, colY, contentWidth, 42).strokeColor(COLORS.border).stroke();

      doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(9)
        .text(`UMUCUNDA: ${colName} (${colCode})`, leftMargin + 8, colY + 5);
      doc.fillColor(COLORS.ink).font('Helvetica').fontSize(7)
        .text(`Indangamuntu: ${col.nationalId || '—'}  |  Tel: ${col.phone || '—'}  |  Banki: ${col.bankName || 'BK'}  |  Konti: ${col.accountNumber || '—'}`, leftMargin + 8, colY + 17);
      doc.text(`Iminsi y'amata: ${col.deliveryDaysCount ?? '—'}  |  Aborozi: ${colFarmers.length}  |  Transport credit (separate): ${formatRwf(col.transportCreditAmount || 0)} RWF`, leftMargin + 8, colY + 28);

      // Mini KPI cards for Collector
      const ejohezaCol = col.ejohezaAmount !== undefined ? Number(col.ejohezaAmount) : (col.totalLiters ? round2(Number(col.totalLiters) * 50) : 0);
      const otherDedCol = col.otherDeductionsAmount !== undefined ? Number(col.otherDeductionsAmount) : Math.max(0, round2(Number(col.deductionsAmount || 0) - ejohezaCol));
      const cKpiStartX = leftMargin + 260;
      const cKpiW = (contentWidth - 266) / 5;
      const cKpis = [
        { label: 'AMATA Y\'UMUCUNDA', val: formatLiters(col.totalLiters) },
        { label: 'AGACIRO MBISI', val: formatRwf(col.grossAmount) },
        { label: 'EJOHEZA (50 RWF/L)', val: formatRwf(ejohezaCol), isEjoheza: true },
        { label: 'IBINDI BIKURWAMO', val: formatRwf(otherDedCol) },
        { label: 'NET Y\'UMUCUNDA', val: formatRwf(col.netAmount), isNet: true },
      ];

      cKpis.forEach((kpi, kIdx) => {
        const kx = cKpiStartX + kIdx * (cKpiW + 1.5);
        if (kpi.isNet) {
          doc.rect(kx, colY + 2, cKpiW, 38).fillColor(COLORS.blueDark).fill();
          doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(5.5).text(kpi.label, kx + 3, colY + 5, { width: cKpiW - 6 });
          doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(8.5).text(kpi.val, kx + 3, colY + 18, { width: cKpiW - 6 });
        } else {
          doc.rect(kx, colY + 2, cKpiW, 38).fillColor(kpi.isEjoheza ? COLORS.bluePale : COLORS.white).fill();
          doc.rect(kx, colY + 2, cKpiW, 38).strokeColor(COLORS.border).stroke();
          doc.fillColor(kpi.isEjoheza ? COLORS.blueDark : COLORS.muted).font('Helvetica-Bold').fontSize(5.5).text(kpi.label, kx + 3, colY + 5, { width: cKpiW - 6 });
          doc.fillColor(kpi.isEjoheza ? COLORS.blueDark : COLORS.ink).font('Helvetica-Bold').fontSize(8.5).text(kpi.val, kx + 3, colY + 18, { width: cKpiW - 6 });
        }
      });

      rowY = colY + 48;

      // Table of assigned farmers for this collector
      if (colFarmers.length === 0) {
        doc.rect(leftMargin, rowY, contentWidth, 20).fillColor('#f8fafc').fill();
        doc.fillColor(COLORS.muted).font('Helvetica-Oblique').fontSize(7.5)
          .text(`Nta borozi bashamikiye kuri uyu mucunda muri iki gihe (0 assigned farmers recorded for ${colName}).`, leftMargin + 8, rowY + 6);
        rowY += 26;
      } else {
        doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(7.5)
          .text(`Aborozi bashamikiye kuri ${colName} (${colFarmers.length}):`, leftMargin, rowY);
        rowY += 12;

        rowY = drawFarmerTableHeader(doc, leftMargin, contentWidth, rowY, fCols);

        colFarmers.forEach((f, fIdx) => {
          const rowH = 15;
          if (rowY + rowH > pageHeight - 45) {
            doc.addPage();
            drawContinuationHeader(doc, {
              title: `RAPORO RUSANGE: UMUCUNDA ${colName}`,
              collector: col,
              period: periodStr,
              org,
              isLandscape: true,
            });
            rowY = drawFarmerTableHeader(doc, leftMargin, contentWidth, doc.y, fCols);
          }

          if (fIdx % 2 === 1) doc.rect(leftMargin, rowY, contentWidth, rowH).fillColor(COLORS.altRow).fill();
          const fEjoheza = f.ejohezaAmount !== undefined ? f.ejohezaAmount : (f.totalLiters ? round2(Number(f.totalLiters) * 50) : 0);
          const fOtherDed = f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, round2(Number(f.deductionsAmount || 0) - fEjoheza));

          let fx = leftMargin + 4;
          doc.fillColor(COLORS.ink).font('Helvetica').fontSize(6.5);
          doc.text(String(fIdx + 1), fx, rowY + 4, { width: fCols[0].width - 4, align: fCols[0].align });
          fx += fCols[0].width;
          doc.text(f.farmerCode || '—', fx, rowY + 4, { width: fCols[1].width - 4, align: fCols[1].align });
          fx += fCols[1].width;
          doc.font('Helvetica-Bold').text(f.farmerName || f.name, fx, rowY + 4, { width: fCols[2].width - 4, align: fCols[2].align });
          fx += fCols[2].width;
          doc.font('Helvetica').text(f.phone || '—', fx, rowY + 4, { width: fCols[3].width - 4, align: fCols[3].align });
          fx += fCols[3].width;
          const fBank = `${f.bankName || 'BK'} ${maskAccountNumber(f.accountNumber)}`;
          doc.text(fBank, fx, rowY + 4, { width: fCols[4].width - 4, align: fCols[4].align });
          fx += fCols[4].width;
          doc.text(formatLiters(f.morningLiters || 0), fx, rowY + 4, { width: fCols[5].width - 4, align: fCols[5].align });
          fx += fCols[5].width;
          doc.text(formatLiters(f.eveningLiters || 0), fx, rowY + 4, { width: fCols[6].width - 4, align: fCols[6].align });
          fx += fCols[6].width;
          doc.font('Helvetica-Bold').text(formatLiters(f.totalLiters), fx, rowY + 4, { width: fCols[7].width - 4, align: fCols[7].align });
          fx += fCols[7].width;
          doc.font('Helvetica').text(formatRwf(f.pricePerLiter || 400), fx, rowY + 4, { width: fCols[8].width - 4, align: fCols[8].align });
          fx += fCols[8].width;
          doc.text(formatRwf(f.grossAmount), fx, rowY + 4, { width: fCols[9].width - 4, align: fCols[9].align });
          fx += fCols[9].width;
          doc.text(formatRwf(fEjoheza), fx, rowY + 4, { width: fCols[10].width - 4, align: fCols[10].align });
          fx += fCols[10].width;
          doc.text(formatRwf(f.transportAmount || 0), fx, rowY + 4, { width: fCols[11].width - 4, align: fCols[11].align });
          fx += fCols[11].width;
          doc.text(formatRwf(fOtherDed), fx, rowY + 4, { width: fCols[12].width - 4, align: fCols[12].align });
          fx += fCols[12].width;
          doc.font('Helvetica-Bold').text(formatRwf(f.netAmount), fx, rowY + 4, { width: fCols[13].width - 4, align: fCols[13].align });
          rowY += rowH;
        });

        // Subtotals for this collector's farmers
        const cfLiters = colFarmers.reduce((s, f) => s + Number(f.totalLiters || 0), 0);
        const cfGross = colFarmers.reduce((s, f) => s + Number(f.grossAmount || 0), 0);
        const cfEjoheza = colFarmers.reduce((s, f) => s + Number(f.ejohezaAmount !== undefined ? f.ejohezaAmount : (f.totalLiters ? Number(f.totalLiters) * 50 : 0)), 0);
        const cfTransport = colFarmers.reduce((s, f) => s + Number(f.transportAmount || 0), 0);
        const cfOther = colFarmers.reduce((s, f) => s + Number(f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, Number(f.deductionsAmount || 0) - (f.ejohezaAmount || 0))), 0);
        const cfNet = colFarmers.reduce((s, f) => s + Number(f.netAmount || 0), 0);

        if (rowY + 18 > pageHeight - 45) {
          doc.addPage();
          drawContinuationHeader(doc, { title: `RAPORO RUSANGE: UMUCUNDA ${colName}`, collector: col, period: periodStr, org, isLandscape: true });
          rowY = doc.y + 4;
        }

        doc.rect(leftMargin, rowY, contentWidth, 16).fillColor(COLORS.bluePale).fill();
        let cftx = leftMargin + 4;
        doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(6.5);
        const cfPrefixW = fCols[0].width + fCols[1].width + fCols[2].width + fCols[3].width + fCols[4].width + fCols[5].width + fCols[6].width;
        doc.text(`IGITERANYO CY'ABOROZI BA ${colCode} (${colFarmers.length})`, cftx, rowY + 4, { width: cfPrefixW - 6, align: 'right' });
        cftx += cfPrefixW;
        doc.text(formatLiters(cfLiters), cftx, rowY + 4, { width: fCols[7].width - 4, align: fCols[7].align });
        cftx += fCols[7].width;
        doc.text('—', cftx, rowY + 4, { width: fCols[8].width - 4, align: fCols[8].align });
        cftx += fCols[8].width;
        doc.text(formatRwf(cfGross), cftx, rowY + 4, { width: fCols[9].width - 4, align: fCols[9].align });
        cftx += fCols[9].width;
        doc.text(formatRwf(cfEjoheza), cftx, rowY + 4, { width: fCols[10].width - 4, align: fCols[10].align });
        cftx += fCols[10].width;
        doc.text(formatRwf(cfTransport), cftx, rowY + 4, { width: fCols[11].width - 4, align: fCols[11].align });
        cftx += fCols[11].width;
        doc.text(formatRwf(cfOther), cftx, rowY + 4, { width: fCols[12].width - 4, align: fCols[12].align });
        cftx += fCols[12].width;
        doc.text(formatRwf(cfNet), cftx, rowY + 4, { width: fCols[13].width - 4, align: fCols[13].align });
        rowY += 20;
      }
    });

    // Final Reconciled Organization-Level Totals (Section 6)
    if (rowY + 110 > pageHeight - 110) {
      doc.addPage();
      drawContinuationHeader(doc, { title: 'ISUZUMANYISHA RUSANGE RY\'IKIGO', period: periodStr, org, isLandscape: true });
      rowY = doc.y + 6;
    }

    const grandFarmerVol = farmers.reduce((s, f) => s + Number(f.totalLiters || 0), 0);
    const grandFarmerGross = farmers.reduce((s, f) => s + Number(f.grossAmount || 0), 0);
    const grandFarmerEjoheza = farmers.reduce((s, f) => s + Number(f.ejohezaAmount !== undefined ? f.ejohezaAmount : (f.totalLiters ? Number(f.totalLiters) * 50 : 0)), 0);
    const grandFarmerOther = farmers.reduce((s, f) => s + Number(f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, Number(f.deductionsAmount || 0) - (f.ejohezaAmount || 0))), 0);
    const grandFarmerNet = farmers.reduce((s, f) => s + Number(f.netAmount || 0), 0);

    doc.rect(leftMargin, rowY, contentWidth, 52).fillColor('#f8fafc').fill();
    doc.rect(leftMargin, rowY, contentWidth, 52).strokeColor(COLORS.blueDark).stroke();

    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(8.5)
      .text('ISUZUMANYISHA N\'IBARURAMARI RUSANGE RY\'IKIGO (FINAL RECONCILED ORGANIZATION TOTALS)', leftMargin + 8, rowY + 5);

    doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(7.5);
    doc.text(`1. Payroll y'Abacunda (${collectors.length}): Amata: ${formatLiters(totalVolume)} | Mbisi: ${formatRwf(totalGross)} | Ejoheza: ${formatRwf(totalEjoheza)} | Ibindi: ${formatRwf(totalOtherDed)} | NET: ${formatRwf(totalNet)}`, leftMargin + 8, rowY + 17);
    doc.text(`2. Iyishyurwa ry'Aborozi (${farmers.length}): Amata: ${formatLiters(grandFarmerVol)} | Mbisi: ${formatRwf(grandFarmerGross)} | Ejoheza: ${formatRwf(grandFarmerEjoheza)} | Ibindi: ${formatRwf(grandFarmerOther)} | NET: ${formatRwf(grandFarmerNet)}`, leftMargin + 8, rowY + 28);

    doc.fillColor(COLORS.muted).font('Helvetica-Oblique').fontSize(6.5)
      .text("Icyitonderwa cy'Ubunyangamugayo: Imibare y'abacunda n'iy'aborozi yabazwe ku giti cyayo. Ibyakuwe ku borozi ntibyiyongereye ku mushahara w'umucunda. Ejoheza ni 50 RWF kuri litiro kuri buri muntu. Nta gukuba kabiri amata cyangwa amafaranga.", leftMargin + 8, rowY + 40);

    doc.y = rowY + 60;
    drawEndorsements(doc, { isLandscape: true });
    drawPageNumbers(doc);
    doc.end();
    return promise;
  },

  // 1. Individual Collector Payroll Statement
  async renderIndividualCollectorPayroll({ org, period, collector, milkEntries = [], deductions = [] }) {
    const { doc, promise } = createDoc({ landscape: false });
    drawHeader(doc, {
      title: 'IFISHI Y\'UBWISHYU BW\'UMUCUNDA',
      subtitle: 'INDIVIDUAL COLLECTOR PAYROLL STATEMENT',
      org,
      period: formatPeriodString(period),
    });

    // Collector Profile Box
    const leftMargin = 30;
    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - 60;

    const colName = collector.collectorName || collector.name || 'Umucunda';
    const colCode = collector.collectorCode || 'COL';
    const colId = collector.nationalId || collector.national_id || '—';
    const colBank = collector.bankName || collector.bank_name || '—';
    const colAcc = collector.accountNumber || collector.account_number || collector.bank_account_number || '—';

    doc.rect(leftMargin, doc.y, contentWidth, 54).fillColor(COLORS.bluePale).fill();
    doc.rect(leftMargin, doc.y, contentWidth, 54).strokeColor(COLORS.border).stroke();

    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(10)
      .text(`${colName} (${colCode})`, leftMargin + 10, doc.y + 8);
    doc.fillColor(COLORS.ink).font('Helvetica').fontSize(8);
    doc.text(`Indangamuntu: ${colId}  |  Tel: ${collector.phone || '—'}  |  Aho akorera: ${collector.location || '—'}`, leftMargin + 10, doc.y + 4);
    doc.text(`Banki: ${colBank}  |  Konti (Account): ${colAcc}`, leftMargin + 10, doc.y + 4);
    doc.moveDown(1.5);

    // Summary KPIs
    const kpiY = doc.y;
    const kpiWidth = (contentWidth - 32) / 5;
    const ejohezaVal = collector.ejohezaAmount !== undefined ? collector.ejohezaAmount : (collector.totalLiters ? Number(collector.totalLiters) * 50 : 0);
    const otherDedVal = collector.otherDeductionsAmount !== undefined ? collector.otherDeductionsAmount : Math.max(0, Number(collector.deductionsAmount || 0) - ejohezaVal);
    const kpis = [
      { label: 'AMATA MEZA (LITERS)', val: formatLiters(collector.totalLiters) },
      { label: 'AGACIRO MBISI (GROSS)', val: formatRwf(collector.grossAmount) },
      { label: 'EJOHEZA (50 RWF/L)', val: formatRwf(ejohezaVal) },
      { label: 'IBINDI BYAKUWEHO', val: formatRwf(otherDedVal) },
      { label: 'AYISHYURWA (NET)', val: formatRwf(collector.netAmount) },
    ];
    kpis.forEach((kpi, idx) => {
      const x = leftMargin + idx * (kpiWidth + 8);
      doc.rect(x, kpiY, kpiWidth, 38).fillColor(idx === 4 ? COLORS.blueDark : idx === 2 ? COLORS.bluePale : COLORS.altRow).fill();
      doc.rect(x, kpiY, kpiWidth, 38).strokeColor(COLORS.border).stroke();
      doc.fillColor(idx === 4 ? COLORS.white : COLORS.muted).font('Helvetica-Bold').fontSize(6)
        .text(kpi.label, x + 4, kpiY + 6, { width: kpiWidth - 8 });
      doc.fillColor(idx === 4 ? COLORS.white : COLORS.ink).font('Helvetica-Bold').fontSize(9)
        .text(kpi.val, x + 4, kpiY + 20, { width: kpiWidth - 8 });
    });
    doc.y = kpiY + 48;

    // Daily Deliveries Table
    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(9).text('IBIKORWA BYA BURI MUNSI (DAILY MILK DELIVERIES)');
    doc.moveDown(0.3);

    const tableY = doc.y;
    const cols = [
      { title: 'Itariki (Date)', width: 85, align: 'left' },
      { title: 'Igitondo (Morn)', width: 65, align: 'right' },
      { title: 'Umugoroba (Eve)', width: 65, align: 'right' },
      { title: 'Yose hamwe (L)', width: 75, align: 'right' },
      { title: 'Igiciro (Rate)', width: 75, align: 'right' },
      { title: 'Amafaranga (Gross)', width: 85, align: 'right' },
      { title: 'Imiterere (Status)', width: 85, align: 'center' },
    ];

    // Table Header
    doc.rect(leftMargin, tableY, contentWidth, 18).fillColor(COLORS.bluePale).fill();
    let cx = leftMargin + 6;
    cols.forEach((col) => {
      doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(7)
        .text(col.title, cx, tableY + 5, { width: col.width - 6, align: col.align });
      cx += col.width;
    });

    let rowY = tableY + 18;
    milkEntries.forEach((entry, idx) => {
      if (rowY > doc.page.height - 110) {
        doc.addPage();
        rowY = 30;
      }
      if (idx % 2 === 1) doc.rect(leftMargin, rowY, contentWidth, 16).fillColor(COLORS.altRow).fill();
      let x = leftMargin + 6;
      doc.fillColor(COLORS.ink).font('Helvetica').fontSize(7.5);
      doc.text(entry.recordDate, x, rowY + 4, { width: cols[0].width - 6, align: cols[0].align });
      x += cols[0].width;
      doc.text(formatLiters(entry.morningLiters), x, rowY + 4, { width: cols[1].width - 6, align: cols[1].align });
      x += cols[1].width;
      doc.text(formatLiters(entry.eveningLiters), x, rowY + 4, { width: cols[2].width - 6, align: cols[2].align });
      x += cols[2].width;
      doc.font('Helvetica-Bold').text(formatLiters(entry.totalLiters), x, rowY + 4, { width: cols[3].width - 6, align: cols[3].align });
      x += cols[3].width;
      doc.font('Helvetica').text(formatRwf(entry.pricePerLiter), x, rowY + 4, { width: cols[4].width - 6, align: cols[4].align });
      x += cols[4].width;
      doc.font('Helvetica-Bold').text(formatRwf(entry.grossAmount), x, rowY + 4, { width: cols[5].width - 6, align: cols[5].align });
      x += cols[5].width;
      doc.font('Helvetica').text(entry.status === 'valid' ? 'Yemejwe' : entry.status, x, rowY + 4, { width: cols[6].width - 6, align: cols[6].align });
      rowY += 16;
    });

    doc.y = rowY + 12;
    drawEndorsements(doc, { isLandscape: false });
    drawPageNumbers(doc);
    doc.end();
    return promise;
  },

  // 2. Consolidated Collector Payroll
  async renderConsolidatedCollectorPayroll({ org, period, collectors = [] }) {
    const { doc, promise } = createDoc({ landscape: true });
    drawHeader(doc, {
      title: 'PAYROLL Y\'ABACUNDA BOSE HAMWE',
      subtitle: 'CONSOLIDATED COLLECTOR PAYROLL ROSTER',
      org,
      period: formatPeriodString(period),
      isLandscape: true,
    });

    const leftMargin = 30;
    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - 60;

    const cols = [
      { title: 'No', width: 24, align: 'center' },
      { title: 'Code', width: 44, align: 'left' },
      { title: 'Umucunda (Collector)', width: 110, align: 'left' },
      { title: 'Telefoni', width: 66, align: 'left' },
      { title: 'Banki', width: 55, align: 'left' },
      { title: 'Konti (Account)', width: 75, align: 'left' },
      { title: 'Litiro (L)', width: 54, align: 'right' },
      { title: 'Igiciro', width: 45, align: 'right' },
      { title: 'Mbisi (Gross)', width: 65, align: 'right' },
      { title: 'Ejoheza (50 RWF/L)', width: 68, align: 'right' },
      { title: 'Ibindi', width: 58, align: 'right' },
      { title: 'Ayishyurwa', width: 68, align: 'right' },
      { title: 'Umukono', width: 50, align: 'center' },
    ];

    let rowY = doc.y + 4;
    doc.rect(leftMargin, rowY, contentWidth, 18).fillColor(COLORS.bluePale).fill();
    let cx = leftMargin + 4;
    cols.forEach((col) => {
      doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(6.5)
        .text(col.title, cx, rowY + 5, { width: col.width - 4, align: col.align });
      cx += col.width;
    });
    rowY += 18;

    collectors.forEach((col, idx) => {
      if (rowY > doc.page.height - 110) {
        doc.addPage();
        rowY = 30;
      }
      if (idx % 2 === 1) doc.rect(leftMargin, rowY, contentWidth, 16).fillColor(COLORS.altRow).fill();
      const ejoheza = col.ejohezaAmount !== undefined ? col.ejohezaAmount : (col.totalLiters ? Number(col.totalLiters) * 50 : 0);
      const otherDed = col.otherDeductionsAmount !== undefined ? col.otherDeductionsAmount : Math.max(0, Number(col.deductionsAmount || 0) - ejoheza);

      let x = leftMargin + 4;
      doc.fillColor(COLORS.ink).font('Helvetica').fontSize(7);
      doc.text(String(idx + 1), x, rowY + 4, { width: cols[0].width - 4, align: cols[0].align });
      x += cols[0].width;
      doc.text(col.collectorCode || '—', x, rowY + 4, { width: cols[1].width - 4, align: cols[1].align });
      x += cols[1].width;
      doc.font('Helvetica-Bold').text(col.collectorName || col.name, x, rowY + 4, { width: cols[2].width - 4, align: cols[2].align });
      x += cols[2].width;
      doc.font('Helvetica').text(col.phone || '—', x, rowY + 4, { width: cols[3].width - 4, align: cols[3].align });
      x += cols[3].width;
      doc.text(col.bankName || '—', x, rowY + 4, { width: cols[4].width - 4, align: cols[4].align });
      x += cols[4].width;
      doc.text(col.accountNumber || '—', x, rowY + 4, { width: cols[5].width - 4, align: cols[5].align });
      x += cols[5].width;
      doc.font('Helvetica-Bold').text(formatLiters(col.totalLiters), x, rowY + 4, { width: cols[6].width - 4, align: cols[6].align });
      x += cols[6].width;
      doc.font('Helvetica').text(formatRwf(col.pricePerLiter), x, rowY + 4, { width: cols[7].width - 4, align: cols[7].align });
      x += cols[7].width;
      doc.text(formatRwf(col.grossAmount), x, rowY + 4, { width: cols[8].width - 4, align: cols[8].align });
      x += cols[8].width;
      doc.text(formatRwf(ejoheza), x, rowY + 4, { width: cols[9].width - 4, align: cols[9].align });
      x += cols[9].width;
      doc.text(formatRwf(otherDed), x, rowY + 4, { width: cols[10].width - 4, align: cols[10].align });
      x += cols[10].width;
      doc.font('Helvetica-Bold').text(formatRwf(col.netAmount), x, rowY + 4, { width: cols[11].width - 4, align: cols[11].align });
      x += cols[11].width;
      doc.text('...................', x, rowY + 4, { width: cols[12].width - 4, align: cols[12].align });
      rowY += 16;
    });

    // Totals Row
    const totVolume = collectors.reduce((s, c) => s + Number(c.totalLiters || 0), 0);
    const totGross = collectors.reduce((s, c) => s + Number(c.grossAmount || 0), 0);
    const totEjoheza = collectors.reduce((s, c) => s + Number(c.ejohezaAmount !== undefined ? c.ejohezaAmount : (c.totalLiters ? Number(c.totalLiters) * 50 : 0)), 0);
    const totOther = collectors.reduce((s, c) => s + Number(c.otherDeductionsAmount !== undefined ? c.otherDeductionsAmount : Math.max(0, Number(c.deductionsAmount || 0) - (c.ejohezaAmount || 0))), 0);
    const totNet = collectors.reduce((s, c) => s + Number(c.netAmount || 0), 0);

    doc.rect(leftMargin, rowY, contentWidth, 20).fillColor(COLORS.blueDark).fill();
    let tx = leftMargin + 4;
    doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(7.5);
    const prefixWidth = cols[0].width + cols[1].width + cols[2].width + cols[3].width + cols[4].width + cols[5].width;
    doc.text('TOTAL / IGIHAMBERE', tx, rowY + 5, { width: prefixWidth - 8, align: 'right' });
    tx += prefixWidth;
    doc.text(formatLiters(totVolume), tx, rowY + 5, { width: cols[6].width - 4, align: cols[6].align });
    tx += cols[6].width + cols[7].width;
    doc.text(formatRwf(totGross), tx, rowY + 5, { width: cols[8].width - 4, align: cols[8].align });
    tx += cols[8].width;
    doc.text(formatRwf(totEjoheza), tx, rowY + 5, { width: cols[9].width - 4, align: cols[9].align });
    tx += cols[9].width;
    doc.text(formatRwf(totOther), tx, rowY + 5, { width: cols[10].width - 4, align: cols[10].align });
    tx += cols[10].width;
    doc.text(formatRwf(totNet), tx, rowY + 5, { width: cols[11].width - 4, align: cols[11].align });

    doc.y = rowY + 28;
    drawEndorsements(doc, { isLandscape: true });
    drawPageNumbers(doc);
    doc.end();
    return promise;
  },

  // 3. Optional Individual Farmer Statement
  async renderIndividualFarmerStatement({ org, period, farmer, collector, milkEntries = [], deductions = [] }) {
    const { doc, promise } = createDoc({ landscape: false });
    drawHeader(doc, {
      title: 'IFISHI Y\'UMWOROZI',
      subtitle: 'INDIVIDUAL FARMER MILK & SETTLEMENT STATEMENT',
      org,
      period: formatPeriodString(period),
    });

    const leftMargin = 30;
    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - 60;

    const farName = farmer.farmerName || farmer.name || 'Umworozi';
    const farCode = farmer.farmerCode || 'FAR';
    const farId = farmer.nationalId || farmer.national_id || '—';
    const farBank = farmer.bankName || farmer.bank_name || '—';
    const farAcc = farmer.accountNumber || farmer.account_number || farmer.bank_account_number || '—';
    const colName = collector?.collectorName || collector?.name || '—';
    const colCode = collector?.collectorCode || '—';

    doc.rect(leftMargin, doc.y, contentWidth, 54).fillColor(COLORS.bluePale).fill();
    doc.rect(leftMargin, doc.y, contentWidth, 54).strokeColor(COLORS.border).stroke();

    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(10)
      .text(`${farName} (${farCode})`, leftMargin + 10, doc.y + 8);
    doc.fillColor(COLORS.ink).font('Helvetica').fontSize(8);
    doc.text(`Umucunda ashamikiyeho (Assigned Collector): ${colName} (${colCode})`, leftMargin + 10, doc.y + 4);
    doc.text(`Indangamuntu: ${farId}  |  Tel: ${farmer.phone || '—'}  |  Banki: ${farBank} (Konti: ${farAcc})`, leftMargin + 10, doc.y + 4);
    doc.moveDown(1.5);

    // Summary KPIs
    const kpiY = doc.y;
    const kpiWidth = (contentWidth - 32) / 5;
    const ejohezaVal = farmer.ejohezaAmount !== undefined ? farmer.ejohezaAmount : (farmer.totalLiters ? Number(farmer.totalLiters) * 50 : 0);
    const otherDedVal = farmer.otherDeductionsAmount !== undefined ? farmer.otherDeductionsAmount : Math.max(0, Number(farmer.deductionsAmount || 0) - ejohezaVal);
    const kpis = [
      { label: 'AMATA MEZA (LITERS)', val: formatLiters(farmer.totalLiters) },
      { label: 'AGACIRO MBISI (GROSS)', val: formatRwf(farmer.grossAmount) },
      { label: 'EJOHEZA (50 RWF/L)', val: formatRwf(ejohezaVal) },
      { label: 'IBINDI BYAKUWEHO', val: formatRwf(otherDedVal) },
      { label: 'AYISHYURWA (NET)', val: formatRwf(farmer.netAmount) },
    ];
    kpis.forEach((kpi, idx) => {
      const x = leftMargin + idx * (kpiWidth + 8);
      doc.rect(x, kpiY, kpiWidth, 38).fillColor(idx === 4 ? COLORS.blueDark : idx === 2 ? COLORS.bluePale : COLORS.altRow).fill();
      doc.rect(x, kpiY, kpiWidth, 38).strokeColor(COLORS.border).stroke();
      doc.fillColor(idx === 4 ? COLORS.white : COLORS.muted).font('Helvetica-Bold').fontSize(6)
        .text(kpi.label, x + 4, kpiY + 6, { width: kpiWidth - 8 });
      doc.fillColor(idx === 4 ? COLORS.white : COLORS.ink).font('Helvetica-Bold').fontSize(9)
        .text(kpi.val, x + 4, kpiY + 20, { width: kpiWidth - 8 });
    });
    doc.y = kpiY + 48;

    // Daily entries table
    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(9).text('AMATA YA BURI MUNSI (DAILY DELIVERIES)');
    doc.moveDown(0.3);

    const cols = [
      { title: 'Itariki', width: 90, align: 'left' },
      { title: 'Igitondo (L)', width: 85, align: 'right' },
      { title: 'Umugoroba (L)', width: 85, align: 'right' },
      { title: 'Yose hamwe (L)', width: 90, align: 'right' },
      { title: 'Igiciro (Rate)', width: 85, align: 'right' },
      { title: 'Amafaranga (Gross)', width: 100, align: 'right' },
    ];

    let rowY = doc.y;
    doc.rect(leftMargin, rowY, contentWidth, 18).fillColor(COLORS.bluePale).fill();
    let cx = leftMargin + 6;
    cols.forEach((col) => {
      doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(7.5)
        .text(col.title, cx, rowY + 5, { width: col.width - 6, align: col.align });
      cx += col.width;
    });
    rowY += 18;

    milkEntries.forEach((entry, idx) => {
      if (rowY > doc.page.height - 110) {
        doc.addPage();
        rowY = 30;
      }
      if (idx % 2 === 1) doc.rect(leftMargin, rowY, contentWidth, 16).fillColor(COLORS.altRow).fill();
      let x = leftMargin + 6;
      doc.fillColor(COLORS.ink).font('Helvetica').fontSize(7.5);
      doc.text(entry.recordDate, x, rowY + 4, { width: cols[0].width - 6, align: cols[0].align });
      x += cols[0].width;
      doc.text(formatLiters(entry.morningLiters), x, rowY + 4, { width: cols[1].width - 6, align: cols[1].align });
      x += cols[1].width;
      doc.text(formatLiters(entry.eveningLiters), x, rowY + 4, { width: cols[2].width - 6, align: cols[2].align });
      x += cols[2].width;
      doc.font('Helvetica-Bold').text(formatLiters(entry.totalLiters), x, rowY + 4, { width: cols[3].width - 6, align: cols[3].align });
      x += cols[3].width;
      doc.font('Helvetica').text(formatRwf(entry.pricePerLiter), x, rowY + 4, { width: cols[4].width - 6, align: cols[4].align });
      x += cols[4].width;
      doc.font('Helvetica-Bold').text(formatRwf(entry.grossAmount), x, rowY + 4, { width: cols[5].width - 6, align: cols[5].align });
      rowY += 16;
    });

    doc.y = rowY + 12;
    drawEndorsements(doc, { isLandscape: false });
    drawPageNumbers(doc);
    doc.end();
    return promise;
  },

  // 4. Optional Collector-Grouped Farmer Statement
  async renderCollectorGroupedFarmerStatement({ org, period, collector = {}, farmers = [] }) {
    const { doc, promise } = createDoc({ landscape: true });
    const colName = (collector?.collectorName || collector?.name || 'Umucunda').toUpperCase();
    const colCode = collector?.collectorCode || 'COL';
    drawHeader(doc, {
      title: `RAPORO Y'UMUCUNDA N'ABOROZI BE: ${colName}`,
      subtitle: `COLLECTOR PERSONAL REPORT WITH GROUPED FARMERS (${colCode})`,
      org,
      period: formatPeriodString(period),
      isLandscape: true,
    });

    const leftMargin = 30;
    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - 60;

    // Collector Personal Summary Card (Landscape)
    const colY = doc.y;
    doc.rect(leftMargin, colY, contentWidth, 38).fillColor(COLORS.altRow).fill();
    doc.rect(leftMargin, colY, contentWidth, 38).strokeColor(COLORS.line).stroke();

    // Collector Profile
    doc.fillColor(COLORS.muted).font('Helvetica-Bold').fontSize(6.5)
      .text('UMUCUNDA / COLLECTOR', leftMargin + 8, colY + 6);
    doc.fillColor(COLORS.ink).font('Helvetica-Bold').fontSize(9)
      .text(`${colName} (${colCode})`, leftMargin + 8, colY + 16, { width: 170 });
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(7)
      .text(`Konti: ${collector.bankName || 'BK'} ${collector.accountNumber || '—'}  |  Tel: ${collector.phone || '—'}`, leftMargin + 8, colY + 27, { width: 180 });

    // 5 Mini KPI boxes for Collector
    const ejohezaCol = collector.ejohezaAmount !== undefined ? collector.ejohezaAmount : (collector.totalLiters ? Number(collector.totalLiters) * 50 : 0);
    const otherDedCol = collector.otherDeductionsAmount !== undefined ? collector.otherDeductionsAmount : Math.max(0, Number(collector.deductionsAmount || 0) - ejohezaCol);

    const kpiStartX = leftMargin + 200;
    const kpiBoxWidth = (contentWidth - 210) / 5;
    const colKpis = [
      { label: 'AMATA Y\'UMUCUNDA', val: formatLiters(collector.totalLiters) },
      { label: 'MBISI (GROSS)', val: formatRwf(collector.grossAmount) },
      { label: 'EJOHEZA (50 RWF/L)', val: formatRwf(ejohezaCol), isEjoheza: true },
      { label: 'IBINDI BIKURWAMO', val: formatRwf(otherDedCol) },
      { label: 'NET Y\'UMUCUNDA', val: formatRwf(collector.netAmount), isNet: true },
    ];

    colKpis.forEach((kpi, idx) => {
      const kx = kpiStartX + idx * (kpiBoxWidth + 2);
      if (kpi.isNet) {
        doc.rect(kx, colY + 2, kpiBoxWidth, 34).fillColor(COLORS.blueDark).fill();
        doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(6).text(kpi.label, kx + 3, colY + 6, { width: kpiBoxWidth - 6 });
        doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(8.5).text(kpi.val, kx + 3, colY + 18, { width: kpiBoxWidth - 6 });
      } else {
        doc.rect(kx, colY + 2, kpiBoxWidth, 34).fillColor(kpi.isEjoheza ? COLORS.bluePale : COLORS.white).fill();
        doc.rect(kx, colY + 2, kpiBoxWidth, 34).strokeColor(COLORS.border).stroke();
        doc.fillColor(kpi.isEjoheza ? COLORS.blueDark : COLORS.muted).font('Helvetica-Bold').fontSize(6).text(kpi.label, kx + 3, colY + 6, { width: kpiBoxWidth - 6 });
        doc.fillColor(kpi.isEjoheza ? COLORS.blueDark : COLORS.ink).font('Helvetica-Bold').fontSize(8.5).text(kpi.val, kx + 3, colY + 18, { width: kpiBoxWidth - 6 });
      }
    });

    doc.y = colY + 44;
    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(8.5)
      .text('ABOROZI BASHAMIKIYE KURI UYU MUCUNDA (FARMERS GROUPED UNDER THIS COLLECTOR)', leftMargin, doc.y);
    doc.moveDown(0.2);

    const cols = [
      { title: 'No', width: 24, align: 'center' },
      { title: 'Code', width: 44, align: 'left' },
      { title: 'Umworozi (Farmer)', width: 115, align: 'left' },
      { title: 'Telefoni', width: 70, align: 'left' },
      { title: 'Banki', width: 55, align: 'left' },
      { title: 'Konti (Account)', width: 75, align: 'left' },
      { title: 'Litiro (L)', width: 55, align: 'right' },
      { title: 'Mbisi (Gross)', width: 68, align: 'right' },
      { title: 'Ejoheza (50 RWF/L)', width: 72, align: 'right' },
      { title: 'Ibindi', width: 60, align: 'right' },
      { title: 'Ayishyurwa (Net)', width: 75, align: 'right' },
      { title: 'Umukono', width: 65, align: 'center' },
    ];

    let rowY = doc.y + 4;
    doc.rect(leftMargin, rowY, contentWidth, 18).fillColor(COLORS.bluePale).fill();
    let cx = leftMargin + 4;
    cols.forEach((col) => {
      doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(6.5)
        .text(col.title, cx, rowY + 5, { width: col.width - 4, align: col.align });
      cx += col.width;
    });
    rowY += 18;

    farmers.forEach((f, idx) => {
      if (rowY > doc.page.height - 110) {
        doc.addPage();
        rowY = 30;
      }
      if (idx % 2 === 1) doc.rect(leftMargin, rowY, contentWidth, 16).fillColor(COLORS.altRow).fill();
      const ejoheza = f.ejohezaAmount !== undefined ? f.ejohezaAmount : (f.totalLiters ? Number(f.totalLiters) * 50 : 0);
      const otherDed = f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, Number(f.deductionsAmount || 0) - ejoheza);

      let x = leftMargin + 4;
      doc.fillColor(COLORS.ink).font('Helvetica').fontSize(7);
      doc.text(String(idx + 1), x, rowY + 4, { width: cols[0].width - 4, align: cols[0].align });
      x += cols[0].width;
      doc.text(f.farmerCode || '—', x, rowY + 4, { width: cols[1].width - 4, align: cols[1].align });
      x += cols[1].width;
      doc.font('Helvetica-Bold').text(f.farmerName || f.name, x, rowY + 4, { width: cols[2].width - 4, align: cols[2].align });
      x += cols[2].width;
      doc.font('Helvetica').text(f.phone || '—', x, rowY + 4, { width: cols[3].width - 4, align: cols[3].align });
      x += cols[3].width;
      doc.text(f.bankName || '—', x, rowY + 4, { width: cols[4].width - 4, align: cols[4].align });
      x += cols[4].width;
      const maskedFarmerAcc = f.accountNumber ? `•••• ${String(f.accountNumber).slice(-4)}` : '—';
      doc.text(maskedFarmerAcc, x, rowY + 4, { width: cols[5].width - 4, align: cols[5].align });
      x += cols[5].width;
      doc.font('Helvetica-Bold').text(formatLiters(f.totalLiters), x, rowY + 4, { width: cols[6].width - 4, align: cols[6].align });
      x += cols[6].width;
      doc.text(formatRwf(f.grossAmount), x, rowY + 4, { width: cols[7].width - 4, align: cols[7].align });
      x += cols[7].width;
      doc.text(formatRwf(ejoheza), x, rowY + 4, { width: cols[8].width - 4, align: cols[8].align });
      x += cols[8].width;
      doc.text(formatRwf(otherDed), x, rowY + 4, { width: cols[9].width - 4, align: cols[9].align });
      x += cols[9].width;
      doc.font('Helvetica-Bold').text(formatRwf(f.netAmount), x, rowY + 4, { width: cols[10].width - 4, align: cols[10].align });
      x += cols[10].width;
      doc.text('...................', x, rowY + 4, { width: cols[11].width - 4, align: cols[11].align });
      rowY += 16;
    });

    const totLiters = farmers.reduce((s, f) => s + Number(f.totalLiters || 0), 0);
    const totGross = farmers.reduce((s, f) => s + Number(f.grossAmount || 0), 0);
    const totEjoheza = farmers.reduce((s, f) => s + Number(f.ejohezaAmount !== undefined ? f.ejohezaAmount : (f.totalLiters ? Number(f.totalLiters) * 50 : 0)), 0);
    const totOther = farmers.reduce((s, f) => s + Number(f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, Number(f.deductionsAmount || 0) - (f.ejohezaAmount || 0))), 0);
    const totNet = farmers.reduce((s, f) => s + Number(f.netAmount || 0), 0);

    doc.rect(leftMargin, rowY, contentWidth, 20).fillColor(COLORS.blueDark).fill();
    let tx = leftMargin + 4;
    doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(7.5);
    const prefixWidth = cols[0].width + cols[1].width + cols[2].width + cols[3].width + cols[4].width + cols[5].width;
    doc.text('TOTAL / IGIHAMBERE', tx, rowY + 5, { width: prefixWidth - 8, align: 'right' });
    tx += prefixWidth;
    doc.text(formatLiters(totLiters), tx, rowY + 5, { width: cols[6].width - 4, align: cols[6].align });
    tx += cols[6].width;
    doc.text(formatRwf(totGross), tx, rowY + 5, { width: cols[7].width - 4, align: cols[7].align });
    tx += cols[7].width;
    doc.text(formatRwf(totEjoheza), tx, rowY + 5, { width: cols[8].width - 4, align: cols[8].align });
    tx += cols[8].width;
    doc.text(formatRwf(totOther), tx, rowY + 5, { width: cols[9].width - 4, align: cols[9].align });
    tx += cols[9].width;
    doc.text(formatRwf(totNet), tx, rowY + 5, { width: cols[10].width - 4, align: cols[10].align });

    doc.y = rowY + 28;
    drawEndorsements(doc, { isLandscape: true });
    drawPageNumbers(doc);
    doc.end();
    return promise;
  },

  // 5. Optional Consolidated Farmer Distribution Statement (Document 4)
  async renderConsolidatedFarmerDistribution({ org, period, farmers = [] }) {
    const { doc, promise } = createDoc({ landscape: true });
    drawHeader(doc, {
      title: 'URUTONDE RW\'IYISHYURWA RY\'ABOROZI',
      subtitle: 'FARMER PAYMENT DISTRIBUTION REGISTER (BENEFICIARY DISTRIBUTION SCHEDULE)',
      org,
      period: formatPeriodString(period),
      isLandscape: true,
    });

    const leftMargin = 20;
    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - 40;
    const formatDistributionRwf = (value) => `${formatRegisterRwf(value)} RWF`;
    const formatDistributionLiters = (value) => `${formatRegisterLiters(value)} L`;

    const cols = [
      { title: 'No', width: 22, align: 'center' },
      { title: 'Kode', width: 50, align: 'left' },
      { title: 'Amazina y\'Umworozi', width: 110, align: 'left' },
      { title: 'Umucunda', width: 70, align: 'left' },
      { title: 'Telefoni', width: 58, align: 'left' },
      { title: 'Banki / Konti', width: 85, align: 'left' },
      { title: 'Litiro', width: 44, align: 'right' },
      { title: 'Mbisi', width: 58, align: 'right' },
      { title: 'Ejoheza (50 RWF/L)', width: 66, align: 'right' },
      { title: 'Ibindi Bikurwamo', width: 60, align: 'right' },
      { title: 'Ayishyurwa', width: 62, align: 'right' },
      { title: 'Yishyuwe', width: 45, align: 'right' },
      { title: 'Asigaye', width: 52, align: 'right' },
    ];

    let rowY = doc.y + 4;
    doc.rect(leftMargin, rowY, contentWidth, 18).fillColor(COLORS.bluePale).fill();
    let cx = leftMargin + 4;
    cols.forEach((col) => {
      doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(6.5)
        .text(col.title, cx, rowY + 5, { width: col.width - 4, align: col.align });
      cx += col.width;
    });
    rowY += 18;

    farmers.forEach((f, idx) => {
      if (rowY > doc.page.height - 110) {
        doc.addPage();
        rowY = 30;
      }
      if (idx % 2 === 1) doc.rect(leftMargin, rowY, contentWidth, 16).fillColor(COLORS.altRow).fill();
      const ejoheza = f.ejohezaAmount !== undefined ? f.ejohezaAmount : (f.totalLiters ? Number(f.totalLiters) * 50 : 0);
      const otherDeductions = f.otherDeductionsAmount !== undefined
        ? f.otherDeductionsAmount
        : Math.max(0, Number(f.deductionsAmount || 0) - Number(ejoheza));

      let x = leftMargin + 4;
      doc.fillColor(COLORS.ink).font('Helvetica').fontSize(7);
      doc.text(String(idx + 1), x, rowY + 4, { width: cols[0].width - 4, align: cols[0].align });
      x += cols[0].width;
      doc.text(f.farmerCode || '—', x, rowY + 4, { width: cols[1].width - 4, align: cols[1].align });
      x += cols[1].width;
      doc.font('Helvetica-Bold').text(f.farmerName || f.name, x, rowY + 4, { width: cols[2].width - 4, align: cols[2].align });
      x += cols[2].width;
      doc.font('Helvetica').text(f.collectorName || '—', x, rowY + 4, { width: cols[3].width - 4, align: cols[3].align });
      x += cols[3].width;
      doc.text(f.phone || '—', x, rowY + 4, { width: cols[4].width - 4, align: cols[4].align });
      x += cols[4].width;
      const maskedAcc = f.accountNumber ? `(•••• ${String(f.accountNumber).slice(-4)})` : '';
      doc.text(`${f.bankName || '—'} ${maskedAcc}`.trim(), x, rowY + 4, { width: cols[5].width - 4, align: cols[5].align });
      x += cols[5].width;
      doc.font('Helvetica-Bold').text(formatDistributionLiters(f.totalLiters), x, rowY + 4, { width: cols[6].width - 4, align: cols[6].align });
      x += cols[6].width;
      doc.text(formatDistributionRwf(f.grossAmount), x, rowY + 4, { width: cols[7].width - 4, align: cols[7].align });
      x += cols[7].width;
      doc.text(formatDistributionRwf(ejoheza), x, rowY + 4, { width: cols[8].width - 4, align: cols[8].align });
      x += cols[8].width;
      doc.text(formatDistributionRwf(otherDeductions), x, rowY + 4, { width: cols[9].width - 4, align: cols[9].align });
      x += cols[9].width;
      doc.text(formatDistributionRwf(f.netAmount), x, rowY + 4, { width: cols[10].width - 4, align: cols[10].align });
      x += cols[10].width;
      doc.text(formatDistributionRwf(f.amountPaid || 0), x, rowY + 4, { width: cols[11].width - 4, align: cols[11].align });
      x += cols[11].width;
      doc.font('Helvetica-Bold').text(formatDistributionRwf(f.remainingBalance || f.outstandingAmount || f.netAmount), x, rowY + 4, { width: cols[12].width - 4, align: cols[12].align });
      rowY += 16;
    });

    const totLiters = farmers.reduce((s, f) => s + Number(f.totalLiters || 0), 0);
    const totGross = farmers.reduce((s, f) => s + Number(f.grossAmount || 0), 0);
    const totEjoheza = farmers.reduce((s, f) => s + Number(f.ejohezaAmount !== undefined ? f.ejohezaAmount : (f.totalLiters ? Number(f.totalLiters) * 50 : 0)), 0);
    const totOtherDeductions = farmers.reduce((sum, farmer) => {
      const ejoheza = farmer.ejohezaAmount !== undefined
        ? Number(farmer.ejohezaAmount)
        : Number(farmer.totalLiters || 0) * 50;
      const other = farmer.otherDeductionsAmount !== undefined
        ? Number(farmer.otherDeductionsAmount)
        : Math.max(0, Number(farmer.deductionsAmount || 0) - ejoheza);
      return sum + other;
    }, 0);
    const totPayable = farmers.reduce((s, f) => s + Number(f.netAmount || 0), 0);
    const totPaid = farmers.reduce((s, f) => s + Number(f.amountPaid || 0), 0);
    const totOutstanding = farmers.reduce((s, f) => s + Number(f.remainingBalance || f.outstandingAmount || f.netAmount || 0), 0);

    doc.rect(leftMargin, rowY, contentWidth, 20).fillColor(COLORS.blueDark).fill();
    let tx = leftMargin + 4;
    doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(7.5);
    const prefixWidth = cols.slice(0, 6).reduce((sum, col) => sum + col.width, 0);
    doc.text('TOTAL / IGIHAMBERE', tx, rowY + 5, { width: prefixWidth - 8, align: 'right' });
    tx += prefixWidth;
    doc.text(formatDistributionLiters(totLiters), tx, rowY + 5, { width: cols[6].width - 4, align: cols[6].align });
    tx += cols[6].width;
    doc.text(formatDistributionRwf(totGross), tx, rowY + 5, { width: cols[7].width - 4, align: cols[7].align });
    tx += cols[7].width;
    doc.text(formatDistributionRwf(totEjoheza), tx, rowY + 5, { width: cols[8].width - 4, align: cols[8].align });
    tx += cols[8].width;
    doc.text(formatDistributionRwf(totOtherDeductions), tx, rowY + 5, { width: cols[9].width - 4, align: cols[9].align });
    tx += cols[9].width;
    doc.text(formatDistributionRwf(totPayable), tx, rowY + 5, { width: cols[10].width - 4, align: cols[10].align });
    tx += cols[10].width;
    doc.text(formatDistributionRwf(totPaid), tx, rowY + 5, { width: cols[11].width - 4, align: cols[11].align });
    tx += cols[11].width;
    doc.text(formatDistributionRwf(totOutstanding), tx, rowY + 5, { width: cols[12].width - 4, align: cols[12].align });

    doc.y = rowY + 28;
    drawEndorsements(doc, { isLandscape: true });
    drawPageNumbers(doc);
    doc.end();
    return promise;
  },

  // 6. MCC 15-Day Accounting Report
  async render15DayAccountingReport({ org, period, summary }) {
    const { doc, promise } = createDoc({ landscape: true });
    const periodSubtitle = typeof period === 'object' && period?.periodType === 'first-half'
      ? '1–15'
      : typeof period === 'object' && period?.periodType === 'second-half'
        ? '16–Mpera'
        : 'Ukwezi';
    drawHeader(doc, {
      title: 'RAPORO Y\'UKWEZI Y\'IMINSI 15 (MCC)',
      subtitle: `MCC 15-DAY COOPERATIVE ACCOUNTING REPORT (${periodSubtitle})`,
      org,
      period: formatPeriodString(period),
      isLandscape: true,
    });

    const leftMargin = 30;
    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - 60;

    // Overview KPIs
    const kpiY = doc.y + 4;
    const kpiWidth = (contentWidth - 40) / 5;
    const totEjohezaVal = summary.totalEjoheza !== undefined ? summary.totalEjoheza : (summary.totalVolume ? Number(summary.totalVolume) * 50 : 0);
    const kpis = [
      { label: 'INGANO Y\'AMATA (LITERS)', val: formatLiters(summary.totalVolume) },
      { label: 'AGACIRO MBISI (GROSS)', val: formatRwf(summary.totalGross) },
      { label: 'EJOHEZA (50 RWF/L)', val: formatRwf(totEjohezaVal) },
      { label: 'IBYAKUWEHO BYOSE', val: formatRwf(summary.totalDeductions) },
      { label: 'AYISHYURWA / NET', val: formatRwf(summary.totalNet) },
    ];
    kpis.forEach((kpi, idx) => {
      const x = leftMargin + idx * (kpiWidth + 10);
      doc.rect(x, kpiY, kpiWidth, 40).fillColor(idx === 4 ? COLORS.blueDark : idx === 2 ? COLORS.bluePale : COLORS.altRow).fill();
      doc.rect(x, kpiY, kpiWidth, 40).strokeColor(COLORS.border).stroke();
      doc.fillColor(idx === 4 ? COLORS.white : COLORS.muted).font('Helvetica-Bold').fontSize(6.5)
        .text(kpi.label, x + 5, kpiY + 6, { width: kpiWidth - 10 });
      doc.fillColor(idx === 4 ? COLORS.white : COLORS.blueDark).font('Helvetica-Bold').fontSize(10)
        .text(kpi.val, x + 5, kpiY + 22, { width: kpiWidth - 10 });
    });

    doc.y = kpiY + 52;
    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(9)
      .text('IMBONERAHAMWE Y\'UBWISHYU BW\'ABACUNDA (COLLECTOR PAYROLL BREAKDOWN)');
    doc.moveDown(0.3);

    const cols = [
      { title: 'No', width: 24, align: 'center' },
      { title: 'Code', width: 44, align: 'left' },
      { title: 'Umucunda (Collector)', width: 115, align: 'left' },
      { title: 'Banki / Konti', width: 115, align: 'left' },
      { title: 'Litiro (L)', width: 55, align: 'right' },
      { title: 'Igiciro', width: 45, align: 'right' },
      { title: 'Mbisi (Gross)', width: 68, align: 'right' },
      { title: 'Ejoheza (50 RWF/L)', width: 72, align: 'right' },
      { title: 'Ibindi', width: 58, align: 'right' },
      { title: 'Ayishyurwa', width: 72, align: 'right' },
      { title: 'Imiterere', width: 58, align: 'center' },
    ];

    let rowY = doc.y;
    doc.rect(leftMargin, rowY, contentWidth, 18).fillColor(COLORS.bluePale).fill();
    let cx = leftMargin + 4;
    cols.forEach((col) => {
      doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(6.5)
        .text(col.title, cx, rowY + 5, { width: col.width - 4, align: col.align });
      cx += col.width;
    });
    rowY += 18;

    summary.collectors.forEach((col, idx) => {
      if (rowY > doc.page.height - 110) {
        doc.addPage();
        rowY = 30;
      }
      if (idx % 2 === 1) doc.rect(leftMargin, rowY, contentWidth, 16).fillColor(COLORS.altRow).fill();
      const ejoheza = col.ejohezaAmount !== undefined ? col.ejohezaAmount : (col.totalLiters ? Number(col.totalLiters) * 50 : 0);
      const otherDed = col.otherDeductionsAmount !== undefined ? col.otherDeductionsAmount : Math.max(0, Number(col.deductionsAmount || 0) - ejoheza);

      let x = leftMargin + 4;
      doc.fillColor(COLORS.ink).font('Helvetica').fontSize(7);
      doc.text(String(idx + 1), x, rowY + 4, { width: cols[0].width - 4, align: cols[0].align });
      x += cols[0].width;
      doc.text(col.collectorCode || '—', x, rowY + 4, { width: cols[1].width - 4, align: cols[1].align });
      x += cols[1].width;
      doc.font('Helvetica-Bold').text(col.collectorName || col.name, x, rowY + 4, { width: cols[2].width - 4, align: cols[2].align });
      x += cols[2].width;
      doc.font('Helvetica').text(`${col.bankName || '—'} / ${col.accountNumber || '—'}`, x, rowY + 4, { width: cols[3].width - 4, align: cols[3].align });
      x += cols[3].width;
      doc.font('Helvetica-Bold').text(formatLiters(col.totalLiters), x, rowY + 4, { width: cols[4].width - 4, align: cols[4].align });
      x += cols[4].width;
      doc.font('Helvetica').text(formatRwf(col.pricePerLiter), x, rowY + 4, { width: cols[5].width - 4, align: cols[5].align });
      x += cols[5].width;
      doc.text(formatRwf(col.grossAmount), x, rowY + 4, { width: cols[6].width - 4, align: cols[6].align });
      x += cols[6].width;
      doc.text(formatRwf(ejoheza), x, rowY + 4, { width: cols[7].width - 4, align: cols[7].align });
      x += cols[7].width;
      doc.text(formatRwf(otherDed), x, rowY + 4, { width: cols[8].width - 4, align: cols[8].align });
      x += cols[8].width;
      doc.font('Helvetica-Bold').text(formatRwf(col.netAmount), x, rowY + 4, { width: cols[9].width - 4, align: cols[9].align });
      x += cols[9].width;
      doc.text(col.paymentStatus || 'Approved', x, rowY + 4, { width: cols[10].width - 4, align: cols[10].align });
      rowY += 16;
    });

    // Totals Row
    const totVolume = summary.collectors.reduce((s, c) => s + Number(c.totalLiters || 0), 0);
    const totGross = summary.collectors.reduce((s, c) => s + Number(c.grossAmount || 0), 0);
    const totEjoheza = summary.collectors.reduce((s, c) => s + Number(c.ejohezaAmount !== undefined ? c.ejohezaAmount : (c.totalLiters ? Number(c.totalLiters) * 50 : 0)), 0);
    const totOther = summary.collectors.reduce((s, c) => s + Number(c.otherDeductionsAmount !== undefined ? c.otherDeductionsAmount : Math.max(0, Number(c.deductionsAmount || 0) - (c.ejohezaAmount || 0))), 0);
    const totNet = summary.collectors.reduce((s, c) => s + Number(c.netAmount || 0), 0);

    doc.rect(leftMargin, rowY, contentWidth, 20).fillColor(COLORS.blueDark).fill();
    let tx = leftMargin + 4;
    doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(7.5);
    const prefixWidth = cols[0].width + cols[1].width + cols[2].width + cols[3].width;
    doc.text('TOTAL / IGIHAMBERE', tx, rowY + 5, { width: prefixWidth - 8, align: 'right' });
    tx += prefixWidth;
    doc.text(formatLiters(totVolume), tx, rowY + 5, { width: cols[4].width - 4, align: cols[4].align });
    tx += cols[4].width + cols[5].width;
    doc.text(formatRwf(totGross), tx, rowY + 5, { width: cols[6].width - 4, align: cols[6].align });
    tx += cols[6].width;
    doc.text(formatRwf(totEjoheza), tx, rowY + 5, { width: cols[7].width - 4, align: cols[7].align });
    tx += cols[7].width;
    doc.text(formatRwf(totOther), tx, rowY + 5, { width: cols[8].width - 4, align: cols[8].align });
    tx += cols[8].width;
    doc.text(formatRwf(totNet), tx, rowY + 5, { width: cols[9].width - 4, align: cols[9].align });

    doc.y = rowY + 28;
    if (summary.settings?.accountingMode === 'MODE_B' || summary.accountingMode === 'MODE_B') {
      drawModeBFarmerAccountingSection(doc, {
        org,
        period,
        farmers: summary.farmers || [],
        finalized: Boolean(summary.farmerRegistersFinalized),
        title: 'FARMER PERIOD ACCOUNTING — SEPARATE FROM COLLECTOR PAYROLL',
      });
    }
    drawEndorsements(doc, { isLandscape: true });
    drawPageNumbers(doc);
    doc.end();
    return promise;
  },

  // 7. MCC Monthly Accounting Report
  async renderMonthlyAccountingReport({ org, year, month, monthly }) {
    const { doc, promise } = createDoc({ landscape: true });
    drawHeader(doc, {
      title: 'RAPORO N\'IBARURAMARI RUSANGE RY\'UKWEZI KWOSE',
      subtitle: `MCC FULL MONTHLY CONSOLIDATED ACCOUNTING REPORT (${year}-${String(month).padStart(2, '0')})`,
      org,
      period: `Ukwezi kwa ${month}/${year}`,
      isLandscape: true,
    });

    const leftMargin = 30;
    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - 60;

    // Monthly KPIs
    const kpiY = doc.y + 4;
    const kpiWidth = (contentWidth - 36) / 5;
    const totEjohezaVal = monthly.totalEjoheza !== undefined ? monthly.totalEjoheza : (monthly.totalVolume ? Number(monthly.totalVolume) * 50 : 0);
    const kpis = [
      { label: 'LITIRO ZO KWEZI (TOTAL MILK)', val: formatLiters(monthly.totalVolume) },
      { label: 'AGACIRO MBISI (GROSS)', val: formatRwf(monthly.totalGross) },
      { label: 'EJOHEZA (50 RWF/L)', val: formatRwf(totEjohezaVal) },
      { label: 'IBYAKUWEHO (DEDUCTIONS)', val: formatRwf(monthly.totalDeductions) },
      { label: 'AYISHYURWA (NET)', val: formatRwf(monthly.totalNet) },
    ];
    kpis.forEach((kpi, idx) => {
      const x = leftMargin + idx * (kpiWidth + 9);
      doc.rect(x, kpiY, kpiWidth, 40).fillColor(idx === 4 ? COLORS.blueDark : idx === 2 ? COLORS.bluePale : COLORS.altRow).fill();
      doc.rect(x, kpiY, kpiWidth, 40).strokeColor(COLORS.border).stroke();
      doc.fillColor(idx === 4 ? COLORS.white : COLORS.muted).font('Helvetica-Bold').fontSize(6.5)
        .text(kpi.label, x + 5, kpiY + 6, { width: kpiWidth - 10 });
      doc.fillColor(idx === 4 ? COLORS.white : COLORS.blueDark).font('Helvetica-Bold').fontSize(10)
        .text(kpi.val, x + 5, kpiY + 22, { width: kpiWidth - 10 });
    });

    doc.y = kpiY + 52;
    if (monthly.accountingMode === 'MODE_B' || monthly.settings?.accountingMode === 'MODE_B') {
      const status = monthly.farmerRegisterPeriods || {};
      const statusY = doc.y;
      doc.rect(leftMargin, statusY, contentWidth, 28).fillColor(COLORS.bluePale).fill();
      doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(7.5)
        .text(`FARMER REGISTERS — PERIOD 1: ${status.firstHalfFinalized ? 'FINALIZED' : 'NOT FINALIZED'} · PERIOD 2: ${status.secondHalfFinalized ? 'FINALIZED' : 'NOT FINALIZED'}`, leftMargin + 8, statusY + 6, { width: contentWidth - 16 });
      doc.fillColor(COLORS.muted).font('Helvetica').fontSize(6.5)
        .text('Farmer totals include finalized MCC register snapshots only.', leftMargin + 8, statusY + 17, { width: contentWidth - 16 });
      doc.y = statusY + 36;
    }
    doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(9)
      .text('UBWISHYU BW\'ABACUNDA MU KWEZI KWOSE (MONTHLY CONSOLIDATED COLLECTOR PAYROLL)');
    doc.moveDown(0.3);

    const cols = [
      { title: 'No', width: 22, align: 'center' },
      { title: 'Code', width: 42, align: 'left' },
      { title: 'Umucunda (Collector)', width: 110, align: 'left' },
      { title: 'Banki / Konti', width: 110, align: 'left' },
      { title: 'Igihe 1 (L)', width: 50, align: 'right' },
      { title: 'Igihe 2 (L)', width: 50, align: 'right' },
      { title: 'Litiro Zose', width: 55, align: 'right' },
      { title: 'Mbisi', width: 65, align: 'right' },
      { title: 'Ejoheza (50 RWF/L)', width: 68, align: 'right' },
      { title: 'Ibindi', width: 55, align: 'right' },
      { title: 'Ayishyurwa', width: 68, align: 'right' },
      { title: 'Hasigaye', width: 60, align: 'right' },
    ];

    let rowY = doc.y;
    doc.rect(leftMargin, rowY, contentWidth, 18).fillColor(COLORS.bluePale).fill();
    let cx = leftMargin + 4;
    cols.forEach((col) => {
      doc.fillColor(COLORS.blueDark).font('Helvetica-Bold').fontSize(6.5)
        .text(col.title, cx, rowY + 5, { width: col.width - 4, align: col.align });
      cx += col.width;
    });
    rowY += 18;

    monthly.collectors.forEach((col, idx) => {
      if (rowY > doc.page.height - 110) {
        doc.addPage();
        rowY = 30;
      }
      if (idx % 2 === 1) doc.rect(leftMargin, rowY, contentWidth, 16).fillColor(COLORS.altRow).fill();
      const ejoheza = col.ejohezaAmount !== undefined ? col.ejohezaAmount : (col.totalLiters ? Number(col.totalLiters) * 50 : 0);
      const otherDed = col.otherDeductionsAmount !== undefined ? col.otherDeductionsAmount : Math.max(0, Number(col.deductionsAmount || 0) - ejoheza);

      let x = leftMargin + 4;
      doc.fillColor(COLORS.ink).font('Helvetica').fontSize(7);
      doc.text(String(idx + 1), x, rowY + 4, { width: cols[0].width - 4, align: cols[0].align });
      x += cols[0].width;
      doc.text(col.collectorCode || '—', x, rowY + 4, { width: cols[1].width - 4, align: cols[1].align });
      x += cols[1].width;
      doc.font('Helvetica-Bold').text(col.collectorName || col.name, x, rowY + 4, { width: cols[2].width - 4, align: cols[2].align });
      x += cols[2].width;
      doc.font('Helvetica').text(`${col.bankName || '—'} / ${col.accountNumber || '—'}`, x, rowY + 4, { width: cols[3].width - 4, align: cols[3].align });
      x += cols[3].width;
      doc.text(formatLiters(col.period1Liters), x, rowY + 4, { width: cols[4].width - 4, align: cols[4].align });
      x += cols[4].width;
      doc.text(formatLiters(col.period2Liters), x, rowY + 4, { width: cols[5].width - 4, align: cols[5].align });
      x += cols[5].width;
      doc.font('Helvetica-Bold').text(formatLiters(col.totalLiters), x, rowY + 4, { width: cols[6].width - 4, align: cols[6].align });
      x += cols[6].width;
      doc.text(formatRwf(col.grossAmount), x, rowY + 4, { width: cols[7].width - 4, align: cols[7].align });
      x += cols[7].width;
      doc.text(formatRwf(ejoheza), x, rowY + 4, { width: cols[8].width - 4, align: cols[8].align });
      x += cols[8].width;
      doc.text(formatRwf(otherDed), x, rowY + 4, { width: cols[9].width - 4, align: cols[9].align });
      x += cols[9].width;
      doc.font('Helvetica-Bold').text(formatRwf(col.netAmount), x, rowY + 4, { width: cols[10].width - 4, align: cols[10].align });
      x += cols[10].width;
      doc.font('Helvetica-Bold').text(formatRwf(col.remainingBalance), x, rowY + 4, { width: cols[11].width - 4, align: cols[11].align });
      rowY += 16;
    });

    // Totals Row
    const totVolume = monthly.collectors.reduce((s, c) => s + Number(c.totalLiters || 0), 0);
    const totGross = monthly.collectors.reduce((s, c) => s + Number(c.grossAmount || 0), 0);
    const totEjoheza = monthly.collectors.reduce((s, c) => s + Number(c.ejohezaAmount !== undefined ? c.ejohezaAmount : (c.totalLiters ? Number(c.totalLiters) * 50 : 0)), 0);
    const totOther = monthly.collectors.reduce((s, c) => s + Number(c.otherDeductionsAmount !== undefined ? c.otherDeductionsAmount : Math.max(0, Number(c.deductionsAmount || 0) - (c.ejohezaAmount || 0))), 0);
    const totNet = monthly.collectors.reduce((s, c) => s + Number(c.netAmount || 0), 0);
    const totRemaining = monthly.collectors.reduce((s, c) => s + Number(c.remainingBalance || 0), 0);

    doc.rect(leftMargin, rowY, contentWidth, 20).fillColor(COLORS.blueDark).fill();
    let tx = leftMargin + 4;
    doc.fillColor(COLORS.white).font('Helvetica-Bold').fontSize(7.5);
    const prefixWidth = cols[0].width + cols[1].width + cols[2].width + cols[3].width + cols[4].width + cols[5].width;
    doc.text('TOTAL / IGIHAMBERE', tx, rowY + 5, { width: prefixWidth - 8, align: 'right' });
    tx += prefixWidth;
    doc.text(formatLiters(totVolume), tx, rowY + 5, { width: cols[6].width - 4, align: cols[6].align });
    tx += cols[6].width;
    doc.text(formatRwf(totGross), tx, rowY + 5, { width: cols[7].width - 4, align: cols[7].align });
    tx += cols[7].width;
    doc.text(formatRwf(totEjoheza), tx, rowY + 5, { width: cols[8].width - 4, align: cols[8].align });
    tx += cols[8].width;
    doc.text(formatRwf(totOther), tx, rowY + 5, { width: cols[9].width - 4, align: cols[9].align });
    tx += cols[9].width;
    doc.text(formatRwf(totNet), tx, rowY + 5, { width: cols[10].width - 4, align: cols[10].align });
    tx += cols[10].width;
    doc.text(formatRwf(totRemaining), tx, rowY + 5, { width: cols[11].width - 4, align: cols[11].align });

    doc.y = rowY + 28;
    if (monthly.accountingMode === 'MODE_B' || monthly.settings?.accountingMode === 'MODE_B') {
      const registerPeriods = monthly.farmerRegisterPeriods || {};
      drawModeBFarmerAccountingSection(doc, {
        org,
        period: `Ukwezi kwa ${month}/${year}`,
        farmers: monthly.farmers || [],
        finalized: Boolean(registerPeriods.firstHalfFinalized || registerPeriods.secondHalfFinalized),
        title: 'MONTHLY FARMER ACCOUNTING — SEPARATE FROM COLLECTOR PAYROLL',
      });
    }
    drawEndorsements(doc, { isLandscape: true });
    drawPageNumbers(doc);
    doc.end();
    return promise;
  },
};

module.exports = mccPdfService;
