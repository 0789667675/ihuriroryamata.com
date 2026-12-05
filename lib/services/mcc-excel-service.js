const XLSX = require('xlsx');
const { filterRecordedFarmerPeriodEntries } = require('../utils/mcc-farmer-period-accounting.js');

const round2 = (num) => Math.round((Number(num || 0) + Number.EPSILON) * 100) / 100;

const maskAccountNumber = (acc) => {
  if (!acc || typeof acc !== 'string') return '—';
  const clean = acc.trim();
  if (clean.length === 0 || clean === '—') return '—';
  if (clean.length <= 4) return clean;
  return `•••• ${clean.slice(-4)}`;
};

const formatPeriodString = (p) => {
  if (!p) return '—';
  if (typeof p === 'string') return p;
  if (p.startDate && p.endDate) return `${p.startDate} kugeza ${p.endDate}`;
  return '—';
};

function appendModeBFarmerAccountingSheet(workbook, {
  title,
  period,
  farmers = [],
  finalized,
  statusRows = [],
  includePeriodSplits = false,
}) {
  const rows = [
    ["IHURIRO RY'AMATA - FARMER PERIOD ACCOUNTING"],
    ['This sheet is separate from Collector payroll; official totals use finalized MCC register snapshots only.'],
    ['Period:', period],
    ...statusRows,
    [],
  ];
  if (!finalized) {
    rows.push(['Status:', 'No finalized farmer register snapshot; drafts are excluded.']);
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), title);
    return;
  }

  const totals = {
    liters: round2(farmers.reduce((sum, farmer) => sum + Number(farmer.totalLiters || 0), 0)),
    gross: round2(farmers.reduce((sum, farmer) => sum + Number(farmer.grossAmount || 0), 0)),
    ejoheza: round2(farmers.reduce((sum, farmer) => sum + Number(farmer.ejohezaAmount || 0), 0)),
    transport: round2(farmers.reduce((sum, farmer) => sum + Number(farmer.transportAmount || 0), 0)),
    manualDeductions: round2(farmers.reduce((sum, farmer) => sum + Number(farmer.otherDeductionsAmount || 0), 0)),
    deductions: round2(farmers.reduce((sum, farmer) => sum + Number(farmer.deductionsAmount || 0), 0)),
    net: round2(farmers.reduce((sum, farmer) => sum + Number(farmer.netAmount || 0), 0)),
  };
  const headers = [
    'No',
    'Collector',
    'Collector code',
    'Farmer code',
    'Farmer name',
  ];
  if (includePeriodSplits) headers.push('Period 1 litres', 'Period 2 litres');
  headers.push(
    'Litres',
    'Gross (RWF)',
    'Ejoheza (RWF)',
    'Transport deducted (RWF)',
    'Manual deductions (RWF)',
    'Total deductions (RWF)',
    'Net payable (RWF)',
  );
  rows.push(
    ['Finalized farmer litres (L):', totals.liters],
    ['Farmer gross (RWF):', totals.gross],
    ['Farmer Ejoheza (RWF):', totals.ejoheza],
    ['Transport deducted from farmers (RWF):', totals.transport],
    ['Transport credited to Collectors, separate from payroll (RWF):', totals.transport],
    ['Farmer manual deductions (RWF):', totals.manualDeductions],
    ['Farmer total deductions (RWF):', totals.deductions],
    ['Farmer net payable (RWF):', totals.net],
    [],
    headers,
  );
  const transportCreditsByCollector = new Map();
  for (const farmer of farmers) {
    const collectorKey = `${farmer.collectorId ?? ''}:${farmer.collectorName || ''}`;
    const current = transportCreditsByCollector.get(collectorKey) || {
      name: farmer.collectorName || '—',
      code: farmer.collectorCode || '—',
      amount: 0,
    };
    current.amount = round2(current.amount + Number(farmer.transportAmount || 0));
    transportCreditsByCollector.set(collectorKey, current);
  }
  rows.push(
    [],
    ['COLLECTOR TRANSPORT CREDITS — SEPARATE FROM COLLECTOR PAYROLL'],
    ['Collector', 'Collector code', 'Transport credit (RWF)'],
  );
  for (const credit of transportCreditsByCollector.values()) {
    rows.push([credit.name, credit.code, credit.amount]);
  }
  rows.push(['TOTAL TRANSPORT CREDIT (RWF):', '', totals.transport]);
  farmers.forEach((farmer, index) => {
    const row = [
      index + 1,
      farmer.collectorName || '—',
      farmer.collectorCode || '—',
      farmer.farmerCode || '—',
      farmer.farmerName || '—',
    ];
    if (includePeriodSplits) {
      row.push(Number(farmer.period1Liters || 0), Number(farmer.period2Liters || 0));
    }
    row.push(
      Number(farmer.totalLiters || 0),
      Number(farmer.grossAmount || 0),
      Number(farmer.ejohezaAmount || 0),
      Number(farmer.transportAmount || 0),
      Number(farmer.otherDeductionsAmount || 0),
      Number(farmer.deductionsAmount || 0),
      Number(farmer.netAmount || 0),
    );
    rows.push(row);
  });
  const totalsRow = ['TOTAL', '', '', '', ''];
  if (includePeriodSplits) {
    totalsRow.push(
      round2(farmers.reduce((sum, farmer) => sum + Number(farmer.period1Liters || 0), 0)),
      round2(farmers.reduce((sum, farmer) => sum + Number(farmer.period2Liters || 0), 0)),
    );
  }
  totalsRow.push(
    totals.liters, totals.gross, totals.ejoheza, totals.transport,
    totals.manualDeductions, totals.deductions, totals.net,
  );
  rows.push(totalsRow);
  const widths = [7, 24, 16, 16, 28];
  if (includePeriodSplits) widths.push(16, 16);
  widths.push(14, 18, 18, 22, 24, 24, 20);
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = widths.map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(workbook, sheet, title);
}

const mccExcelService = {
  async generateFarmerPeriodRegisterExcel({ org, register, collector, entries = [] }) {
    const wb = XLSX.utils.book_new();
    entries = filterRecordedFarmerPeriodEntries(entries)
      .sort((a, b) => String(a.farmerName || '').localeCompare(String(b.farmerName || '')));
    const rows = [
      ["IHURIRO RY'AMATA - URUTONDE RW'IBARURAMARI RY'ABOROZI"],
      ['MCC farmer periodic accounting register'],
      ['MCC:', org?.orgName || org?.name || "IHURIRO RY'AMATA MCC"],
      ['Collector grouping:', collector?.name || '—'],
      ['Collector code:', collector?.collectorCode || '—'],
      ['Period:', formatPeriodString(register)],
      ['Status:', register.status],
      ['Finalized at:', register.finalizedAt || '—'],
      ['Transport deducted and credited separately (RWF):', round2(entries.reduce((sum, entry) => sum + Number(entry.transportAmount || 0), 0))],
      [],
      ...(entries.length === 0 ? [['No farmer entries have been recorded for this period.'], []] : []),
      [
        'No',
        'Farmer code',
        'Farmer name',
        'National ID',
        'Phone',
        'Bank',
        'Account',
        'Period litres',
        'Price per litre (RWF)',
        'Gross (RWF)',
        'Transport (RWF)',
        'Igipande (RWF)',
        'Avance (RWF)',
        'Ibindi (RWF)',
        'Ejoheza (RWF)',
        'Net payable (RWF)',
        'Payment method',
        'Payment reference',
        'Notes',
      ],
    ];

    entries.forEach((entry, index) => {
      rows.push([
        index + 1,
        entry.farmerCode || '',
        entry.farmerName || '',
        entry.nationalId || '',
        entry.phone || '',
        entry.bankName || '',
        typeof entry.accountNumber === 'string' && entry.accountNumber.length > 0
          ? entry.accountNumber
          : '—',
        Number(entry.milkQuantity || 0),
        Number(entry.milkPrice || 0),
        Number(entry.grossAmount || 0),
        Number(entry.transportAmount || 0),
        Number(entry.igipande || 0),
        Number(entry.avance || 0),
        Number(entry.ibindi || 0),
        Number(entry.ejoheza || 0),
        Number(entry.netPayable || 0),
        entry.paymentMethod || '',
        entry.paymentReference || '',
        entry.remarks || '',
      ]);
    });

    const totalRow = [
      'TOTAL', '', '', '', '', '', '',
      round2(entries.reduce((sum, entry) => sum + Number(entry.milkQuantity || 0), 0)),
      '',
      round2(entries.reduce((sum, entry) => sum + Number(entry.grossAmount || 0), 0)),
      round2(entries.reduce((sum, entry) => sum + Number(entry.transportAmount || 0), 0)),
      round2(entries.reduce((sum, entry) => sum + Number(entry.igipande || 0), 0)),
      round2(entries.reduce((sum, entry) => sum + Number(entry.avance || 0), 0)),
      round2(entries.reduce((sum, entry) => sum + Number(entry.ibindi || 0), 0)),
      round2(entries.reduce((sum, entry) => sum + Number(entry.ejoheza || 0), 0)),
      round2(entries.reduce((sum, entry) => sum + Number(entry.netPayable || 0), 0)),
      '', '', '',
    ];
    rows.push([], totalRow);

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [
      { wch: 6 }, { wch: 16 }, { wch: 26 }, { wch: 18 }, { wch: 18 },
      { wch: 16 }, { wch: 18 }, { wch: 15 }, { wch: 20 }, { wch: 17 },
      { wch: 17 }, { wch: 17 }, { wch: 16 }, { wch: 16 }, { wch: 17 }, { wch: 19 },
      { wch: 18 }, { wch: 22 }, { wch: 30 },
    ];
    const headerRow = entries.length === 0 ? 13 : 11;
    ws['!autofilter'] = { ref: `A${headerRow}:S${headerRow + entries.length}` };
    XLSX.utils.book_append_sheet(wb, ws, 'Farmer Period Register');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  },

  // 1. Individual Collector Personal Report (Excel)
  async generateIndividualCollectorExcel({ org, period, collector, milkEntries = [], farmers = [] }) {
    const wb = XLSX.utils.book_new();

    const colName = collector.collectorName || collector.name || 'Umucunda';
    const colCode = collector.collectorCode || 'COL';
    const ejoheza = collector.ejohezaAmount !== undefined
      ? collector.ejohezaAmount
      : round2((collector.totalLiters || 0) * 50);
    const otherDed = collector.otherDeductionsAmount !== undefined
      ? collector.otherDeductionsAmount
      : Math.max(0, round2((collector.deductionsAmount || 0) - ejoheza));

    const rows = [
      ['IHURIRO RY\'AMATA - RAPORO Y\'UMUCUNDA (COLLECTOR PERSONAL REPORT)'],
      ['Koperative / MCC:', org?.orgName || org?.name || 'IHURIRO RY\'AMATA MCC'],
      ['Igihe cy\'ibarurishamari (Period):', formatPeriodString(period)],
      ['Itariki yakoreweho (Generated Date):', new Date().toISOString().slice(0, 10)],
      [],
      ['AMAKURU Y\'UMUCUNDA (COLLECTOR PROFILE)'],
      ['Kode y\'Umucunda (Code):', colCode],
      ['Amazina (Name):', colName],
      ['Indangamuntu (National ID):', collector.nationalId || '—'],
      ['Telefoni (Phone):', collector.phone || '—'],
      ['Banki (Bank):', collector.bankName || 'BK'],
      ['Konti (Account Number):', collector.accountNumber || '—'],
      [],
      ['INCAMAKE Y\'IBARURAMARI RY\'UMUCUNDA (COLLECTOR FINANCIAL SUMMARY)'],
      ['Litiro Zose (Total Litres):', Number(collector.totalLiters || 0)],
      ['Igiciro kuri Litiro (Price Per Litre RWF):', Number((collector.pricePerLiter || 400) + (collector.additionalRate || 0))],
      ['Amafaranga Mbisi (Gross Amount RWF):', Number(collector.grossAmount || 0)],
      ['Ejoheza (50 RWF/L) (RWF):', Number(ejoheza)],
      ['Ibindi Bikurwamo (Other Deductions RWF):', Number(otherDed)],
      ['Ibyakuweho Byose (Total Deductions RWF):', Number(collector.deductionsAmount || 0)],
      ['Amafaranga Yishyurwa (Net Payable RWF):', Number(collector.netAmount || 0)],
      ['Ayishyuwe (Amount Paid RWF):', Number(collector.amountPaid || 0)],
      ['Asigaye (Remaining Balance RWF):', Number(collector.remainingBalance ?? collector.netAmount ?? 0)],
      ['Imiterere (Payment Status):', collector.paymentStatus || 'Draft'],
    ];

    if (farmers && farmers.length > 0) {
      const totFarmerVol = farmers.reduce((s, f) => s + Number(f.totalLiters || 0), 0);
      const totFarmerNet = farmers.reduce((s, f) => s + Number(f.netAmount || 0), 0);
      rows.push(
        [],
        ['INCAMAKE Y\'ABOROZI BASHAMIKIYEHO (ASSIGNED FARMERS SUMMARY)'],
        ['Umubare w\'Aborozi (Farmers Count):', farmers.length],
        ['Litiro z\'Aborozi (Total Farmer Litres):', totFarmerVol],
        ['Amafaranga y\'Aborozi (Total Farmer Net RWF):', totFarmerNet]
      );
    }

    if (milkEntries && milkEntries.length > 0) {
      rows.push(
        [],
        ['IKAYI Y\'AMATA YA BURI MUNSI (DAILY MILK ENTRIES)'],
        ['Itariki (Date)', 'Igitondo (Morning L)', 'Umugoroba (Evening L)', 'Ibyanzwe (Rejected L)', 'Yose Hamwe (Delivered L)', 'Igiciro (Rate RWF)', 'Agaciro Mbisi (Gross RWF)', 'Imiterere (Status)']
      );

      milkEntries.forEach((m) => {
        rows.push([
          m.recordDate,
          Number(m.morningLiters || 0),
          Number(m.eveningLiters || 0),
          Number(m.rejectedLiters || 0),
          Number(m.totalLiters || 0),
          Number(m.pricePerLiter || collector.pricePerLiter || 400),
          Number(m.grossAmount || 0),
          m.status === 'valid' ? 'Yemejwe (Valid)' : m.status,
        ]);
      });

      const sumMorn = milkEntries.reduce((s, m) => s + Number(m.morningLiters || 0), 0);
      const sumEve = milkEntries.reduce((s, m) => s + Number(m.eveningLiters || 0), 0);
      const sumRej = milkEntries.reduce((s, m) => s + Number(m.rejectedLiters || 0), 0);
      const sumDel = milkEntries.reduce((s, m) => s + Number(m.totalLiters || 0), 0);
      const sumGross = milkEntries.reduce((s, m) => s + Number(m.grossAmount || 0), 0);

      rows.push([
        'IGITERANYO CYOSE (TOTAL)',
        sumMorn,
        sumEve,
        sumRej,
        sumDel,
        '—',
        sumGross,
        '—',
      ]);
    }

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [
      { wch: 32 },
      { wch: 20 },
      { wch: 20 },
      { wch: 18 },
      { wch: 22 },
      { wch: 18 },
      { wch: 22 },
      { wch: 18 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Collector Report');

    // Sheet 2: Assigned Farmers (if farmers provided)
    if (farmers && farmers.length > 0) {
      const fRows = [
        [`IHURIRO RY'AMATA - ABOROZI BASHAMIKIYE KURI ${colName.toUpperCase()} (${colCode})`],
        ['Koperative / MCC:', org?.orgName || org?.name || 'IHURIRO RY\'AMATA MCC'],
        ['Igihe cy\'ibarurishamari (Period):', formatPeriodString(period)],
        [],
        [
          'No',
          'Kode (Farmer Code)',
          'Amazina (Farmer Name)',
          'Indangamuntu (National ID)',
          'Telefoni (Phone)',
          'Banki (Bank Name)',
          'Konti (Account Number)',
          'Igitondo (Morning L)',
          'Umugoroba (Evening L)',
          'Litiro Zose (Total L)',
          'Igiciro (Rate RWF)',
          'Mbisi (Gross RWF)',
          'Ejoheza (50 RWF/L) (RWF)',
          'Ibindi Bikurwamo (Other Ded RWF)',
          'Ibyakuweho Byose (Total Ded RWF)',
          'Net Yishyurwa (Net Payable RWF)',
          'Kode yo Kwishyura (Reference)',
        ],
      ];

      farmers.forEach((f, idx) => {
        const fEjoheza = f.ejohezaAmount !== undefined
          ? Number(f.ejohezaAmount)
          : (f.totalLiters ? round2(Number(f.totalLiters) * 50) : 0);
        const fOtherDed = f.otherDeductionsAmount !== undefined
          ? Number(f.otherDeductionsAmount)
          : Math.max(0, round2(Number(f.deductionsAmount || 0) - fEjoheza));
        const ref = `MILK-${f.farmerCode || idx + 1}`;

        fRows.push([
          idx + 1,
          f.farmerCode || '—',
          f.farmerName || f.name || '—',
          f.nationalId || '—',
          f.phone || '—',
          f.bankName || 'BK',
          f.accountNumber || '—',
          Number(f.morningLiters || 0),
          Number(f.eveningLiters || 0),
          Number(f.totalLiters || 0),
          Number(f.pricePerLiter || 400),
          Number(f.grossAmount || 0),
          Number(fEjoheza),
          Number(fOtherDed),
          Number(f.deductionsAmount || (fOtherDed + fEjoheza)),
          Number(f.netAmount || 0),
          ref,
        ]);
      });

      const totMorn = farmers.reduce((s, f) => s + Number(f.morningLiters || 0), 0);
      const totEve = farmers.reduce((s, f) => s + Number(f.eveningLiters || 0), 0);
      const totLiters = farmers.reduce((s, f) => s + Number(f.totalLiters || 0), 0);
      const totGross = farmers.reduce((s, f) => s + Number(f.grossAmount || 0), 0);
      const totEjoheza = farmers.reduce((s, f) => s + Number(f.ejohezaAmount !== undefined ? f.ejohezaAmount : (f.totalLiters ? Number(f.totalLiters) * 50 : 0)), 0);
      const totOther = farmers.reduce((s, f) => s + Number(f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, Number(f.deductionsAmount || 0) - (f.ejohezaAmount || 0))), 0);
      const totDed = farmers.reduce((s, f) => s + Number(f.deductionsAmount || 0), 0);
      const totNet = farmers.reduce((s, f) => s + Number(f.netAmount || 0), 0);

      fRows.push([
        'IGITERANYO CY\'ABOROZI (FARMERS TOTAL)',
        '',
        '',
        '',
        '',
        '',
        '',
        totMorn,
        totEve,
        totLiters,
        '—',
        totGross,
        totEjoheza,
        totOther,
        totDed,
        totNet,
        '',
      ]);

      const fWs = XLSX.utils.aoa_to_sheet(fRows);
      fWs['!cols'] = [
        { wch: 6 },
        { wch: 16 },
        { wch: 25 },
        { wch: 18 },
        { wch: 16 },
        { wch: 14 },
        { wch: 20 },
        { wch: 14 },
        { wch: 14 },
        { wch: 14 },
        { wch: 14 },
        { wch: 16 },
        { wch: 18 },
        { wch: 20 },
        { wch: 20 },
        { wch: 18 },
        { wch: 20 },
      ];
      XLSX.utils.book_append_sheet(wb, fWs, 'Assigned Farmers');
    }

    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  },

  // 1.1 Overall MCC Consolidated Report with Individual Collector Worksheets
  async generateOverallCollectorsExcel({ org, period, collectors = [], farmers = [] }) {
    const wb = XLSX.utils.book_new();

    const periodStr = formatPeriodString(period);
    const totalVolume = collectors.reduce((s, c) => s + Number(c.totalLiters || 0), 0);
    const totalGross = collectors.reduce((s, c) => s + Number(c.grossAmount || 0), 0);
    const totalEjoheza = collectors.reduce((s, c) => s + Number(c.ejohezaAmount !== undefined ? c.ejohezaAmount : ((c.totalLiters || 0) * 50)), 0);
    const totalOther = collectors.reduce((s, c) => s + Number(c.otherDeductionsAmount !== undefined ? c.otherDeductionsAmount : Math.max(0, Number(c.deductionsAmount || 0) - (c.ejohezaAmount || 0))), 0);
    const totalDed = collectors.reduce((s, c) => s + Number(c.deductionsAmount || 0), 0);
    const totalNet = collectors.reduce((s, c) => s + Number(c.netAmount || 0), 0);

    // Sheet 1: MCC Overall Summary
    const summaryRows = [
      ['IHURIRO RY\'AMATA - RAPORO RUSANGE Y\'IKIGO CY\'IKUSANYIRIZO (MCC CONSOLIDATED REPORT)'],
      ['Koperative / MCC:', org?.orgName || org?.name || 'IHURIRO RY\'AMATA MCC'],
      ['Igihe cy\'ibarurishamari (Period):', periodStr],
      ['Itariki yakoreweho (Generated Date):', new Date().toISOString().slice(0, 10)],
      [],
      ['INCAMAKE RUSANGE Y\'IBARURAMARI (ORGANIZATION OVERALL TOTALS)'],
      ['Litiro Zose z\'Amata (Total Litres):', Number(totalVolume)],
      ['Amafaranga Mbisi (Total Gross RWF):', Number(totalGross)],
      ['Ejoheza (50 RWF/L) (Total Ejoheza RWF):', Number(totalEjoheza)],
      ['Ibindi Bikurwamo (Other Deductions RWF):', Number(totalOther)],
      ['Ibyakuweho Byose (Total Deductions RWF):', Number(totalDed)],
      ['Net Yishyurwa (Net Payable RWF):', Number(totalNet)],
      ['Umubare w\'Abacunda (Collectors Count):', collectors.length],
      ['Umubare w\'Aborozi (Farmers Count):', farmers.length],
      [],
      ['PAYROLL Y\'ABACUNDA BOSE (COLLECTORS OVERVIEW ROSTER)'],
      [
        'No',
        'Kode (Code)',
        'Umucunda (Collector Name)',
        'Telefoni (Phone)',
        'Indangamuntu (National ID)',
        'Banki',
        'Konti (Account)',
        'Aborozi (Assigned Farmers)',
        'Litiro (Total Litres L)',
        'Igiciro (Rate RWF)',
        'Agaciro Mbisi (Gross RWF)',
        'Ejoheza (50 RWF/L) (RWF)',
        'Ibindi Bikurwamo (Other Ded RWF)',
        'Ibyakuweho Byose (Total Ded RWF)',
        'Net Yishyurwa (Net Payable RWF)',
        'Ayishyuwe (Amount Paid RWF)',
        'Asigaye (Remaining Balance RWF)',
        'Imiterere (Status)',
      ],
    ];

    collectors.forEach((c, idx) => {
      const ejoheza = c.ejohezaAmount !== undefined
        ? c.ejohezaAmount
        : round2((c.totalLiters || 0) * 50);
      const otherDed = c.otherDeductionsAmount !== undefined
        ? c.otherDeductionsAmount
        : Math.max(0, round2((c.deductionsAmount || 0) - ejoheza));
      const colFarmerCount = farmers.filter((f) => Number(f.collectorId) === Number(c.collectorId || c.id)).length;

      summaryRows.push([
        idx + 1,
        c.collectorCode || '—',
        c.collectorName || c.name || '—',
        c.phone || '—',
        c.nationalId || '—',
        c.bankName || 'BK',
        c.accountNumber || '—',
        colFarmerCount,
        Number(c.totalLiters || 0),
        Number((c.pricePerLiter || 400) + (c.additionalRate || 0)),
        Number(c.grossAmount || 0),
        Number(ejoheza),
        Number(otherDed),
        Number(c.deductionsAmount || 0),
        Number(c.netAmount || 0),
        Number(c.amountPaid || 0),
        Number(c.remainingBalance ?? c.netAmount ?? 0),
        c.paymentStatus || 'Draft',
      ]);
    });

    summaryRows.push([
      'IGITERANYO CYOSE (TOTAL)',
      '',
      '',
      '',
      '',
      '',
      '',
      farmers.length,
      totalVolume,
      '—',
      totalGross,
      totalEjoheza,
      totalOther,
      totalDed,
      totalNet,
      collectors.reduce((s, c) => s + Number(c.amountPaid || 0), 0),
      collectors.reduce((s, c) => s + Number(c.remainingBalance ?? c.netAmount ?? 0), 0),
      '',
    ]);

    const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
    wsSummary['!cols'] = [
      { wch: 6 },
      { wch: 14 },
      { wch: 25 },
      { wch: 16 },
      { wch: 20 },
      { wch: 12 },
      { wch: 20 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 18 },
      { wch: 22 },
      { wch: 24 },
      { wch: 24 },
      { wch: 20 },
      { wch: 18 },
      { wch: 18 },
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, wsSummary, 'MCC Overall Summary');

    // Sheet 2: All Farmers by Collector
    if (farmers && farmers.length > 0) {
      const allFarmersRows = [
        ['IHURIRO RY\'AMATA - URUTONDE RW\'ABOROZI BOSE KURI BURI MUCUNDA'],
        ['Koperative / MCC:', org?.orgName || org?.name || 'IHURIRO RY\'AMATA MCC'],
        ['Igihe cy\'ibarurishamari (Period):', periodStr],
        [],
        [
          'No',
          'Kode y\'Umucunda (Collector Code)',
          'Umucunda (Collector Name)',
          'Kode y\'Umworozi (Farmer Code)',
          'Umworozi (Farmer Name)',
          'Indangamuntu (National ID)',
          'Telefoni (Phone)',
          'Banki (Bank)',
          'Konti (Account)',
          'Igitondo (Morning L)',
          'Umugoroba (Evening L)',
          'Litiro Zose (Total L)',
          'Igiciro (Rate RWF)',
          'Mbisi (Gross RWF)',
          'Ejoheza (50 RWF/L) (RWF)',
          'Ibindi Bikurwamo (Other Ded RWF)',
          'Ibyakuweho Byose (Total Ded RWF)',
          'Net Yishyurwa (Net Payable RWF)',
        ],
      ];

      farmers.forEach((f, idx) => {
        const fEjoheza = f.ejohezaAmount !== undefined
          ? Number(f.ejohezaAmount)
          : (f.totalLiters ? round2(Number(f.totalLiters) * 50) : 0);
        const fOtherDed = f.otherDeductionsAmount !== undefined
          ? Number(f.otherDeductionsAmount)
          : Math.max(0, round2(Number(f.deductionsAmount || 0) - fEjoheza));

        allFarmersRows.push([
          idx + 1,
          f.collectorCode || '—',
          f.collectorName || '—',
          f.farmerCode || '—',
          f.farmerName || f.name || '—',
          f.nationalId || '—',
          f.phone || '—',
          f.bankName || 'BK',
          f.accountNumber || '—',
          Number(f.morningLiters || 0),
          Number(f.eveningLiters || 0),
          Number(f.totalLiters || 0),
          Number(f.pricePerLiter || 400),
          Number(f.grossAmount || 0),
          Number(fEjoheza),
          Number(fOtherDed),
          Number(f.deductionsAmount || (fOtherDed + fEjoheza)),
          Number(f.netAmount || 0),
        ]);
      });

      const totFMorn = farmers.reduce((s, f) => s + Number(f.morningLiters || 0), 0);
      const totFEve = farmers.reduce((s, f) => s + Number(f.eveningLiters || 0), 0);
      const totFLiters = farmers.reduce((s, f) => s + Number(f.totalLiters || 0), 0);
      const totFGross = farmers.reduce((s, f) => s + Number(f.grossAmount || 0), 0);
      const totFEjoheza = farmers.reduce((s, f) => s + Number(f.ejohezaAmount !== undefined ? f.ejohezaAmount : (f.totalLiters ? Number(f.totalLiters) * 50 : 0)), 0);
      const totFOther = farmers.reduce((s, f) => s + Number(f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, Number(f.deductionsAmount || 0) - (f.ejohezaAmount || 0))), 0);
      const totFDed = farmers.reduce((s, f) => s + Number(f.deductionsAmount || 0), 0);
      const totFNet = farmers.reduce((s, f) => s + Number(f.netAmount || 0), 0);

      allFarmersRows.push([
        'IGITERANYO CY\'ABOROZI BOSE (ALL FARMERS TOTAL)',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        totFMorn,
        totFEve,
        totFLiters,
        '—',
        totFGross,
        totFEjoheza,
        totFOther,
        totFDed,
        totFNet,
      ]);

      const wsFarmers = XLSX.utils.aoa_to_sheet(allFarmersRows);
      wsFarmers['!cols'] = [
        { wch: 6 },
        { wch: 14 },
        { wch: 22 },
        { wch: 16 },
        { wch: 22 },
        { wch: 18 },
        { wch: 16 },
        { wch: 14 },
        { wch: 18 },
        { wch: 14 },
        { wch: 14 },
        { wch: 14 },
        { wch: 14 },
        { wch: 16 },
        { wch: 18 },
        { wch: 20 },
        { wch: 20 },
        { wch: 18 },
      ];
      XLSX.utils.book_append_sheet(wb, wsFarmers, 'All Farmers by Collector');
    }

    // Sheet 3+: Individual Collector Worksheets
    collectors.forEach((col, idx) => {
      const colFarmers = farmers.filter((f) => Number(f.collectorId) === Number(col.collectorId || col.id));
      const colName = col.collectorName || col.name || `Umucunda ${idx + 1}`;
      const colCode = col.collectorCode || `COL-${idx + 1}`;
      const safeSheetName = `Col_${colCode}`.replace(/[\\/*?[\]:]/g, '_').slice(0, 31);

      const ejoheza = col.ejohezaAmount !== undefined
        ? col.ejohezaAmount
        : round2((col.totalLiters || 0) * 50);
      const otherDed = col.otherDeductionsAmount !== undefined
        ? col.otherDeductionsAmount
        : Math.max(0, round2((col.deductionsAmount || 0) - ejoheza));

      const cRows = [
        [`IHURIRO RY'AMATA - ${colName.toUpperCase()} (${colCode})`],
        ['Koperative / MCC:', org?.orgName || org?.name || 'IHURIRO RY\'AMATA MCC'],
        ['Igihe cy\'ibarurishamari (Period):', periodStr],
        [],
        ['AMAKURU Y\'UMUCUNDA (COLLECTOR PROFILE)'],
        ['Kode:', colCode],
        ['Amazina:', colName],
        ['Telefoni:', col.phone || '—'],
        ['Banki:', col.bankName || 'BK'],
        ['Konti:', col.accountNumber || '—'],
        [],
        ['IBARURAMARI RY\'UMUCUNDA (COLLECTOR ACCOUNTING)'],
        ['Litiro Zose (Total Litres):', Number(col.totalLiters || 0)],
        ['Igiciro (Rate RWF):', Number((col.pricePerLiter || 400) + (col.additionalRate || 0))],
        ['Amafaranga Mbisi (Gross RWF):', Number(col.grossAmount || 0)],
        ['Ejoheza (50 RWF/L) (RWF):', Number(ejoheza)],
        ['Ibindi Bikurwamo (Other Ded RWF):', Number(otherDed)],
        ['Ibyakuweho Byose (Total Ded RWF):', Number(col.deductionsAmount || 0)],
        ['Net Yishyurwa (Net Payable RWF):', Number(col.netAmount || 0)],
        ['Imiterere (Status):', col.paymentStatus || 'Draft'],
        [],
        [`ABOROZI BASHAMIKIYEHO (ASSIGNED FARMERS — ${colFarmers.length})`],
        [
          'No',
          'Kode (Farmer Code)',
          'Amazina (Farmer Name)',
          'Telefoni (Phone)',
          'Banki (Bank)',
          'Konti (Account)',
          'Igitondo (Morning L)',
          'Umugoroba (Evening L)',
          'Litiro Zose (Total L)',
          'Igiciro (Rate RWF)',
          'Mbisi (Gross RWF)',
          'Ejoheza (50 RWF/L) (RWF)',
          'Ibindi Bikurwamo (Other Ded RWF)',
          'Net Yishyurwa (Net Payable RWF)',
        ],
      ];

      colFarmers.forEach((f, fIdx) => {
        const fe = f.ejohezaAmount !== undefined ? f.ejohezaAmount : (f.totalLiters ? round2(Number(f.totalLiters) * 50) : 0);
        const fo = f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, round2(Number(f.deductionsAmount || 0) - fe));
        cRows.push([
          fIdx + 1,
          f.farmerCode || '—',
          f.farmerName || f.name || '—',
          f.phone || '—',
          f.bankName || 'BK',
          f.accountNumber || '—',
          Number(f.morningLiters || 0),
          Number(f.eveningLiters || 0),
          Number(f.totalLiters || 0),
          Number(f.pricePerLiter || 400),
          Number(f.grossAmount || 0),
          Number(fe),
          Number(fo),
          Number(f.netAmount || 0),
        ]);
      });

      const cWs = XLSX.utils.aoa_to_sheet(cRows);
      cWs['!cols'] = [
        { wch: 6 },
        { wch: 16 },
        { wch: 22 },
        { wch: 16 },
        { wch: 14 },
        { wch: 18 },
        { wch: 14 },
        { wch: 14 },
        { wch: 14 },
        { wch: 14 },
        { wch: 16 },
        { wch: 18 },
        { wch: 20 },
        { wch: 18 },
      ];
      XLSX.utils.book_append_sheet(wb, cWs, safeSheetName);
    });

    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  },

  // 2. Consolidated Collector Reports (Excel)
  async generateConsolidatedCollectorExcel({ org, period, collectors = [] }) {
    const wb = XLSX.utils.book_new();

    const rows = [
      ['IHURIRO RY\'AMATA - PAYROLL Y\'ABACUNDA BOSE (CONSOLIDATED COLLECTOR PAYROLL)'],
      ['Koperative / MCC:', org?.orgName || org?.name || 'IHURIRO RY\'AMATA MCC'],
      ['Igihe cy\'ibarurishamari (Period):', formatPeriodString(period)],
      ['Itariki yakoreweho (Generated Date):', new Date().toISOString().slice(0, 10)],
      [],
      [
        'No',
        'Kode (Code)',
        'Umucunda (Collector)',
        'Telefoni (Phone)',
        'Indangamuntu (National ID)',
        'Banki',
        'Konti (Account)',
        'Litiro (L)',
        'Igiciro (Rate RWF)',
        'Agaciro Mbisi (Gross RWF)',
        'Ejoheza (50 RWF/L) (RWF)',
        'Ibindi Bikurwamo (Other Deductions RWF)',
        'Ibyakuweho Byose (Total Deductions RWF)',
        'Net Yishyurwa (Net Payable RWF)',
        'Ayishyuwe (Amount Paid RWF)',
        'Asigaye (Remaining Balance RWF)',
        'Imiterere (Status)',
      ],
    ];

    collectors.forEach((c, idx) => {
      const ejoheza = c.ejohezaAmount !== undefined
        ? c.ejohezaAmount
        : round2((c.totalLiters || 0) * 50);
      const otherDed = c.otherDeductionsAmount !== undefined
        ? c.otherDeductionsAmount
        : Math.max(0, round2((c.deductionsAmount || 0) - ejoheza));

      rows.push([
        idx + 1,
        c.collectorCode || '—',
        c.collectorName || c.name || '—',
        c.phone || '—',
        c.nationalId || '—',
        c.bankName || 'BK',
        c.accountNumber || '—',
        Number(c.totalLiters || 0),
        Number((c.pricePerLiter || 400) + (c.additionalRate || 0)),
        Number(c.grossAmount || 0),
        Number(ejoheza),
        Number(otherDed),
        Number(c.deductionsAmount || 0),
        Number(c.netAmount || 0),
        Number(c.amountPaid || 0),
        Number(c.remainingBalance ?? c.netAmount ?? 0),
        c.paymentStatus || 'Draft',
      ]);
    });

    const totVolume = collectors.reduce((s, c) => s + Number(c.totalLiters || 0), 0);
    const totGross = collectors.reduce((s, c) => s + Number(c.grossAmount || 0), 0);
    const totEjoheza = collectors.reduce((s, c) => s + Number(c.ejohezaAmount !== undefined ? c.ejohezaAmount : ((c.totalLiters || 0) * 50)), 0);
    const totOther = collectors.reduce((s, c) => s + Number(c.otherDeductionsAmount !== undefined ? c.otherDeductionsAmount : Math.max(0, Number(c.deductionsAmount || 0) - (c.ejohezaAmount || 0))), 0);
    const totDed = collectors.reduce((s, c) => s + Number(c.deductionsAmount || 0), 0);
    const totNet = collectors.reduce((s, c) => s + Number(c.netAmount || 0), 0);
    const totPaid = collectors.reduce((s, c) => s + Number(c.amountPaid || 0), 0);
    const totRemaining = collectors.reduce((s, c) => s + Number(c.remainingBalance ?? c.netAmount ?? 0), 0);

    rows.push([
      'IGITERANYO CYOSE (TOTAL)',
      '',
      '',
      '',
      '',
      '',
      '',
      totVolume,
      '—',
      totGross,
      totEjoheza,
      totOther,
      totDed,
      totNet,
      totPaid,
      totRemaining,
      '',
    ]);

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [
      { wch: 6 },
      { wch: 14 },
      { wch: 25 },
      { wch: 16 },
      { wch: 20 },
      { wch: 12 },
      { wch: 20 },
      { wch: 14 },
      { wch: 14 },
      { wch: 18 },
      { wch: 22 },
      { wch: 24 },
      { wch: 24 },
      { wch: 20 },
      { wch: 18 },
      { wch: 18 },
      { wch: 14 },
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'Consolidated Payroll');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  },

  // 3. Collector Personal Report with Farmers Grouped Beneath the Collector (Excel)
  async generateCollectorGroupedFarmersExcel({ org, period, collector, farmers = [] }) {
    const wb = XLSX.utils.book_new();

    const colName = collector.collectorName || collector.name || 'Umucunda';
    const colCode = collector.collectorCode || 'COL';
    const ejoheza = collector.ejohezaAmount !== undefined
      ? collector.ejohezaAmount
      : round2((collector.totalLiters || 0) * 50);
    const otherDed = collector.otherDeductionsAmount !== undefined
      ? collector.otherDeductionsAmount
      : Math.max(0, round2((collector.deductionsAmount || 0) - ejoheza));

    const rows = [
      ['IHURIRO RY\'AMATA - RAPORO Y\'UMUCUNDA N\'ABOROZI BE (COLLECTOR REPORT WITH GROUPED FARMERS)'],
      ['Koperative / MCC:', org?.orgName || org?.name || 'IHURIRO RY\'AMATA MCC'],
      ['Igihe cy\'ibarurishamari (Period):', formatPeriodString(period)],
      ['Itariki yakoreweho (Generated Date):', new Date().toISOString().slice(0, 10)],
      [],
      ['ICYICIRO CYA 1: AMATEKA N\'IBARURAMARI BY\'UMUCUNDA (COLLECTOR PERSONAL PAYROLL)'],
      ['Kode y\'Umucunda (Code):', colCode],
      ['Amazina y\'Umucunda (Collector):', colName],
      ['Telefoni (Phone):', collector.phone || '—'],
      ['Banki na Konti:', `${collector.bankName || 'BK'} - ${collector.accountNumber || '—'}`],
      ['Litiro Zose z\'Umucunda (Total Litres):', Number(collector.totalLiters || 0)],
      ['Agaciro Mbisi (Collector Gross RWF):', Number(collector.grossAmount || 0)],
      ['Ejoheza y\'Umucunda (50 RWF/L) (RWF):', Number(ejoheza)],
      ['Ibindi Bikurwamo ku Mucunda (Other Deductions RWF):', Number(otherDed)],
      ['Ibyakuweho Byose ku Mucunda (Total Deductions RWF):', Number(collector.deductionsAmount || 0)],
      ['Ayishyurwa Umucunda (Collector Net Payable RWF):', Number(collector.netAmount || 0)],
      ['Ayishyuwe (Amount Paid RWF):', Number(collector.amountPaid || 0)],
      ['Asigaye (Remaining Balance RWF):', Number(collector.remainingBalance ?? collector.netAmount ?? 0)],
      [],
      ['ICYICIRO CYA 2: ABOROZI BASHAMIKIYE KURI UYU MUCUNDA (FARMER BENEFICIARY DISTRIBUTION SCHEDULE)'],
      [
        'No',
        'Kode (Code)',
        'Amazina y\'Umworozi (Farmer)',
        'Telefoni (Phone)',
        'Banki',
        'Konti (Account - Masked)',
        'Litiro (L)',
        'Agaciro Mbisi (Gross RWF)',
        'Ejoheza (50 RWF/L) (RWF)',
        'Ibindi Bikurwamo (Other Deductions RWF)',
        'Ayishyurwa (Net Payable RWF)',
      ],
    ];

    farmers.forEach((f, idx) => {
      const fEjoheza = f.ejohezaAmount !== undefined
        ? f.ejohezaAmount
        : round2((f.totalLiters || 0) * 50);
      const fOtherDed = f.otherDeductionsAmount !== undefined
        ? f.otherDeductionsAmount
        : Math.max(0, round2((f.deductionsAmount || 0) - fEjoheza));

      rows.push([
        idx + 1,
        f.farmerCode || '—',
        f.farmerName || f.name || '—',
        f.phone || '—',
        f.bankName || 'BK',
        maskAccountNumber(f.accountNumber),
        Number(f.totalLiters || 0),
        Number(f.grossAmount || 0),
        Number(fEjoheza),
        Number(fOtherDed),
        Number(f.netAmount || 0),
      ]);
    });

    const totFLiters = farmers.reduce((s, f) => s + Number(f.totalLiters || 0), 0);
    const totFGross = farmers.reduce((s, f) => s + Number(f.grossAmount || 0), 0);
    const totFEjoheza = farmers.reduce((s, f) => s + Number(f.ejohezaAmount !== undefined ? f.ejohezaAmount : ((f.totalLiters || 0) * 50)), 0);
    const totFOther = farmers.reduce((s, f) => s + Number(f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, Number(f.deductionsAmount || 0) - (f.ejohezaAmount || 0))), 0);
    const totFNet = farmers.reduce((s, f) => s + Number(f.netAmount || 0), 0);

    rows.push([
      'IGITERANYO CY\'ABOROZI (FARMER TOTALS)',
      '',
      '',
      '',
      '',
      '',
      totFLiters,
      totFGross,
      totFEjoheza,
      totFOther,
      totFNet,
    ]);

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [
      { wch: 6 },
      { wch: 14 },
      { wch: 25 },
      { wch: 20 },
      { wch: 16 },
      { wch: 12 },
      { wch: 20 },
      { wch: 14 },
      { wch: 18 },
      { wch: 22 },
      { wch: 24 },
      { wch: 20 },
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'Grouped Collector Report');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  },

  // 4. Relevant 15-Day Accounting Summary (Excel)
  async generate15DaySummaryExcel({ org, period, summary }) {
    const wb = XLSX.utils.book_new();

    const collectors = summary?.collectors || [];
    const rows = [
      ['IHURIRO RY\'AMATA - RAPORO Y\'UKWEZI (IMINSI 15) (15-DAY ACCOUNTING SUMMARY)'],
      ['Koperative / MCC:', org?.orgName || org?.name || 'IHURIRO RY\'AMATA MCC'],
      ['Igihe cy\'ibarurishamari (Period):', formatPeriodString(period)],
      ['Itariki yakoreweho (Generated Date):', new Date().toISOString().slice(0, 10)],
      ['Imiterere y\'Igihe (Period Status):', summary?.status || 'Draft'],
      [],
      ['INCAMAKE RUSANGE Y\'AMATA N\'IBARURAMARI (SUMMARY METRICS)'],
      ['Amata ya mu gitondo (Morning Milk L):', Number(summary?.totalMorningVolume || 0)],
      ['Amata ya nimugoroba (Evening Milk L):', Number(summary?.totalEveningVolume || 0)],
      ['Amata yanzwe (Rejected Milk L):', Number(summary?.totalRejectedVolume || 0)],
      ['Amata Meza Yose (Total Delivered Milk L):', Number(summary?.totalVolume || 0)],
      ['Agaciro Mbisi Yose (Total Gross Value RWF):', Number(summary?.totalGross || 0)],
      ['Ejoheza yose (50 RWF/L) (Total Ejoheza RWF):', Number(summary?.totalEjoheza !== undefined ? summary.totalEjoheza : ((summary?.totalVolume || 0) * 50))],
      ['Ibindi Bikurwamo Byose (Total Other Deductions RWF):', Number(summary?.totalOtherDeductions !== undefined ? summary.totalOtherDeductions : Math.max(0, (summary?.totalDeductions || 0) - (summary?.totalEjoheza || 0)))],
      ['Ibyakuweho Byose (Total Deductions RWF):', Number(summary?.totalDeductions || 0)],
      ['Amafaranga Yishyurwa Yose (Total Net Payable RWF):', Number(summary?.totalNet || 0)],
      ['Ayishyuwe (Total Paid RWF):', Number(summary?.totalPaid || 0)],
      ['Asigaye (Outstanding Balance RWF):', Number(summary?.outstandingBalance ?? (Number(summary?.totalNet || 0) - Number(summary?.totalPaid || 0)))],
      [],
      ['IMBONERAHAMWE Y\'ABACUNDA (COLLECTORS BREAKDOWN)'],
      [
        'No',
        'Kode (Code)',
        'Umucunda (Collector)',
        'Telefoni (Phone)',
        'Banki',
        'Konti (Account)',
        'Litiro (L)',
        'Mbisi (Gross RWF)',
        'Ejoheza (50 RWF/L) (RWF)',
        'Ibindi Bikurwamo (Other Deductions RWF)',
        'Ibyakuweho Byose (Total Deductions RWF)',
        'Ayishyurwa (Net Payable RWF)',
        'Ayishyuwe (Paid RWF)',
        'Hasigaye (Remaining RWF)',
        'Imiterere (Status)',
      ],
    ];

    collectors.forEach((c, idx) => {
      const ejoheza = c.ejohezaAmount !== undefined
        ? c.ejohezaAmount
        : round2((c.totalLiters || 0) * 50);
      const otherDed = c.otherDeductionsAmount !== undefined
        ? c.otherDeductionsAmount
        : Math.max(0, round2((c.deductionsAmount || 0) - ejoheza));

      rows.push([
        idx + 1,
        c.collectorCode || '—',
        c.collectorName || c.name || '—',
        c.phone || '—',
        c.bankName || 'BK',
        c.accountNumber || '—',
        Number(c.totalLiters || 0),
        Number(c.grossAmount || 0),
        Number(ejoheza),
        Number(otherDed),
        Number(c.deductionsAmount || 0),
        Number(c.netAmount || 0),
        Number(c.amountPaid || 0),
        Number(c.remainingBalance ?? c.netAmount ?? 0),
        c.paymentStatus || 'Draft',
      ]);
    });

    const totVolume = collectors.reduce((s, c) => s + Number(c.totalLiters || 0), 0);
    const totGross = collectors.reduce((s, c) => s + Number(c.grossAmount || 0), 0);
    const totEjoheza = collectors.reduce((s, c) => s + Number(c.ejohezaAmount !== undefined ? c.ejohezaAmount : ((c.totalLiters || 0) * 50)), 0);
    const totOther = collectors.reduce((s, c) => s + Number(c.otherDeductionsAmount !== undefined ? c.otherDeductionsAmount : Math.max(0, Number(c.deductionsAmount || 0) - (c.ejohezaAmount || 0))), 0);
    const totDed = collectors.reduce((s, c) => s + Number(c.deductionsAmount || 0), 0);
    const totNet = collectors.reduce((s, c) => s + Number(c.netAmount || 0), 0);
    const totPaid = collectors.reduce((s, c) => s + Number(c.amountPaid || 0), 0);
    const totRemaining = collectors.reduce((s, c) => s + Number(c.remainingBalance ?? c.netAmount ?? 0), 0);

    rows.push([
      'IGITERANYO CYOSE (TOTAL)',
      '',
      '',
      '',
      '',
      '',
      totVolume,
      totGross,
      totEjoheza,
      totOther,
      totDed,
      totNet,
      totPaid,
      totRemaining,
      '',
    ]);

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [
      { wch: 6 },
      { wch: 14 },
      { wch: 25 },
      { wch: 16 },
      { wch: 12 },
      { wch: 20 },
      { wch: 14 },
      { wch: 18 },
      { wch: 22 },
      { wch: 24 },
      { wch: 24 },
      { wch: 20 },
      { wch: 18 },
      { wch: 18 },
      { wch: 14 },
    ];

    XLSX.utils.book_append_sheet(wb, ws, '15-Day Summary');
    if (summary?.settings?.accountingMode === 'MODE_B' || summary?.accountingMode === 'MODE_B') {
      appendModeBFarmerAccountingSheet(wb, {
        title: 'Farmer Accounting',
        period: formatPeriodString(period),
        farmers: summary.farmers || [],
        finalized: Boolean(summary.farmerRegistersFinalized),
      });
    }
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  },

  // 5. Relevant Monthly Accounting Summary (Excel)
  async generateMonthlySummaryExcel({ org, year, month, monthly }) {
    const wb = XLSX.utils.book_new();

    const collectors = monthly?.collectors || [];
    const farmers = monthly?.farmers || [];

    const rows = [
      [`IHURIRO RY'AMATA - RAPORO N'IBARURAMARI RUSANGE RY'UKWEZI (${month}/${year})`],
      ['Koperative / MCC:', org?.orgName || org?.name || 'IHURIRO RY\'AMATA MCC'],
      ['Ukwezi n\'Umwaka (Month & Year):', `${month}/${year}`],
      ['Itariki yakoreweho (Generated Date):', new Date().toISOString().slice(0, 10)],
      [],
      ['INCAMAKE RUSANGE Y\'UKWEZI KWOSE (MONTHLY CONSOLIDATION METRICS)'],
      ['Igihe cya 1 (1–15) Litiro:', Number(monthly?.period1?.totalVolume || 0)],
      ['Igihe cya 1 (1–15) Net (RWF):', Number(monthly?.period1?.totalNet || 0)],
      ['Igihe cya 2 (16–Impera) Litiro:', Number(monthly?.period2?.totalVolume || 0)],
      ['Igihe cya 2 (16–Impera) Net (RWF):', Number(monthly?.period2?.totalNet || 0)],
      ['Litiro Zose z\'Ukwezi (Total Monthly Milk L):', Number(monthly?.totalVolume || 0)],
      ['Amafaranga Mbisi Yose (Total Gross Amount RWF):', Number(monthly?.totalGross || 0)],
      ['Ejoheza Yose (50 RWF/L) (Total Ejoheza RWF):', Number(monthly?.totalEjoheza !== undefined ? monthly.totalEjoheza : ((monthly?.totalVolume || 0) * 50))],
      ['Ibindi Bikurwamo Byose (Total Other Deductions RWF):', Number(monthly?.totalOtherDeductions !== undefined ? monthly.totalOtherDeductions : Math.max(0, (monthly?.totalDeductions || 0) - (monthly?.totalEjoheza || 0)))],
      ['Ibyakuweho Byose (Total Deductions RWF):', Number(monthly?.totalDeductions || 0)],
      ['Net Yishyurwa Yose (Total Net Payable RWF):', Number(monthly?.totalNet || 0)],
      ['Ayishyuwe Yose (Total Paid RWF):', Number(monthly?.totalPaid || 0)],
      ['Asigaye Kwishyurwa (Outstanding Balance RWF):', Number(monthly?.outstandingBalance ?? (Number(monthly?.totalNet || 0) - Number(monthly?.totalPaid || 0)))],
      [],
      ['IMBONERAHAMWE Y\'UKWEZI Y\'ABACUNDA (MONTHLY COLLECTOR CONSOLIDATION)'],
      [
        'No',
        'Kode (Code)',
        'Umucunda (Collector)',
        'Banki',
        'Konti (Account)',
        'Igihe 1 (L)',
        'Igihe 2 (L)',
        'Litiro Zose (L)',
        'Mbisi (Gross RWF)',
        'Ejoheza (50 RWF/L) (RWF)',
        'Ibindi Bikurwamo (Other Deductions RWF)',
        'Ibyakuweho Byose (Total Deductions RWF)',
        'Net Yishyurwa (Net Payable RWF)',
        'Yishyuwe (Paid RWF)',
        'Hasigaye (Remaining RWF)',
        'Imiterere (Status)',
      ],
    ];

    if (monthly?.accountingMode === 'MODE_B' || monthly?.settings?.accountingMode === 'MODE_B') {
      const status = monthly.farmerRegisterPeriods || {};
      rows.splice(18, 0,
        ['Farmer register Period 1 (1–15):', status.firstHalfFinalized ? 'Finalized' : 'Not finalized'],
        ['Farmer register Period 2 (16–end):', status.secondHalfFinalized ? 'Finalized' : 'Not finalized'],
        ['Monthly farmer registers complete:', monthly.farmerRegistersComplete ? 'Yes' : 'No'],
        ['Note:', 'Monthly farmer values include finalized MCC register snapshots only.'],
        []
      );
    }

    collectors.forEach((c, idx) => {
      const ejoheza = c.ejohezaAmount !== undefined
        ? c.ejohezaAmount
        : round2((c.totalLiters || 0) * 50);
      const otherDed = c.otherDeductionsAmount !== undefined
        ? c.otherDeductionsAmount
        : Math.max(0, round2((c.deductionsAmount || 0) - ejoheza));

      rows.push([
        idx + 1,
        c.collectorCode || '—',
        c.collectorName || c.name || '—',
        c.bankName || 'BK',
        c.accountNumber || '—',
        Number(c.period1Liters || 0),
        Number(c.period2Liters || 0),
        Number(c.totalLiters || 0),
        Number(c.grossAmount || 0),
        Number(ejoheza),
        Number(otherDed),
        Number(c.deductionsAmount || 0),
        Number(c.netAmount || 0),
        Number(c.amountPaid || 0),
        Number(c.remainingBalance ?? c.netAmount ?? 0),
        c.paymentStatus || 'Draft',
      ]);
    });

    const totP1 = collectors.reduce((s, c) => s + Number(c.period1Liters || 0), 0);
    const totP2 = collectors.reduce((s, c) => s + Number(c.period2Liters || 0), 0);
    const totVolume = collectors.reduce((s, c) => s + Number(c.totalLiters || 0), 0);
    const totGross = collectors.reduce((s, c) => s + Number(c.grossAmount || 0), 0);
    const totEjoheza = collectors.reduce((s, c) => s + Number(c.ejohezaAmount !== undefined ? c.ejohezaAmount : ((c.totalLiters || 0) * 50)), 0);
    const totOther = collectors.reduce((s, c) => s + Number(c.otherDeductionsAmount !== undefined ? c.otherDeductionsAmount : Math.max(0, Number(c.deductionsAmount || 0) - (c.ejohezaAmount || 0))), 0);
    const totDed = collectors.reduce((s, c) => s + Number(c.deductionsAmount || 0), 0);
    const totNet = collectors.reduce((s, c) => s + Number(c.netAmount || 0), 0);
    const totPaid = collectors.reduce((s, c) => s + Number(c.amountPaid || 0), 0);
    const totRemaining = collectors.reduce((s, c) => s + Number(c.remainingBalance ?? c.netAmount ?? 0), 0);

    rows.push([
      'IGITERANYO CYOSE (TOTAL)',
      '',
      '',
      '',
      '',
      totP1,
      totP2,
      totVolume,
      totGross,
      totEjoheza,
      totOther,
      totDed,
      totNet,
      totPaid,
      totRemaining,
      '',
    ]);

    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [
      { wch: 6 },
      { wch: 14 },
      { wch: 25 },
      { wch: 12 },
      { wch: 20 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 18 },
      { wch: 22 },
      { wch: 24 },
      { wch: 24 },
      { wch: 20 },
      { wch: 18 },
      { wch: 18 },
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Monthly Consolidation');

    if (monthly?.accountingMode === 'MODE_B' || monthly?.settings?.accountingMode === 'MODE_B') {
      const status = monthly.farmerRegisterPeriods || {};
      appendModeBFarmerAccountingSheet(wb, {
        title: 'Monthly Beneficiaries',
        period: `${month}/${year}`,
        farmers,
        finalized: Boolean(status.firstHalfFinalized || status.secondHalfFinalized),
        includePeriodSplits: true,
        statusRows: [
          ['Farmer register Period 1 (1–15):', status.firstHalfFinalized ? 'Finalized' : 'Not finalized'],
          ['Farmer register Period 2 (16–end):', status.secondHalfFinalized ? 'Finalized' : 'Not finalized'],
          ['Monthly farmer registers complete:', monthly.farmerRegistersComplete ? 'Yes' : 'No'],
        ],
      });
    } else if (farmers.length > 0) {
      const fRows = [
        [`IHURIRO RY'AMATA - URUTONDE RW'IYISHYURWA RY'ABOROZI (FARMER PAYMENT DISTRIBUTION REGISTER) (${month}/${year})`],
        ['Koperative / MCC:', org?.orgName || org?.name || 'IHURIRO RY\'AMATA MCC'],
        ['Ukwezi n\'Umwaka (Month & Year):', `${month}/${year}`],
        [],
        [
          'No',
          'Kode (Code)',
          'Amazina y\'Umworozi (Farmer)',
          'Umucunda Bashamikiyeho (Assigned Collector)',
          'Telefoni (Phone)',
          'Banki',
          'Konti (Account - Masked)',
          'Igihe 1 (L)',
          'Igihe 2 (L)',
          'Litiro Zose (L)',
          'Agaciro Mbisi (Gross RWF)',
          'Ejoheza (50 RWF/L) (RWF)',
          'Ibindi Bikurwamo (Other Deductions RWF)',
          'Ayishyurwa (Net Payable RWF)',
        ],
      ];

      farmers.forEach((f, idx) => {
        const fEjoheza = f.ejohezaAmount !== undefined
          ? f.ejohezaAmount
          : round2((f.totalLiters || 0) * 50);
        const fOtherDed = f.otherDeductionsAmount !== undefined
          ? f.otherDeductionsAmount
          : Math.max(0, round2((f.deductionsAmount || 0) - fEjoheza));

        fRows.push([
          idx + 1,
          f.farmerCode || '—',
          f.farmerName || f.name || '—',
          f.collectorName || '—',
          f.phone || '—',
          f.bankName || 'BK',
          maskAccountNumber(f.accountNumber),
          Number(f.period1Liters || 0),
          Number(f.period2Liters || 0),
          Number(f.totalLiters || 0),
          Number(f.grossAmount || 0),
          Number(fEjoheza),
          Number(fOtherDed),
          Number(f.netAmount || 0),
        ]);
      });

      const totFP1 = farmers.reduce((s, f) => s + Number(f.period1Liters || 0), 0);
      const totFP2 = farmers.reduce((s, f) => s + Number(f.period2Liters || 0), 0);
      const totFVol = farmers.reduce((s, f) => s + Number(f.totalLiters || 0), 0);
      const totFGross = farmers.reduce((s, f) => s + Number(f.grossAmount || 0), 0);
      const totFEjoheza = farmers.reduce((s, f) => s + Number(f.ejohezaAmount !== undefined ? f.ejohezaAmount : ((f.totalLiters || 0) * 50)), 0);
      const totFOther = farmers.reduce((s, f) => s + Number(f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, Number(f.deductionsAmount || 0) - (f.ejohezaAmount || 0))), 0);
      const totFNet = farmers.reduce((s, f) => s + Number(f.netAmount || 0), 0);

      fRows.push([
        'IGITERANYO CY\'ABOROZI (FARMER TOTALS)',
        '',
        '',
        '',
        '',
        '',
        '',
        totFP1,
        totFP2,
        totFVol,
        totFGross,
        totFEjoheza,
        totFOther,
        totFNet,
      ]);

      const fWs = XLSX.utils.aoa_to_sheet(fRows);
      fWs['!cols'] = [
        { wch: 6 },
        { wch: 14 },
        { wch: 25 },
        { wch: 22 },
        { wch: 12 },
        { wch: 20 },
        { wch: 14 },
        { wch: 14 },
        { wch: 14 },
        { wch: 18 },
        { wch: 22 },
        { wch: 24 },
        { wch: 20 },
      ];
      XLSX.utils.book_append_sheet(wb, fWs, 'Monthly Beneficiaries');
    }

    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  },
};

module.exports = mccExcelService;
