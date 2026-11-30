import React, { useState, useEffect } from 'react';
import { Search, X } from 'lucide-react';
import { MCCFarmer, MCCCollector, MCCOrgSettings, formatRwf, formatLiters } from './mcc-types';
import { downloadReportFile } from '@/lib/utils/safe-download';

interface MCCFarmerCardsProps {
  settings: MCCOrgSettings | null;
  onNavigateTab: (tab: string) => void;
  lang: 'rw' | 'en';
}

export default function MCCFarmerCards({ settings, onNavigateTab, lang }: MCCFarmerCardsProps) {
  const [farmers, setFarmers] = useState<MCCFarmer[]>([]);
  const [collectors, setCollectors] = useState<MCCCollector[]>([]);
  const [selectedCollector, setSelectedCollector] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState('');

  // Period for statement generation
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [periodType, setPeriodType] = useState<'first-half' | 'second-half'>('first-half');

  const isEn = lang === 'en';
  const isModeB = settings?.farmerAccountingEnabled || settings?.accountingMode === 'MODE_B';

  const loadData = async () => {
    try {
      setLoading(true);
      setErrorMsg('');
      const cRes = await fetch(`/api/mcc/collectors`, { credentials: 'include' });
      if (cRes.ok) {
        const cData = await cRes.json();
        setCollectors(Array.isArray(cData) ? cData : []);
      }

      let url = `/api/mcc/farmers?limit=200&search=${encodeURIComponent(search)}`;
      if (selectedCollector) url += `&collectorId=${selectedCollector}`;
      const fRes = await fetch(url, { credentials: 'include' });
      if (!fRes.ok) {
        const err = await fRes.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to load farmer cards.' : "Ntibyakunze gushaka ifishi z'aborozi."));
      }
      const fData = await fRes.json();
      setFarmers(fData.data || []);
    } catch (err: any) {
      console.error('Failed to load farmer cards data:', err);
      setErrorMsg(err?.message || (isEn ? 'Failed to load farmer cards.' : "Ntibyakunze gushaka ifishi z'aborozi."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [selectedCollector, search]);

  const triggerExport = async (
    key: string,
    url: string,
    expectedType: 'pdf' | 'excel',
    fallbackFilename: string,
  ) => {
    await downloadReportFile({
      key,
      url,
      expectedType,
      fallbackFilename,
      lang,
      onStart: () => {
        setDownloadingKey(key);
        setErrorMsg('');
        setStatusMsg(isEn ? 'Preparing report document...' : 'Dosiye iri gutegurwa...');
      },
      onSuccess: (filename) => {
        setStatusMsg(
          isEn ? `Downloaded safely as ${filename}` : `Dosiye yabitse neza nka ${filename}`
        );
        window.setTimeout(() => setStatusMsg(''), 5000);
      },
      onError: (msg) => {
        setStatusMsg('');
        setErrorMsg(msg);
      },
      onFinally: () => {
        setDownloadingKey(null);
      },
    });
  };

  const downloadGroupedPdf = () => {
    if (!selectedCollector) {
      setErrorMsg(isEn ? 'Please select a collector to generate the grouped statement.' : 'Hitamo umucunda ushaka gusohorera ifishi y\'aborozi be.');
      return;
    }
    void triggerExport(
      `cards-grouped-pdf-${selectedCollector}-${year}-${month}-${periodType}`,
      `/api/mcc/pdf?documentType=collector_grouped_farmer_statement&collectorId=${selectedCollector}&periodType=${periodType}&year=${year}&month=${month}`,
      'pdf',
      `Farmers-Collector-${selectedCollector}-${year}-${month}-${periodType}.pdf`,
    );
  };

  const downloadGroupedExcel = () => {
    if (!selectedCollector) {
      setErrorMsg(isEn ? 'Please select a collector to generate the grouped Excel statement.' : 'Hitamo umucunda ushaka gusohorera ifishi ya Excel y\'aborozi be.');
      return;
    }
    void triggerExport(
      `cards-grouped-excel-${selectedCollector}-${year}-${month}-${periodType}`,
      `/api/mcc/excel?documentType=collector_grouped_farmer_statement&collectorId=${selectedCollector}&periodType=${periodType}&year=${year}&month=${month}`,
      'excel',
      `Farmers-Collector-${selectedCollector}-${year}-${month}-${periodType}.xlsx`,
    );
  };

  const downloadConsolidatedFarmerPdf = () => {
    void triggerExport(
      `cards-consolidated-pdf-${year}-${month}-${periodType}`,
      `/api/mcc/pdf?documentType=consolidated_farmer_distribution&periodType=${periodType}&year=${year}&month=${month}`,
      'pdf',
      `Farmer-Distribution-${year}-${month}-${periodType}.pdf`,
    );
  };

  return (
    <div className="mcc-container">
      {/* Top Banner Card */}
      <div className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge mcc-badge-primary">
              {isEn ? 'FARMER ACCOUNTING GROUPED UNDER COLLECTORS' : 'IFISHI Z\'ABOROZI B\'ABACUNDA'}
            </div>
            <h1 className="mcc-card-title">{isEn ? 'Farmer Accounting Cards' : 'Ifishi z\'Aborozi b\'Abacunda'}</h1>
            <p className="mcc-card-subtitle">
              {isEn
                ? 'Farmer accounting records grouped under MCC collectors. Farmer accounting details appear within their collector\'s complete report (PDF & Excel).'
                : 'Amakuru n\'ifishi z\'aborozi bishamikiye ku bacunda. Buri mworozi abarirwa mu ifishi n\'ibaruramari ry\'umucunda ashamikiyeho (PDF na Excel).'}
            </p>
          </div>
          <div className="mcc-hero-actions">
            {selectedCollector && (
              <>
                <button
                  type="button"
                  className="mcc-btn mcc-btn-secondary"
                  disabled={Boolean(downloadingKey)}
                  onClick={downloadGroupedPdf}
                >
                  {downloadingKey?.startsWith('cards-grouped-pdf') ? (isEn ? 'Preparing PDF...' : 'PDF irakorwa...') : (isEn ? '📄 Grouped Report PDF' : '📄 Raporo y\'Umucunda (PDF)')}
                </button>
                <button
                  type="button"
                  className="mcc-btn mcc-btn-secondary"
                  disabled={Boolean(downloadingKey)}
                  onClick={downloadGroupedExcel}
                >
                  {downloadingKey?.startsWith('cards-grouped-excel') ? (isEn ? 'Preparing Excel...' : 'Excel irakorwa...') : (isEn ? '📊 Grouped Report Excel' : '📊 Raporo y\'Umucunda (Excel)')}
                </button>
              </>
            )}
            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              disabled={Boolean(downloadingKey)}
              onClick={downloadConsolidatedFarmerPdf}
            >
              {downloadingKey?.startsWith('cards-consolidated-pdf') ? (isEn ? 'Preparing PDF...' : 'PDF irakorwa...') : (isEn ? '📑 Consolidated Beneficiaries PDF' : '📑 Urutonde Rusange (PDF)')}
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="mcc-alert-info" role="status" style={{ marginTop: 10 }}>
            {statusMsg}
          </div>
        )}

        {!isModeB && (
          <div className="mcc-alert-info">
            <div className="mcc-alert-title">{isEn ? 'Collector-Only Accounting is Active' : 'Ibaruramari ry\'Abacunda Gusa Rirakora'}</div>
            <p>
              {isEn
                ? 'Your organization is currently operating with collector-only accounting. Record and manage collectors without registering individual farmers. You can enable collector and farmer accounting in Settings at any time.'
                : 'Iri kusanyirizo rikoresha ibaruramari ry\'abacunda gusa. Kwandika no gucunga abacunda bikorwa nta kwandika aborozi ku giti cyabo. Ushobora gufungura ibaruramari ry\'abacunda n\'aborozi muri Igenamiterere igihe cyose ubishakiye.'}
            </p>
          </div>
        )}

        {/* Toolbar */}
        <div className="mcc-toolbar-row">
          <div className="mcc-search-box">
            <Search size={16} className="mcc-search-icon" aria-hidden="true" />
            <input
              type="text"
              className="mcc-input"
              placeholder={isEn ? 'Search farmer name, phone, code...' : 'Shakisha umworozi ku izina, telefoni, kode...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search ? (
              <button
                type="button"
                className="mcc-search-clear"
                onClick={() => setSearch('')}
                aria-label={isEn ? 'Clear search' : 'Siba ishakisha'}
              >
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="mcc-filter-group">
            <label className="mcc-label" style={{ marginBottom: 0 }}>{isEn ? 'Collector:' : 'Umucunda:'}</label>
            <select
              className="mcc-select"
              value={selectedCollector}
              onChange={(e) => setSelectedCollector(e.target.value)}
            >
              <option value="">{isEn ? 'All Collectors' : 'Abacunda Bose'}</option>
              {collectors.map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.collectorCode})</option>
              ))}
            </select>
          </div>

          <div className="mcc-period-group">
            <select
              className="mcc-select"
              value={periodType}
              onChange={(e) => setPeriodType(e.target.value as any)}
            >
              <option value="first-half">{isEn ? '1–15' : '1–15'}</option>
              <option value="second-half">{isEn ? '16–End' : '16–Impera'}</option>
            </select>
            <select
              className="mcc-select"
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => (
                <option key={m} value={m}>{m}</option>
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
        </div>
      </div>

      {/* Farmer Cards Grid */}
      <div className="mcc-card">
        {errorMsg ? (
          <div className="mcc-alert-danger" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
            <span>{errorMsg}</span>
            <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" onClick={loadData}>
              {isEn ? 'Retry' : 'Ongera ugerageze'}
            </button>
          </div>
        ) : null}
        {loading ? (
          <div className="mcc-loading">{isEn ? 'Loading farmer statements...' : 'Turimo gushaka ifishi z\'aborozi...'}</div>
        ) : farmers.length === 0 ? (
          <div className="mcc-empty-state">
            <p>{isEn ? 'No farmers registered yet.' : 'Nta borozi barandikwa muri iki cyiciro.'}</p>
            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              onClick={() => onNavigateTab('farmers')}
            >
              {isEn ? 'Register Farmers' : 'Andika Aborozi'}
            </button>
          </div>
        ) : (
          <div className="mcc-farmer-cards-grid">
            {farmers.map((f) => (
              <div key={f.id} className="mcc-farmer-card">
                <div className="mcc-farmer-card-header">
                  <div>
                    <span className="mcc-code-pill">{f.farmerCode || 'FAR'}</span>
                    <h3 className="mcc-farmer-card-name">{f.name}</h3>
                  </div>
                  <span className="mcc-badge mcc-badge-neutral">{f.collectorName}</span>
                </div>

                <div className="mcc-farmer-card-body">
                  <div className="mcc-farmer-card-meta">
                    <span>{isEn ? 'ID' : 'Indangamuntu'}:</span>
                    <strong>{f.nationalId || '—'}</strong>
                  </div>
                  <div className="mcc-farmer-card-meta">
                    <span>{isEn ? 'Tel' : 'Telefoni'}:</span>
                    <strong>{f.phone || '—'}</strong>
                  </div>
                  <div className="mcc-farmer-card-meta">
                    <span>{isEn ? 'Bank' : 'Banki'}:</span>
                    <strong>{f.bankName || 'BK'} ({f.accountNumber || '—'})</strong>
                  </div>
                  <div className="mcc-farmer-card-meta">
                    <span>{isEn ? 'Milk Volume' : 'Amata yose'}:</span>
                    <strong className="mcc-text-primary">{formatLiters(f.totalLiters)}</strong>
                  </div>
                  <div className="mcc-farmer-card-meta">
                    <span>Ejoheza (50 RWF/L):</span>
                    <strong style={{ color: '#105a78' }}>
                      {formatRwf(f.ejohezaAmount !== undefined ? f.ejohezaAmount : ((f.totalLiters || 0) * 50))}
                    </strong>
                  </div>
                </div>

                <div className="mcc-farmer-card-actions">
                  <button
                    type="button"
                    className="mcc-btn mcc-btn-xs mcc-btn-secondary"
                    style={{ width: '100%' }}
                    onClick={() => {
                      if (f.mccCollectorId) {
                        setSelectedCollector(String(f.mccCollectorId));
                      }
                    }}
                  >
                    {isEn ? `👥 View ${f.collectorName || 'Collector'}'s Report` : `👥 Reba Raporo y'Umucunda: ${f.collectorName || ''}`}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
