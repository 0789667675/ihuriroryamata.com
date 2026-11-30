import React, { useState, useEffect, useMemo } from 'react';
import { MCCOrgSettings, formatRwf, formatLiters } from './mcc-types';
import { downloadReportFile } from '@/lib/utils/safe-download';

interface MCCReportsProps {
  settings?: MCCOrgSettings | null;
  onNavigateTab?: (tab: string) => void;
  lang?: 'rw' | 'en';
  language?: 'rw' | 'en';
}

export default function MCCReports({ settings, onNavigateTab, lang, language }: MCCReportsProps) {
  const currentLang = language || lang || 'rw';
  const isEn = currentLang === 'en';

  const [now] = useState(new Date());
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [periodType, setPeriodType] = useState<'first-half' | 'second-half' | 'monthly'>('first-half');

  // Sub-tabs: 'individual' (Individual Collector Report) vs 'consolidated' (Overall MCC Consolidated)
  const [activeSection, setActiveSection] = useState<'individual' | 'consolidated'>('individual');

  // Overall report data and individual collector data
  const [summaryData, setSummaryData] = useState<any>(null);
  const [individualData, setIndividualData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [individualLoading, setIndividualLoading] = useState(false);

  // Collector selection & search
  const [selectedCollectorId, setSelectedCollectorId] = useState<number | null>(null);
  const [collectorSearch, setCollectorSearch] = useState('');

  // Pagination for farmers in Individual Collector Report
  const [farmerPage, setFarmerPage] = useState(1);
  const [farmerPageSize, setFarmerPageSize] = useState(10);

  // Pagination for collectors in Consolidated Overview
  const [collectorPage, setCollectorPage] = useState(1);
  const [collectorPageSize, setCollectorPageSize] = useState(10);
  const [expandedDrawerCollectorId, setExpandedDrawerCollectorId] = useState<number | null>(null);

  // Feedback and download status
  const [downloadingDoc, setDownloadingDoc] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const [loadError, setLoadError] = useState('');

  // 1. Fetch Consolidated Summary Data whenever periodType, year, or month changes
  const loadSummaryData = async () => {
    try {
      setLoading(true);
      setLoadError('');
      const res = await fetch(`/api/mcc/reports?periodType=${periodType}&year=${year}&month=${month}`, {
        credentials: 'include',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to load MCC reports.' : 'Ntibyakunze gushaka raporo za MCC.'));
      }
      const data = await res.json();
      setSummaryData(data);
      const collectors = data?.collectors || [];
      if (collectors.length > 0) {
        if (!selectedCollectorId || !collectors.some((c: any) => c.collectorId === selectedCollectorId)) {
          setSelectedCollectorId(collectors[0].collectorId);
        }
      }
    } catch (err: any) {
      console.error('Failed to load MCC reports data:', err);
      setLoadError(err?.message || (isEn ? 'Failed to load MCC reports.' : 'Ntibyakunze gushaka raporo za MCC.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSummaryData();
  }, [periodType, year, month]);

  // 2. Fetch Individual Collector Ukwezi Data whenever selectedCollectorId changes
  const loadIndividualData = async (colId: number) => {
    try {
      setIndividualLoading(true);
      const res = await fetch(
        `/api/mcc/reports?periodType=${periodType}&year=${year}&month=${month}&collectorId=${colId}`,
        { credentials: 'include' }
      );
      if (res.ok) {
        const data = await res.json();
        setIndividualData(data);
        setFarmerPage(1); // Reset farmer pagination
      }
    } catch (err) {
      console.error('Failed to load individual collector report:', err);
    } finally {
      setIndividualLoading(false);
    }
  };

  useEffect(() => {
    if (selectedCollectorId) {
      loadIndividualData(selectedCollectorId);
    } else {
      setIndividualData(null);
    }
  }, [selectedCollectorId, periodType, year, month]);

  // Document download handlers with safe non-overwriting filenames and progress feedback
  const triggerDownload = async (
    url: string,
    label: string,
    expectedType: 'pdf' | 'excel',
    fallbackFilename: string,
  ) => {
    await downloadReportFile({
      url,
      key: `${expectedType}:${url}`,
      fallbackFilename,
      expectedType,
      lang: currentLang,
      onStart: () => {
        setDownloadingDoc(label);
        setDownloadError('');
        setStatusMessage(
          isEn
            ? `Preparing official document (${label}). Please wait...`
            : `Dosiye yemejwe (${label}) iri gutegurwa. Tegereza gato...`
        );
      },
      onSuccess: (filename) => {
        setStatusMessage(
          isEn
            ? `Document downloaded safely as ${filename}.`
            : `Dosiye yabitswe neza nka ${filename}.`
        );
        window.setTimeout(() => setStatusMessage(null), 5000);
      },
      onError: (msg) => {
        setStatusMessage(null);
        setDownloadError(msg);
      },
      onFinally: () => {
        setDownloadingDoc(null);
      },
    });
  };

  const downloadIndividualPdf = (colId: number) => {
    const url = `/api/mcc/pdf?documentType=individual_collector_report&periodType=${periodType}&year=${year}&month=${month}&collectorId=${colId}`;
    void triggerDownload(
      url,
      isEn ? 'Individual Collector PDF' : 'Raporo y\'Umucunda (PDF)',
      'pdf',
      `Ukwezi-Collector-${colId}-${year}-${month}-${periodType}.pdf`,
    );
  };

  const downloadIndividualExcel = (colId: number) => {
    const url = `/api/mcc/excel?documentType=individual_collector_report&periodType=${periodType}&year=${year}&month=${month}&collectorId=${colId}`;
    void triggerDownload(
      url,
      isEn ? 'Individual Collector Excel' : 'Raporo y\'Umucunda (Excel)',
      'excel',
      `Ukwezi-Collector-${colId}-${year}-${month}-${periodType}.xlsx`,
    );
  };

  const downloadOverallPdf = () => {
    const url = `/api/mcc/pdf?documentType=overall_collectors_report&periodType=${periodType}&year=${year}&month=${month}`;
    void triggerDownload(
      url,
      isEn ? 'Overall MCC Consolidated PDF' : 'Raporo Rusange y\'Ikigo (PDF)',
      'pdf',
      `MCC-Overall-Ukwezi-${year}-${month}-${periodType}.pdf`,
    );
  };

  const downloadOverallExcel = () => {
    const url = `/api/mcc/excel?documentType=overall_collectors_report&periodType=${periodType}&year=${year}&month=${month}`;
    void triggerDownload(
      url,
      isEn ? 'Overall MCC Consolidated Excel' : 'Raporo Rusange y\'Ikigo (Excel)',
      'excel',
      `MCC-Overall-Ukwezi-${year}-${month}-${periodType}.xlsx`,
    );
  };

  // Collectors filtering
  const allCollectors: any[] = summaryData?.collectors || [];
  const filteredCollectors = useMemo(() => {
    if (!collectorSearch.trim()) return allCollectors;
    const q = collectorSearch.toLowerCase();
    return allCollectors.filter((c) => {
      const name = (c.collectorName || c.name || '').toLowerCase();
      const code = (c.collectorCode || '').toLowerCase();
      const phone = (c.phone || '').toLowerCase();
      return name.includes(q) || code.includes(q) || phone.includes(q);
    });
  }, [allCollectors, collectorSearch]);

  // Paginated Collectors for Consolidated Overview
  const paginatedCollectors = useMemo(() => {
    const start = (collectorPage - 1) * collectorPageSize;
    return filteredCollectors.slice(start, start + collectorPageSize);
  }, [filteredCollectors, collectorPage, collectorPageSize]);

  const totalCollectorPages = Math.max(1, Math.ceil(filteredCollectors.length / collectorPageSize));

  // Current selected collector details
  const currentCollector = individualData?.collector || allCollectors.find((c) => c.collectorId === selectedCollectorId);
  const assignedFarmers: any[] = individualData?.farmers || [];

  // Paginated Farmers for Individual Report
  const paginatedFarmers = useMemo(() => {
    const start = (farmerPage - 1) * farmerPageSize;
    return assignedFarmers.slice(start, start + farmerPageSize);
  }, [assignedFarmers, farmerPage, farmerPageSize]);

  const totalFarmerPages = Math.max(1, Math.ceil(assignedFarmers.length / farmerPageSize));

  return (
    <div className="mcc-container">
      {/* 1. Header Toolbar & Accounting Period Selector */}
      <div className="mcc-card" style={{ padding: '16px 20px', marginBottom: '16px' }}>
        <div className="mcc-card-header-row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div className="mcc-badge mcc-badge-primary" style={{ marginBottom: '4px' }}>
              {isEn ? 'MCC UKWEZI REPORTING WORKSPACE' : 'IBARURAMARI RY\'UKWEZI RY\'IKUSANYIRIZO'}
            </div>
            <h1 className="mcc-card-title" style={{ fontSize: '18px', margin: 0 }}>
              {isEn ? 'Ukwezi Accounting & Official Reports' : 'Raporo z\'Ubwishyu bw\'Ukwezi n\'Aborozi'}
            </h1>
            <p className="mcc-card-subtitle" style={{ margin: '4px 0 0 0', fontSize: '12.5px' }}>
              {isEn
                ? 'Independent collector calculations, statutory Ejoheza (50 RWF/L), assigned farmer register, and multi-page reconciled reports.'
                : 'Ibaruramari ryigenga ry\'umucunda n\'iry\'aborozi bashamikiyeho, Ejoheza ya 50 RWF/L, na raporo ziboneye z\'amapaji menshi.'}
            </p>
          </div>

          {/* Export Actions for Consolidated MCC */}
          <div className="mcc-hero-actions">
            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              onClick={downloadOverallPdf}
              disabled={Boolean(downloadingDoc)}
              title={isEn ? 'Generate complete multi-page MCC consolidated PDF' : 'Gukuramo Raporo Rusange y\'Amapaji Menshi (PDF)'}
            >
              {downloadingDoc?.includes('Overall MCC Consolidated PDF') || downloadingDoc?.includes('Raporo Rusange y\'Ikigo (PDF)')
                ? (isEn ? 'Preparing PDF...' : 'PDF irakorwa...')
                : `📄 ${isEn ? 'Overall Report (PDF)' : 'Raporo Rusange (PDF)'}`}
            </button>
            <button
              type="button"
              className="mcc-btn mcc-btn-secondary"
              onClick={downloadOverallExcel}
              disabled={Boolean(downloadingDoc)}
              title={isEn ? 'Generate complete MCC multi-sheet Excel workbook' : 'Gukuramo Raporo Rusange y\'Imbonerahamwe (Excel)'}
            >
              {downloadingDoc?.includes('Overall MCC Consolidated Excel') || downloadingDoc?.includes('Raporo Rusange y\'Ikigo (Excel)')
                ? (isEn ? 'Preparing Excel...' : 'Excel irakorwa...')
                : `📊 ${isEn ? 'Overall Workbook (Excel)' : 'Raporo Rusange (Excel)'}`}
            </button>
          </div>
        </div>

        {/* Period Selector Controls */}
        <div className="mcc-toolbar-row" style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid #e2e8f0' }}>
          <div className="mcc-period-group" style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            <label className="mcc-label" style={{ fontWeight: 600, color: '#1e293b' }}>
              {isEn ? 'Accounting Period:' : 'Igihe cy\'Ibaruramari:'}
            </label>
            <select
              className="mcc-select"
              value={periodType}
              onChange={(e) => setPeriodType(e.target.value as any)}
              style={{ fontWeight: 600, color: '#105a78', minWidth: '170px' }}
            >
              <option value="first-half">{isEn ? 'Period 1 (1–15)' : 'Icyiciro cya 1 (1–15)'}</option>
              <option value="second-half">{isEn ? 'Period 2 (16–End)' : 'Icyiciro cya 2 (16–Impera)'}</option>
              <option value="monthly">{isEn ? 'Full Month (1–End)' : 'Ukwezi Kose (Kuzuye)'}</option>
            </select>

            <select
              className="mcc-select"
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => (
                <option key={m} value={m}>
                  {isEn ? `Month ${m}` : `Ukwezi ${m}`}
                </option>
              ))}
            </select>

            <select
              className="mcc-select"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            >
              {[2025, 2026, 2027].map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>

          {/* Report generation status indicator */}
          {statusMessage && (
            <div className="mcc-feedback-banner mcc-feedback-banner-info" style={{ padding: '4px 10px', margin: 0 }}>
              <span>{statusMessage}</span>
            </div>
          )}
        </div>

        {(loadError || downloadError) && (
          <div className="mcc-alert-danger" style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>{downloadError || loadError}</span>
            <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" onClick={downloadError ? () => setDownloadError('') : loadSummaryData}>
              {downloadError ? (isEn ? 'Dismiss' : 'Funga') : (isEn ? 'Retry' : 'Ongera ugerageze')}
            </button>
          </div>
        )}
      </div>

      {/* 2. Compact 6-Stat Overview Row (Always accessible, concise summary) */}
      <div className="mcc-grid mcc-grid-6" style={{ marginBottom: '16px' }}>
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'TOTAL MILK (L)' : 'AMATA YOSE (L)'}</div>
          <div className="mcc-stat-value">{formatLiters(summaryData?.totalVolume)}</div>
          <div className="mcc-stat-meta">{isEn ? 'Valid recorded volume' : 'Litiro zemejwe'}</div>
        </div>

        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'GROSS VALUE' : 'AGACIRO MBISI (RWF)'}</div>
          <div className="mcc-stat-value">{formatRwf(summaryData?.totalGross)}</div>
          <div className="mcc-stat-meta">{isEn ? 'Before statutory deductions' : 'Mbere y\'ibikurwamo'}</div>
        </div>

        <div className="mcc-card mcc-stat-card" style={{ borderLeft: '4px solid #1681ab', background: '#f0f9fd' }}>
          <div className="mcc-stat-label" style={{ color: '#105a78', fontWeight: 700 }}>
            EJOHEZA (50 RWF/L)
          </div>
          <div className="mcc-stat-value" style={{ color: '#105a78' }}>
            {formatRwf(summaryData?.totalEjoheza !== undefined ? summaryData.totalEjoheza : ((summaryData?.totalVolume || 0) * 50))}
          </div>
          <div className="mcc-stat-meta" style={{ color: '#0369a1' }}>
            {isEn ? '50 RWF/L per valid entity' : '50 RWF/L kuri buri muntu'}
          </div>
        </div>

        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'OTHER DEDUCTIONS' : 'IBINDI BIKURWAMO'}</div>
          <div className="mcc-stat-value mcc-text-warning">{formatRwf(summaryData?.totalOtherDeductions)}</div>
          <div className="mcc-stat-meta">{isEn ? 'Transport, vet, loan' : 'Urugendo, imiti, inguzanyo'}</div>
        </div>

        <div className="mcc-card mcc-stat-card mcc-stat-card-highlight">
          <div className="mcc-stat-label">{isEn ? 'NET PAYABLE (RWF)' : 'AYISHYURWA / NET'}</div>
          <div className="mcc-stat-value">{formatRwf(summaryData?.totalNet)}</div>
          <div className="mcc-stat-meta">{isEn ? 'Final payable payroll' : 'Ubwishyu bw\'abacunda'}</div>
        </div>

        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'COLLECTORS / FARMERS' : 'ABACUNDA / ABOROZI'}</div>
          <div className="mcc-stat-value" style={{ fontSize: '18px' }}>
            {allCollectors.length} / {summaryData?.farmers?.length ?? summaryData?.totalFarmersCount ?? '—'}
          </div>
          <div className="mcc-stat-meta">{isEn ? 'Active entities this period' : 'Abagejeje amata muri iki gihe'}</div>
        </div>
      </div>

      {/* 3. Sub-Tabs: Individual Collector Report vs Consolidated MCC Overview */}
      <div className="mcc-tabs-nav" style={{ marginBottom: '16px' }}>
        <button
          type="button"
          className={`mcc-tab-pill ${activeSection === 'individual' ? 'active' : ''}`}
          onClick={() => setActiveSection('individual')}
        >
          👤 {isEn ? 'Individual Collector Report' : 'Raporo y\'Umucunda Ku Giti Cye'}
        </button>
        <button
          type="button"
          className={`mcc-tab-pill ${activeSection === 'consolidated' ? 'active' : ''}`}
          onClick={() => setActiveSection('consolidated')}
        >
          📋 {isEn ? 'Consolidated MCC Overview' : 'Incamake y\'Ikigo Cyose (Abacunda Bose)'}
        </button>
      </div>

      {/* =========================================================================
          TAB 1: INDIVIDUAL COLLECTOR REPORT
          ========================================================================= */}
      {activeSection === 'individual' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Searchable Collector Selector Bar */}
          <div className="mcc-card" style={{ padding: '14px 18px' }}>
            <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '10px' }}>
              <label className="mcc-label" style={{ fontWeight: 600 }}>
                {isEn ? 'Search & Select Collector:' : 'Hitamo Umucunda Ushaka Kureba:'}
              </label>
              <input
                type="text"
                className="mcc-input"
                placeholder={isEn ? 'Search collector by name, code, phone...' : 'Shakisha umucunda mu mazina, kode, telefoni...'}
                value={collectorSearch}
                onChange={(e) => setCollectorSearch(e.target.value)}
                style={{ width: 'min(280px, 100%)', maxWidth: '100%' }}
              />
              <span style={{ fontSize: '12px', color: '#64748b' }}>
                {isEn ? `Found ${filteredCollectors.length} collectors` : `Habonetse abacunda ${filteredCollectors.length}`}
              </span>
            </div>

            {/* Quick selector chips (Scrollable horizontal bar) */}
            <div className="mcc-collector-chips">
              {filteredCollectors.map((col) => {
                const isSelected = col.collectorId === selectedCollectorId;
                return (
                  <button
                    key={col.collectorId}
                    type="button"
                    className={`mcc-collector-chip ${isSelected ? 'active' : ''}`}
                    onClick={() => setSelectedCollectorId(col.collectorId)}
                  >
                    <span>{col.collectorCode}</span> · <strong>{col.collectorName || col.name}</strong>
                    {col.assignedFarmersCount !== undefined && (
                      <span style={{ opacity: 0.85, fontSize: '11px', marginLeft: '4px' }}>
                        ({col.assignedFarmersCount} {isEn ? 'farmers' : 'aborozi'})
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Current Collector Profile & Financial Calculations Card */}
          {currentCollector ? (
            <div className="mcc-card" style={{ padding: '16px 20px' }}>
              <div className="mcc-card-header-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span className="mcc-code-pill" style={{ fontSize: '13px', padding: '3px 8px' }}>
                      {currentCollector.collectorCode}
                    </span>
                    <h2 className="mcc-card-title" style={{ fontSize: '17px', margin: 0, color: '#105a78' }}>
                      {currentCollector.collectorName || currentCollector.name}
                    </h2>
                  </div>
                  <p style={{ margin: '6px 0 0 0', fontSize: '12.5px', color: '#475569' }}>
                    <strong>{isEn ? 'Phone:' : 'Tel:'}</strong> {currentCollector.phone || '—'} ·{' '}
                    <strong>{isEn ? 'National ID:' : 'Indangamuntu:'}</strong> {currentCollector.nationalId || '—'} ·{' '}
                    <strong>{isEn ? 'Bank:' : 'Banki:'}</strong> {currentCollector.bankName || 'BK'} ({currentCollector.accountNumber || '—'})
                  </p>
                </div>

                {/* Individual Export Actions */}
                <div className="mcc-hero-actions">
                  <button
                    type="button"
                    className="mcc-btn mcc-btn-primary"
                    onClick={() => downloadIndividualPdf(currentCollector.collectorId)}
                    disabled={Boolean(downloadingDoc)}
                    title={isEn ? 'Download A4 Landscape Multi-Page PDF' : 'Kurohamo Raporo y\'Ukwezi (PDF)'}
                  >
                    {downloadingDoc?.includes('Individual Collector PDF') || downloadingDoc?.includes('Raporo y\'Umucunda (PDF)')
                      ? (isEn ? 'Preparing PDF...' : 'PDF irakorwa...')
                      : `📄 ${isEn ? 'Collector Report (PDF)' : 'Gukuramo PDF'}`}
                  </button>
                  <button
                    type="button"
                    className="mcc-btn mcc-btn-secondary"
                    onClick={() => downloadIndividualExcel(currentCollector.collectorId)}
                    disabled={Boolean(downloadingDoc)}
                    title={isEn ? 'Download Excel Workbook (Summary + Assigned Farmers)' : 'Kurohamo Imbonerahamwe (Excel)'}
                  >
                    {downloadingDoc?.includes('Individual Collector Excel') || downloadingDoc?.includes('Raporo y\'Umucunda (Excel)')
                      ? (isEn ? 'Preparing Excel...' : 'Excel irakorwa...')
                      : `📊 ${isEn ? 'Collector Workbook (Excel)' : 'Gukuramo Excel'}`}
                  </button>
                </div>
              </div>

              {/* 5 Mini KPI boxes for Collector's Own Calculations */}
              <div className="mcc-grid mcc-grid-5" style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid #e2e8f0' }}>
                <div style={{ background: '#f8fafc', padding: '10px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 600, color: '#64748b' }}>
                    {isEn ? 'COLLECTOR MILK (L)' : 'AMATA Y\'UMUCUNDA'}
                  </div>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: '#1e293b', marginTop: '2px' }}>
                    {formatLiters(currentCollector.totalLiters)}
                  </div>
                  <div style={{ fontSize: '10.5px', color: '#94a3b8' }}>
                    {currentCollector.deliveryDaysCount ?? '—'} {isEn ? 'days recorded' : 'iminsi yamata'}
                  </div>
                </div>

                <div style={{ background: '#f8fafc', padding: '10px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 600, color: '#64748b' }}>
                    {isEn ? 'GROSS PAYABLE' : 'AGACIRO MBISI (GROSS)'}
                  </div>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: '#1e293b', marginTop: '2px' }}>
                    {formatRwf(currentCollector.grossAmount)}
                  </div>
                  <div style={{ fontSize: '10.5px', color: '#94a3b8' }}>
                    {currentCollector.pricePerLiter || 400} RWF/L
                  </div>
                </div>

                <div style={{ background: '#f0f9fd', padding: '10px', borderRadius: '6px', border: '1px solid #bae6fd' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#0369a1' }}>
                    EJOHEZA (50 RWF/L)
                  </div>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: '#0369a1', marginTop: '2px' }}>
                    {formatRwf(currentCollector.ejohezaAmount !== undefined ? currentCollector.ejohezaAmount : ((currentCollector.totalLiters || 0) * 50))}
                  </div>
                  <div style={{ fontSize: '10.5px', color: '#0284c7' }}>
                    {isEn ? 'Independent deduction' : 'Ikurwa ku mucunda'}
                  </div>
                </div>

                <div style={{ background: '#f8fafc', padding: '10px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 600, color: '#64748b' }}>
                    {isEn ? 'OTHER DEDUCTIONS' : 'IBINDI BIKURWAMO'}
                  </div>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: '#d97706', marginTop: '2px' }}>
                    {formatRwf(currentCollector.otherDeductionsAmount)}
                  </div>
                  <div style={{ fontSize: '10.5px', color: '#94a3b8' }}>
                    {isEn ? 'Direct collector items' : 'Iby\'umucunda bitari Ejoheza'}
                  </div>
                </div>

                <div style={{ background: '#105a78', padding: '10px', borderRadius: '6px', color: '#ffffff' }}>
                  <div style={{ fontSize: '10.5px', fontWeight: 600, color: '#e0f2fe' }}>
                    {isEn ? 'NET PAYABLE' : 'AYISHYURWA / NET'}
                  </div>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: '#ffffff', marginTop: '2px' }}>
                    {formatRwf(currentCollector.netAmount)}
                  </div>
                  <div style={{ fontSize: '10.5px', color: '#bae6fd' }}>
                    {isEn ? 'Status: Draft/Approved' : `Imiterere: ${currentCollector.paymentStatus || 'Draft'}`}
                  </div>
                </div>
              </div>

              {/* Financial Integrity Declaration Notice */}
              <div style={{ marginTop: '12px', padding: '8px 12px', background: '#f1f5f9', borderRadius: '6px', fontSize: '11px', color: '#475569' }}>
                ℹ️ <strong>{isEn ? 'Accounting Integrity Notice:' : 'Icyitonderwa cy\'Ubunyangamugayo:'}</strong>{' '}
                {isEn
                  ? 'Farmer deductions are NEVER charged to collector payroll. Independent statutory Ejoheza (50 RWF/L) applied to each valid individual entity.'
                  : 'Ibyakuwe ku borozi ntibyiyongera ku mushahara w\'umucunda. Ejoheza ni 50 RWF/L kuri buri muntu ku giti cye nta kuvanga imibare.'}
              </div>
            </div>
          ) : (
            <div className="mcc-card" style={{ padding: '30px', textAlign: 'center' }}>
              <p style={{ color: '#64748b', margin: 0 }}>
                {isEn ? 'Please select a collector from above to view their Ukwezi report.' : 'Hitamo umucunda haruguru kugira ngo ubone raporo ye y\'ukwezi.'}
              </p>
            </div>
          )}

          {/* Assigned Farmers Table with Compact Pagination */}
          {currentCollector && (
            <div className="mcc-card" style={{ padding: '16px 20px' }}>
              <div className="mcc-card-header-row" style={{ alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <h3 className="mcc-card-title" style={{ fontSize: '15px', margin: 0 }}>
                    {isEn
                      ? `Assigned Farmers Register (${assignedFarmers.length} farmers)`
                      : `Aborozi Bashamikiye kuri uyu Mucunda (${assignedFarmers.length})`}
                  </h3>
                  <p className="mcc-card-subtitle" style={{ margin: '2px 0 0 0', fontSize: '12px' }}>
                    {isEn
                      ? 'Detailed breakdown of milk deliveries and statutory calculations per farmer. Paginated for clean presentation.'
                      : 'Litiro n\'ibaruramari rya buri mworozi ku giti cye ryagabanyijwemo amapaji kugira ngo byorohereze gusoma.'}
                  </p>
                </div>

                {/* Pagination Controls */}
                {assignedFarmers.length > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span className="mcc-pagination-info" style={{ fontSize: '12px', color: '#64748b' }}>
                      {Math.min((farmerPage - 1) * farmerPageSize + 1, assignedFarmers.length)}–
                      {Math.min(farmerPage * farmerPageSize, assignedFarmers.length)} {isEn ? 'of' : 'kuri'} {assignedFarmers.length}
                    </span>
                    <div className="mcc-pagination-controls">
                      <button
                        type="button"
                        className="mcc-pagination-btn"
                        onClick={() => setFarmerPage((p) => Math.max(1, p - 1))}
                        disabled={farmerPage <= 1}
                      >
                        ◀ {isEn ? 'Prev' : 'Mbere'}
                      </button>
                      {Array.from({ length: totalFarmerPages }, (_, i) => i + 1).slice(0, 5).map((p) => (
                        <button
                          key={p}
                          type="button"
                          className={`mcc-pagination-btn ${farmerPage === p ? 'active' : ''}`}
                          onClick={() => setFarmerPage(p)}
                        >
                          {p}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="mcc-pagination-btn"
                        onClick={() => setFarmerPage((p) => Math.min(totalFarmerPages, p + 1))}
                        disabled={farmerPage >= totalFarmerPages}
                      >
                        {isEn ? 'Next' : 'Komeza'} ▶
                      </button>
                    </div>
                    <select
                      className="mcc-select"
                      value={farmerPageSize}
                      onChange={(e) => {
                        setFarmerPageSize(Number(e.target.value));
                        setFarmerPage(1);
                      }}
                      style={{ padding: '2px 6px', fontSize: '12px' }}
                    >
                      <option value={10}>10 / page</option>
                      <option value={25}>25 / page</option>
                      <option value={50}>50 / page</option>
                    </select>
                  </div>
                )}
              </div>

              {individualLoading ? (
                <div className="mcc-loading">{isEn ? 'Loading assigned farmers data...' : 'Turimo gushaka aborozi bashamikiyeho...'}</div>
              ) : assignedFarmers.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontStyle: 'italic', background: '#f8fafc', borderRadius: '6px' }}>
                  {isEn
                    ? 'No assigned farmers recorded for this collector in this period.'
                    : 'Nta borozi bashamikiye kuri uyu mucunda banditswe muri iki gihe.'}
                </div>
              ) : (
                <div className="mcc-table-wrapper">
                  <table className="mcc-table">
                    <thead>
                      <tr>
                        <th style={{ width: '36px' }}>#</th>
                        <th>{isEn ? 'Farmer Code' : 'Kode'}</th>
                        <th>{isEn ? 'Farmer Name' : 'Umworozi'}</th>
                        <th>{isEn ? 'Phone' : 'Telefoni'}</th>
                        <th>{isEn ? 'Bank & Account' : 'Banki na Konti'}</th>
                        <th style={{ textAlign: 'right' }}>{isEn ? 'Morning (L)' : 'Igitondo'}</th>
                        <th style={{ textAlign: 'right' }}>{isEn ? 'Evening (L)' : 'Umugoroba'}</th>
                        <th style={{ textAlign: 'right' }}>{isEn ? 'Total (L)' : 'Litiro (L)'}</th>
                        <th style={{ textAlign: 'right' }}>{isEn ? 'Rate' : 'Igiciro'}</th>
                        <th style={{ textAlign: 'right' }}>{isEn ? 'Gross (RWF)' : 'Mbisi'}</th>
                        <th style={{ textAlign: 'right', background: '#eaf4f8', color: '#105a78' }}>Ejoheza (50)</th>
                        <th style={{ textAlign: 'right' }}>{isEn ? 'Other Ded.' : 'Ibindi'}</th>
                        <th style={{ textAlign: 'right' }}>{isEn ? 'Net Payable' : 'Ayishyurwa'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedFarmers.map((f, idx) => {
                        const globalIdx = (farmerPage - 1) * farmerPageSize + idx + 1;
                        const ejoheza = f.ejohezaAmount !== undefined ? f.ejohezaAmount : ((f.totalLiters || 0) * 50);
                        const otherDed = f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, Number(f.deductionsAmount || 0) - ejoheza);

                        return (
                          <tr key={f.farmerId || globalIdx}>
                            <td>{globalIdx}</td>
                            <td><span className="mcc-code-pill">{f.farmerCode || '—'}</span></td>
                            <td className="mcc-td-bold">{f.farmerName || f.name}</td>
                            <td>{f.phone || '—'}</td>
                            <td>
                              <div className="mcc-bank-cell">
                                <span className="mcc-bank-name">{f.bankName || 'BK'}</span>
                                <span className="mcc-account-no">{f.accountNumber || '—'}</span>
                              </div>
                            </td>
                            <td style={{ textAlign: 'right' }}>{formatLiters(f.morningLiters || 0)}</td>
                            <td style={{ textAlign: 'right' }}>{formatLiters(f.eveningLiters || 0)}</td>
                            <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatLiters(f.totalLiters)}</td>
                            <td style={{ textAlign: 'right' }}>{f.pricePerLiter || 400}</td>
                            <td style={{ textAlign: 'right' }}>{formatRwf(f.grossAmount)}</td>
                            <td style={{ textAlign: 'right', fontWeight: 600, background: '#f0f9fd', color: '#0369a1' }}>
                              {formatRwf(ejoheza)}
                            </td>
                            <td style={{ textAlign: 'right' }}>{formatRwf(otherDed)}</td>
                            <td style={{ textAlign: 'right', fontWeight: 700, color: '#105a78' }}>
                              {formatRwf(f.netAmount)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          TAB 2: CONSOLIDATED MCC OVERVIEW
          ========================================================================= */}
      {activeSection === 'consolidated' && (
        <div className="mcc-card" style={{ padding: '16px 20px' }}>
          <div className="mcc-card-header-row" style={{ alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <h2 className="mcc-card-title" style={{ fontSize: '16px', margin: 0 }}>
                {isEn ? 'Consolidated Collectors Overview Roster' : 'Incamake y\'Abacunda Bose b\'Ikigo'}
              </h2>
              <p className="mcc-card-subtitle" style={{ margin: '3px 0 0 0', fontSize: '12px' }}>
                {isEn
                  ? 'Concise overview of all active collectors. Expand any collector to inspect their assigned farmers without loading all farmers.'
                  : 'Incamake y\'abacunda bose muri iki gihe. Kanda ku mworozi wifuza kureba aborozi be batagombeye gufungura bose icyarimwe.'}
              </p>
            </div>

            {/* Pagination Controls */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', maxWidth: '100%' }}>
              <input
                type="text"
                className="mcc-input"
                placeholder={isEn ? 'Filter collectors...' : 'Shakisha umucunda...'}
                value={collectorSearch}
                onChange={(e) => {
                  setCollectorSearch(e.target.value);
                  setCollectorPage(1);
                }}
                style={{ width: 'min(180px, 100%)', padding: '3px 8px', fontSize: '12px' }}
              />
              <span className="mcc-pagination-info" style={{ fontSize: '12px', color: '#64748b' }}>
                {Math.min((collectorPage - 1) * collectorPageSize + 1, filteredCollectors.length)}–
                {Math.min(collectorPage * collectorPageSize, filteredCollectors.length)} {isEn ? 'of' : 'kuri'} {filteredCollectors.length}
              </span>
              <div className="mcc-pagination-controls">
                <button
                  type="button"
                  className="mcc-pagination-btn"
                  onClick={() => setCollectorPage((p) => Math.max(1, p - 1))}
                  disabled={collectorPage <= 1}
                >
                  ◀ {isEn ? 'Prev' : 'Mbere'}
                </button>
                {Array.from({ length: totalCollectorPages }, (_, i) => i + 1).slice(0, 5).map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`mcc-pagination-btn ${collectorPage === p ? 'active' : ''}`}
                    onClick={() => setCollectorPage(p)}
                  >
                    {p}
                  </button>
                ))}
                <button
                  type="button"
                  className="mcc-pagination-btn"
                  onClick={() => setCollectorPage((p) => Math.min(totalCollectorPages, p + 1))}
                  disabled={collectorPage >= totalCollectorPages}
                >
                  {isEn ? 'Next' : 'Komeza'} ▶
                </button>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="mcc-loading">{isEn ? 'Loading consolidated roster...' : 'Turimo gutegura incamake y\'ikigo...'}</div>
          ) : filteredCollectors.length === 0 ? (
            <div className="mcc-empty-state">
              <p>{isEn ? 'No collectors found matching the criteria.' : 'Nta bacunda babonetse bahuye n\'ibyo mushakishije.'}</p>
            </div>
          ) : (
            <div className="mcc-table-wrapper">
              <table className="mcc-table">
                <thead>
                  <tr>
                    <th style={{ width: '40px' }}>#</th>
                    <th>{isEn ? 'Code' : 'Kode'}</th>
                    <th>{isEn ? 'Collector Name' : 'Izina ry\'Umucunda'}</th>
                    <th>{isEn ? 'Bank & Account' : 'Banki na Konti'}</th>
                    <th style={{ textAlign: 'center' }}>{isEn ? 'Farmers' : 'Aborozi'}</th>
                    <th style={{ textAlign: 'right' }}>{isEn ? 'Milk (L)' : 'Litiro (L)'}</th>
                    <th style={{ textAlign: 'right' }}>{isEn ? 'Gross (RWF)' : 'Mbisi'}</th>
                    <th style={{ textAlign: 'right', background: '#eaf4f8', color: '#105a78' }}>Ejoheza (50)</th>
                    <th style={{ textAlign: 'right' }}>{isEn ? 'Other Ded.' : 'Ibindi'}</th>
                    <th style={{ textAlign: 'right' }}>{isEn ? 'Net Payable' : 'Ayishyurwa'}</th>
                    <th style={{ textAlign: 'center' }}>{isEn ? 'Drilldown' : 'Aborozi'}</th>
                    <th style={{ textAlign: 'center' }}>{isEn ? 'Quick Export' : 'Kurohamo'}</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedCollectors.map((col, idx) => {
                    const globalIdx = (collectorPage - 1) * collectorPageSize + idx + 1;
                    const ejoheza = col.ejohezaAmount !== undefined ? col.ejohezaAmount : ((col.totalLiters || 0) * 50);
                    const otherDed = col.otherDeductionsAmount !== undefined ? col.otherDeductionsAmount : Math.max(0, Number(col.deductionsAmount || 0) - ejoheza);
                    const isDrawerOpen = expandedDrawerCollectorId === col.collectorId;

                    return (
                      <React.Fragment key={col.collectorId}>
                        <tr style={{ background: isDrawerOpen ? '#f0f9fd' : undefined }}>
                          <td>{globalIdx}</td>
                          <td><span className="mcc-code-pill">{col.collectorCode}</span></td>
                          <td className="mcc-td-bold">{col.collectorName || col.name}</td>
                          <td>
                            <div className="mcc-bank-cell">
                              <span className="mcc-bank-name">{col.bankName || 'BK'}</span>
                              <span className="mcc-account-no">{col.accountNumber || '—'}</span>
                            </div>
                          </td>
                          <td style={{ textAlign: 'center', fontWeight: 600 }}>
                            {col.assignedFarmersCount ?? '—'}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatLiters(col.totalLiters)}</td>
                          <td style={{ textAlign: 'right' }}>{formatRwf(col.grossAmount)}</td>
                          <td style={{ textAlign: 'right', fontWeight: 600, background: '#f0f9fd', color: '#0369a1' }}>
                            {formatRwf(ejoheza)}
                          </td>
                          <td style={{ textAlign: 'right' }}>{formatRwf(otherDed)}</td>
                          <td style={{ textAlign: 'right', fontWeight: 700, color: '#105a78' }}>
                            {formatRwf(col.netAmount)}
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              className="mcc-btn mcc-btn-sm mcc-btn-secondary"
                              onClick={() => {
                                setExpandedDrawerCollectorId(isDrawerOpen ? null : col.collectorId);
                              }}
                              style={{ padding: '2px 8px', fontSize: '11px' }}
                            >
                              {isDrawerOpen ? (isEn ? 'Close' : 'Funga') : (isEn ? 'View Farmers' : 'Fungura')}
                            </button>
                          </td>
                          <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', gap: '4px' }}>
                              <button
                                type="button"
                                className="mcc-btn mcc-btn-sm mcc-btn-secondary"
                                style={{ padding: '2px 6px', fontSize: '11px' }}
                                disabled={Boolean(downloadingDoc)}
                                onClick={() => downloadIndividualPdf(col.collectorId)}
                                title={isEn ? 'PDF Report' : 'Kurohamo PDF'}
                              >
                                📄 PDF
                              </button>
                              <button
                                type="button"
                                className="mcc-btn mcc-btn-sm mcc-btn-secondary"
                                style={{ padding: '2px 6px', fontSize: '11px' }}
                                disabled={Boolean(downloadingDoc)}
                                onClick={() => downloadIndividualExcel(col.collectorId)}
                                title={isEn ? 'Excel Workbook' : 'Kurohamo Excel'}
                              >
                                📊 Excel
                              </button>
                            </div>
                          </td>
                        </tr>

                        {/* Inline Drawer for Single Selected Collector's Farmers */}
                        {isDrawerOpen && (
                          <tr>
                            <td colSpan={12} style={{ padding: 0, borderBottom: '2px solid #0284c7' }}>
                              <div className="mcc-expanded-drawer">
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                  <strong style={{ fontSize: '13px', color: '#105a78' }}>
                                    {isEn ? `Assigned Farmers under ${col.collectorName}` : `Aborozi bashamikiye kuri ${col.collectorName}`} ({col.assignedFarmersCount ?? 0})
                                  </strong>
                                  <button
                                    type="button"
                                    className="mcc-btn mcc-btn-sm mcc-btn-primary"
                                    onClick={() => {
                                      setSelectedCollectorId(col.collectorId);
                                      setActiveSection('individual');
                                    }}
                                    style={{ fontSize: '11px', padding: '2px 8px' }}
                                  >
                                    🔍 {isEn ? 'Open Full Individual Report' : 'Fungura Raporo Yose y\'Umucunda'}
                                  </button>
                                </div>
                                <p style={{ fontSize: '12px', color: '#64748b', margin: 0 }}>
                                  {isEn
                                    ? 'To view the complete paginated table and financial statement, click "Open Full Individual Report" above.'
                                    : 'Kugira ngo ubone imbonerahamwe yose y\'aborozi b\'uyu mucunda n\'inyandiko ye, kanda kuri buto yo hejuru.'}
                                </p>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
