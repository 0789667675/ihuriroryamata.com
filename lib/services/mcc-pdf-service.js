const PDFDocument = require('pdfkit');
const fs = require('node:fs');
const path = require('node:path');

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

function drawEndorsements(doc, { isLandscape = false } = {}) {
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
  const roles = [
    { title: 'Ibyateguwe na (Prepared By)', role: 'Umubaruramari / Accountant' },
    { title: 'Ibyasuzumwe na (Reviewed By)', role: 'Umugenzuzi / Internal Auditor' },
    { title: 'Ibyemejwe na (Approved By)', role: 'Umuyobozi w\'Ikigo / MCC Manager' },
  ];
  const colWidth = (width - 20) / 3;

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
    const footerY = pageHeight - 22;
    doc.save();
    doc.moveTo(leftMargin, footerY - 4).lineTo(pageWidth - rightMargin, footerY - 4).strokeColor(COLORS.line).stroke();
    doc.fillColor(COLORS.muted).font('Helvetica').fontSize(6.5)
      .text('IHURIRO RY\'AMATA — Official MCC Cooperative Accounting Document', leftMargin, footerY, { lineBreak: false });
    doc.text(`Ipaji ${i - range.start + 1} kuri ${range.count}`, pageWidth - rightMargin - 100, footerY, { width: 100, align: 'right', lineBreak: false });
    doc.restore();
  }
}

const mccPdfService = {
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

    const cols = [
      { title: 'No', width: 22, align: 'center' },
      { title: 'Kode', width: 55, align: 'left' },
      { title: 'Amazina y\'Umworozi', width: 120, align: 'left' },
      { title: 'Umucunda', width: 85, align: 'left' },
      { title: 'Telefoni', width: 65, align: 'left' },
      { title: 'Banki / Konti', width: 95, align: 'left' },
      { title: 'Litiro', width: 48, align: 'right' },
      { title: 'Mbisi', width: 62, align: 'right' },
      { title: 'Ejoheza (50 RWF/L)', width: 72, align: 'right' },
      { title: 'Ayishyurwa', width: 68, align: 'right' },
      { title: 'Yishyuwe', width: 52, align: 'right' },
      { title: 'Asigaye', width: 58, align: 'right' },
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
      doc.font('Helvetica-Bold').text(formatLiters(f.totalLiters), x, rowY + 4, { width: cols[6].width - 4, align: cols[6].align });
      x += cols[6].width;
      doc.text(formatRwf(f.grossAmount), x, rowY + 4, { width: cols[7].width - 4, align: cols[7].align });
      x += cols[7].width;
      doc.text(formatRwf(ejoheza), x, rowY + 4, { width: cols[8].width - 4, align: cols[8].align });
      x += cols[8].width;
      doc.text(formatRwf(f.netAmount), x, rowY + 4, { width: cols[9].width - 4, align: cols[9].align });
      x += cols[9].width;
      doc.text(formatRwf(f.amountPaid || 0), x, rowY + 4, { width: cols[10].width - 4, align: cols[10].align });
      x += cols[10].width;
      doc.font('Helvetica-Bold').text(formatRwf(f.remainingBalance || f.outstandingAmount || f.netAmount), x, rowY + 4, { width: cols[11].width - 4, align: cols[11].align });
      rowY += 16;
    });

    const totLiters = farmers.reduce((s, f) => s + Number(f.totalLiters || 0), 0);
    const totGross = farmers.reduce((s, f) => s + Number(f.grossAmount || 0), 0);
    const totEjoheza = farmers.reduce((s, f) => s + Number(f.ejohezaAmount !== undefined ? f.ejohezaAmount : (f.totalLiters ? Number(f.totalLiters) * 50 : 0)), 0);
    const totPayable = farmers.reduce((s, f) => s + Number(f.netAmount || 0), 0);
    const totPaid = farmers.reduce((s, f) => s + Number(f.amountPaid || 0), 0);
    const totOutstanding = farmers.reduce((s, f) => s + Number(f.remainingBalance || f.outstandingAmount || f.netAmount || 0), 0);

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
    doc.text(formatRwf(totPayable), tx, rowY + 5, { width: cols[9].width - 4, align: cols[9].align });
    tx += cols[9].width;
    doc.text(formatRwf(totPaid), tx, rowY + 5, { width: cols[10].width - 4, align: cols[10].align });
    tx += cols[10].width;
    doc.text(formatRwf(totOutstanding), tx, rowY + 5, { width: cols[11].width - 4, align: cols[11].align });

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
    drawEndorsements(doc, { isLandscape: true });
    drawPageNumbers(doc);
    doc.end();
    return promise;
  },
};

module.exports = mccPdfService;
