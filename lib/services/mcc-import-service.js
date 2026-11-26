const XLSX = require('xlsx');

// Canonical column mapping dictionary
const COLUMN_ALIASES = {
  name: [
    'farmer name', 'collector name', "amazina y'umworozi", "amazina y'umucunda",
    'full name', 'amazina', 'farmer', 'name', 'nom', 'noms'
  ],
  code: [
    'farmer code', 'collector code', "kode y'umworozi", "kode y'umucunda",
    'farmer id', 'collector id', 'kode', 'code', 'ref', 'reference'
  ],
  phone: [
    'phone number', 'nimero ya telefoni', 'telephone', 'telefoni', 'mobile',
    'phone', 'tel', 'contact', 'cellphone'
  ],
  nationalId: [
    'national id', 'nid', 'indangamuntu', 'id number', 'national identity',
    'nimero y\'indangamuntu', 'identity'
  ],
  bankName: [
    'bank name', 'izina rya banki', 'financial institution', 'banki', 'bank', 'institution'
  ],
  accountNumber: [
    'account number', 'bank account', 'nimero ya konti', 'numero de compte',
    'acc number', 'konti', 'account', 'acc'
  ],
  collector: [
    'assigned collector', 'umucunda ashamikiyeho', 'collector name', "kode y'umucunda",
    'collector code', 'collector', 'umucunda'
  ],
  location: [
    'location', 'ahantu', 'zone', 'sector', 'akarere', 'umurenge', 'site', 'centre'
  ],
  pricePerLiter: [
    'price per liter', 'igiciro ku litiro', 'milk price', 'base price', 'igiciro', 'price'
  ],
  additionalRate: [
    'additional rate', 'bonus rate', 'inyongera', 'bonus', 'extra'
  ]
};

function normalizeHeader(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .toLowerCase()
    .replace(/[_\-–—/\\|:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectColumnKey(header) {
  const norm = normalizeHeader(header);
  if (!norm) return null;

  // 1. Exact match pass across all aliases first
  for (const [key, aliases] of Object.entries(COLUMN_ALIASES)) {
    for (const alias of aliases) {
      if (norm === alias) {
        return key;
      }
    }
  }

  // 2. Multi-word / containment match with longer aliases prioritized
  const entriesWithSortedAliases = Object.entries(COLUMN_ALIASES).flatMap(([key, aliases]) =>
    aliases.map((alias) => ({ key, alias, len: alias.length }))
  ).sort((a, b) => b.len - a.len);

  for (const { key, alias } of entriesWithSortedAliases) {
    if (alias.length < 3) continue; // avoid 1-2 char false positives
    const escaped = alias.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&');
    const wordBoundaryRegex = new RegExp(`(^|\\s)${escaped}(\\s|$)`, 'i');
    if (wordBoundaryRegex.test(norm) || norm.startsWith(alias) || norm.endsWith(alias)) {
      return key;
    }
  }

  return null;
}

// Extract rows from PDF buffer using pdfjs-dist
async function parsePdfBuffer(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const uint8 = new Uint8Array(buffer);
  const doc = await pdfjs.getDocument({ data: uint8 }).promise;

  const allLines = [];
  let hasText = false;

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();
    if (!content.items || content.items.length === 0) continue;

    hasText = true;

    // Group items by vertical position (Y coordinate) with 3pt tolerance
    const lineMap = new Map();
    for (const item of content.items) {
      const text = item.str.trim();
      if (!text) continue;

      const y = Math.round(item.transform[5]);
      // Find an existing bucket within 3 points
      let foundBucketY = null;
      for (const bucketY of lineMap.keys()) {
        if (Math.abs(bucketY - y) <= 3) {
          foundBucketY = bucketY;
          break;
        }
      }

      const targetY = foundBucketY !== null ? foundBucketY : y;
      if (!lineMap.has(targetY)) {
        lineMap.set(targetY, []);
      }
      lineMap.get(targetY).push({
        x: Math.round(item.transform[4]),
        text,
      });
    }

    // Sort lines from top of page to bottom (descending Y in PDF coordinates)
    const sortedBucketYs = Array.from(lineMap.keys()).sort((a, b) => b - a);

    for (const y of sortedBucketYs) {
      const itemsInLine = lineMap.get(y);
      // Sort items horizontally (left to right)
      itemsInLine.sort((a, b) => a.x - b.x);
      const cells = itemsInLine.map((it) => it.text);
      if (cells.length > 0) {
        allLines.push(cells);
      }
    }
  }

  if (!hasText || allLines.length === 0) {
    throw new Error(
      'This PDF contains scanned images or non-selectable text. Please upload an Excel (.xlsx) or CSV file, or use OCR.'
    );
  }

  // First line with at least 2 cells is usually the header row
  const headerIdx = allLines.findIndex((line) => line.length >= 2);
  if (headerIdx === -1) {
    throw new Error('Could not identify tabular data columns in this PDF document.');
  }

  const rawHeaders = allLines[headerIdx];
  const rawRows = allLines.slice(headerIdx + 1);

  return { rawHeaders, rawRows };
}

// Extract rows from Excel or CSV buffer
function parseExcelOrCsvBuffer(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer', raw: false, cellText: true });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) throw new Error('Uploaded spreadsheet has no sheets.');

  const ws = wb.Sheets[sheetName];
  const data = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false });

  if (!data || data.length === 0) {
    throw new Error('Spreadsheet is empty.');
  }

  // Find the header row (first row with multiple non-empty values)
  const headerIdx = data.findIndex(
    (row) => Array.isArray(row) && row.filter((c) => String(c).trim() !== '').length >= 2
  );

  if (headerIdx === -1) {
    throw new Error('Could not identify table headers in the spreadsheet.');
  }

  const rawHeaders = data[headerIdx].map((c) => String(c).trim());
  const rawRows = data.slice(headerIdx + 1).filter(
    (row) => Array.isArray(row) && row.some((c) => String(c).trim() !== '')
  );

  return { rawHeaders, rawRows };
}

const mccImportService = {
  // 1. Parse an uploaded file (Excel, CSV, or PDF) into structured preview data
  async parseFile({ buffer, filename }) {
    if (!buffer || buffer.length === 0) {
      throw new Error('Uploaded file is empty.');
    }

    const lowerName = (filename || '').toLowerCase();
    let rawHeaders = [];
    let rawRows = [];
    let detectedType = 'excel';

    if (lowerName.endsWith('.pdf')) {
      detectedType = 'pdf';
      const parsed = await parsePdfBuffer(buffer);
      rawHeaders = parsed.rawHeaders;
      rawRows = parsed.rawRows;
    } else if (lowerName.endsWith('.csv') || lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
      detectedType = lowerName.endsWith('.csv') ? 'csv' : 'excel';
      const parsed = parseExcelOrCsvBuffer(buffer);
      rawHeaders = parsed.rawHeaders;
      rawRows = parsed.rawRows;
    } else {
      // Fallback try Excel parser
      try {
        const parsed = parseExcelOrCsvBuffer(buffer);
        rawHeaders = parsed.rawHeaders;
        rawRows = parsed.rawRows;
      } catch (e) {
        throw new Error('Unsupported file format. Please upload .xlsx, .xls, .csv, or .pdf files.');
      }
    }

    // Map column indices to canonical keys
    const columnMapping = {};
    rawHeaders.forEach((h, idx) => {
      const key = detectColumnKey(h);
      if (key && columnMapping[key] === undefined) {
        columnMapping[key] = idx;
      }
    });

    // Transform raw rows into structured objects with canonical fields
    const mappedRows = rawRows.map((row, rowIdx) => {
      const getVal = (key) => {
        const colIdx = columnMapping[key];
        if (colIdx !== undefined && colIdx < row.length) {
          const v = row[colIdx];
          return v !== undefined && v !== null ? String(v).trim() : '';
        }
        return '';
      };

      // Heuristic fallback if header mapping missed name
      let nameVal = getVal('name');
      if (!nameVal && row.length > 0) {
        // If first or second column is non-numeric text, guess it's the name
        const candidate = String(row[1] || row[0] || '').trim();
        if (candidate && !/^\d+$/.test(candidate) && candidate.length > 2) {
          nameVal = candidate;
        }
      }

      // Phone formatting: if Excel/CSV stripped leading 0 from 9-digit Rwandan phone (e.g. 788123456 -> 0788123456)
      let phoneVal = getVal('phone');
      if (/^7\d{8}$/.test(phoneVal)) {
        phoneVal = `0${phoneVal}`;
      }

      return {
        _tempId: `row-${rowIdx + 1}`,
        rawIndex: rowIdx + 1,
        name: nameVal,
        code: getVal('code') || '',
        phone: phoneVal,
        nationalId: getVal('nationalId') || '',
        bankName: getVal('bankName') || 'BK',
        accountNumber: getVal('accountNumber') || '',
        collector: getVal('collector') || '',
        location: getVal('location') || '',
        pricePerLiter: getVal('pricePerLiter') || '',
        additionalRate: getVal('additionalRate') || '',
      };
    });

    return {
      filename,
      detectedType,
      totalRows: mappedRows.length,
      headers: rawHeaders,
      columnMapping,
      rows: mappedRows,
    };
  },

  // 2. Validate a list of farmers against database records & rules
  validateFarmers({ farmers = [], collectors = [], existingFarmers = [], defaultCollectorId = null }) {
    const collectorMap = new Map();
    collectors.forEach((c) => {
      collectorMap.set(String(c.id), c);
      if (c.collectorCode) collectorMap.set(c.collectorCode.toUpperCase(), c);
      if (c.name) collectorMap.set(c.name.toLowerCase().trim(), c);
    });

    const existingNameCollectorSet = new Set(
      existingFarmers.map((f) => `${f.name.toLowerCase().trim()}::${f.mccCollectorId}`)
    );
    const existingCodeSet = new Set(
      existingFarmers.filter((f) => f.farmerCode).map((f) => f.farmerCode.toUpperCase().trim())
    );

    const seenCodesInBatch = new Set();
    const seenNamesInBatch = new Set();

    const validatedRows = farmers.map((f, idx) => {
      const errors = [];
      const warnings = [];

      // Name validation
      const name = (f.name || '').trim();
      if (!name) {
        errors.push("Izina ry'umworozi rirakenewe (Farmer name is required).");
      }

      // Collector resolution
      let assignedCollectorId = f.mccCollectorId ? Number(f.mccCollectorId) : null;
      let assignedCollectorName = '';

      if (!assignedCollectorId && f.collector) {
        const queryStr = String(f.collector).trim();
        const matched = collectorMap.get(queryStr) ||
          collectorMap.get(queryStr.toUpperCase()) ||
          collectorMap.get(queryStr.toLowerCase());
        if (matched) {
          assignedCollectorId = Number(matched.id);
          assignedCollectorName = matched.name;
        }
      }

      if (!assignedCollectorId && defaultCollectorId) {
        assignedCollectorId = Number(defaultCollectorId);
        const defCol = collectors.find((c) => Number(c.id) === assignedCollectorId);
        if (defCol) assignedCollectorName = defCol.name;
      }

      if (!assignedCollectorId) {
        errors.push("Hitamo umucunda ashamikiyeho (Assigned collector is required).");
      } else if (!assignedCollectorName) {
        const found = collectors.find((c) => Number(c.id) === assignedCollectorId);
        assignedCollectorName = found ? found.name : `Collector #${assignedCollectorId}`;
      }

      // Farmer Code
      let code = (f.code || f.farmerCode || '').trim().toUpperCase();
      if (!code) {
        code = `FAR-${String(1001 + idx)}`;
        warnings.push(`Kode yongerewemo mu buryo bwikora (${code}).`);
      } else {
        if (existingCodeSet.has(code)) {
          errors.push(`Kode '${code}' isanzwe ikoreshwa n'undi mworozi.`);
        }
        if (seenCodesInBatch.has(code)) {
          errors.push(`Kode '${code}' yisubiyemo muri iyi dosiye.`);
        }
      }
      seenCodesInBatch.add(code);

      // Duplicate check (Same Name + Same Collector)
      const nameColKey = `${name.toLowerCase()}::${assignedCollectorId}`;
      let isDuplicate = false;
      if (existingNameCollectorSet.has(nameColKey)) {
        isDuplicate = true;
        warnings.push(`Uyu mworozi asanzwe yanditse kuri uyu mucunda.`);
      }
      if (seenNamesInBatch.has(nameColKey)) {
        isDuplicate = true;
        warnings.push(`Uyu mworozi yisubiyemo inshuro zirenze imwe muri iyi dosiye.`);
      }
      seenNamesInBatch.add(nameColKey);

      // Phone format validation (if provided)
      const phone = (f.phone || '').trim();
      if (phone && !/^(\+?25)?07\d{8}$/.test(phone.replace(/[\s\-]/g, ''))) {
        warnings.push(`Telefoni '${phone}' ishobora kuba itari mu miterere nyayo (Urugero: 078xxxxxxx).`);
      }

      // National ID check (if provided)
      const nationalId = (f.nationalId || '').trim();
      if (nationalId && !/^\d{16}$/.test(nationalId.replace(/[\s\-]/g, ''))) {
        warnings.push(`Indangamuntu igomba kuba igizwe n'imibare 16.`);
      }

      const isValid = errors.length === 0;

      return {
        ...f,
        name,
        farmerCode: code,
        mccCollectorId: assignedCollectorId,
        collectorName: assignedCollectorName,
        phone: phone || null,
        nationalId: nationalId || null,
        bankName: f.bankName ? f.bankName.trim() : 'BK',
        accountNumber: f.accountNumber ? f.accountNumber.trim() : null,
        isValid,
        isDuplicate,
        errors,
        warnings,
      };
    });

    const validCount = validatedRows.filter((r) => r.isValid && !r.isDuplicate).length;
    const duplicateCount = validatedRows.filter((r) => r.isDuplicate).length;
    const errorCount = validatedRows.filter((r) => !r.isValid).length;

    return {
      total: validatedRows.length,
      validCount,
      duplicateCount,
      errorCount,
      rows: validatedRows,
    };
  },

  // 3. Validate a list of collectors for bulk registration
  validateCollectors({ collectors = [], existingCollectors = [] }) {
    const existingCodeSet = new Set(
      existingCollectors.filter((c) => c.collectorCode).map((c) => c.collectorCode.toUpperCase().trim())
    );
    const existingNameSet = new Set(
      existingCollectors.map((c) => c.name.toLowerCase().trim())
    );

    const seenCodes = new Set();
    const seenNames = new Set();

    const validatedRows = collectors.map((c, idx) => {
      const errors = [];
      const warnings = [];

      const name = (c.name || '').trim();
      if (!name) {
        errors.push("Izina ry'umucunda rirakenewe (Collector name is required).");
      } else if (existingNameSet.has(name.toLowerCase())) {
        warnings.push(`Umucunda witwa '${name}' asanzwe yanditse.`);
      }

      let code = (c.code || c.collectorCode || '').trim().toUpperCase();
      if (!code) {
        code = `COL-${String(101 + idx)}`;
        warnings.push(`Kode yongerewemo mu buryo bwikora (${code}).`);
      } else {
        if (existingCodeSet.has(code)) {
          errors.push(`Kode '${code}' isanzwe ikoreshwa.`);
        }
        if (seenCodes.has(code)) {
          errors.push(`Kode '${code}' yisubiyemo muri iyi dosiye.`);
        }
      }
      seenCodes.add(code);
      if (name) seenNames.add(name.toLowerCase());

      const phone = (c.phone || '').trim();
      if (phone && !/^(\+?25)?07\d{8}$/.test(phone.replace(/[\s\-]/g, ''))) {
        warnings.push(`Telefoni '${phone}' ishobora kuba idatunganye.`);
      }

      const isValid = errors.length === 0;

      return {
        ...c,
        name,
        collectorCode: code,
        phone: phone || null,
        nationalId: c.nationalId ? c.nationalId.trim() : null,
        bankName: c.bankName ? c.bankName.trim() : 'BK',
        accountNumber: c.accountNumber ? c.accountNumber.trim() : null,
        location: c.location ? c.location.trim() : null,
        customPricePerLiter: c.pricePerLiter ? Number(c.pricePerLiter) : null,
        customAdditionalRate: c.additionalRate ? Number(c.additionalRate) : null,
        isValid,
        errors,
        warnings,
      };
    });

    const validCount = validatedRows.filter((r) => r.isValid).length;
    const errorCount = validatedRows.filter((r) => !r.isValid).length;

    return {
      total: validatedRows.length,
      validCount,
      errorCount,
      rows: validatedRows,
    };
  },
};

module.exports = mccImportService;
