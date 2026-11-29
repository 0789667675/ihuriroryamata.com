import React, { useState, useEffect, useMemo } from 'react';
import { MCCOrgSettings, formatRwf, formatLiters } from './mcc-types';

interface MCCUkweziProps {
  settings: MCCOrgSettings | null;
  onNavigateTab: (tab: string) => void;
  lang: 'rw' | 'en';
}

export default function MCCUkwezi({ settings, onNavigateTab, lang }: MCCUkweziProps) {
  const [now] = useState(new Date());
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [periodType, setPeriodType] = useState<'first-half' | 'second-half'>('first-half');
  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [approving, setApproving] = useState(false);
  const [confirmApproveOpen, setConfirmApproveOpen] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCollectorFilter, setSelectedCollectorFilter] = useState('');
  const [expandedCollectorIds, setExpandedCollectorIds] = useState<Record<number, boolean>>({});

  const isEn = lang === 'en';

  const loadPeriod = async () => {
    try {
      setLoading(true);
      setLoadError('');
      const res = await fetch(`/api/mcc/ukwezi?year=${year}&month=${month}&periodType=${periodType}`, { credentials: 'include' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to load Ukwezi summary.' : "Ntibyakunze gushaka raporo y'ukwezi."));
      }
      const data = await res.json();
      setSummary(data);
    } catch (err: any) {
      console.error('Failed to load MCC ukwezi:', err);
      setLoadError(err?.message || (isEn ? 'Failed to load Ukwezi summary.' : "Ntibyakunze gushaka raporo y'ukwezi."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPeriod();
  }, [year, month, periodType]);

  const handleApprove = async () => {
    try {
      setApproving(true);
      setActionError('');
      const res = await fetch(`/api/mcc/ukwezi/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ periodType, year, month }),
        credentials: 'include',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Approval failed.' : 'Kwemeza raporo ntibyakunze.'));
      }
      setConfirmApproveOpen(false);
      loadPeriod();
    } catch (err: any) {
      setActionError(err?.message || (isEn ? 'Error approving period.' : 'Habaye ikibazo mu kwemeza raporo.'));
    } finally {
      setApproving(false);
    }
  };

  // Overall Reports
  const downloadOverallPdf = () => {
    window.open(`/api/mcc/pdf?documentType=overall_collectors_report&periodType=${periodType}&year=${year}&month=${month}`, '_blank');
  };

  const downloadOverallExcel = () => {
    window.open(`/api/mcc/excel?documentType=overall_collectors_report&periodType=${periodType}&year=${year}&month=${month}`, '_blank');
  };

  const download15DayPdf = () => {
    window.open(`/api/mcc/pdf?documentType=15day_accounting_report&periodType=${periodType}&year=${year}&month=${month}`, '_blank');
  };

  const download15DayExcel = () => {
    window.open(`/api/mcc/excel?documentType=15day_accounting_report&periodType=${periodType}&year=${year}&month=${month}`, '_blank');
  };

  // Individual Collector Reports
  const downloadCollectorPdf = (collectorId: number) => {
    window.open(`/api/mcc/pdf?documentType=individual_collector_report&collectorId=${collectorId}&periodType=${periodType}&year=${year}&month=${month}`, '_blank');
  };

  const downloadCollectorExcel = (collectorId: number) => {
    window.open(`/api/mcc/excel?documentType=individual_collector_report&collectorId=${collectorId}&periodType=${periodType}&year=${year}&month=${month}`, '_blank');
  };

  const toggleExpand = (collectorId: number) => {
    setExpandedCollectorIds((prev) => ({
      ...prev,
      [collectorId]: !prev[collectorId],
    }));
  };

  const isApproved = summary?.status === 'Approved' || summary?.status === 'Partially paid' || summary?.status === 'Paid';
  const rawCollectors = summary?.collectors || [];
  const allFarmers = summary?.farmers || [];

  // Filter collectors by search query and selection
  const filteredCollectors = useMemo(() => {
    return rawCollectors.filter((c: any) => {
      if (selectedCollectorFilter && String(c.collectorId) !== String(selectedCollectorFilter)) {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      const name = (c.collectorName || '').toLowerCase();
      const code = (c.collectorCode || '').toLowerCase();
      const bank = (c.bankName || '').toLowerCase();
      const acc = (c.accountNumber || '').toLowerCase();
      return name.includes(q) || code.includes(q) || bank.includes(q) || acc.includes(q);
    });
  }, [rawCollectors, searchQuery, selectedCollectorFilter]);

  return (
    <div className="mcc-container">
      {/* Top Card */}
      <div className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge mcc-badge-primary">
              {isEn ? 'FIFTEEN-DAY UKWEZI ACCOUNTING & REPORTING' : 'IBARURAMARI N\'INGENZURA RY\'IMINSI 15 (UKWEZI)'}
            </div>
            <h1 className="mcc-card-title">{isEn ? '15-Day Ukwezi Accounting' : 'Ibaruramari ry\'Ukwezi (Iminsi 15)'}</h1>
            <p className="mcc-card-subtitle">
              {isEn
                ? 'Cooperative milk accounting for Period 1 (1–15) and Period 2 (16–Month End). Complete collector reconciliation with grouped farmer details.'
                : 'Ibarurishamari ry\'iminsi 15 (1–15 n\'iya 16–Impera). Kwemeza imibare n\'ubugenzuzi bwa buri mucunda n\'aborozi ashamikiyeho.'}
            </p>
          </div>
          <div className="mcc-hero-actions">
            {!isApproved && !confirmApproveOpen && (
              <button
                type="button"
                className="mcc-btn mcc-btn-success"
                disabled={approving || rawCollectors.length === 0}
                onClick={() => { setActionError(''); setConfirmApproveOpen(true); }}
              >
                {approving ? (isEn ? 'Approving...' : 'Biri kwemezwa...') : (isEn ? 'Approve Period' : 'Emeza Raporo')}
              </button>
            )}
            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              onClick={downloadOverallPdf}
              title={isEn ? 'Download Overall Collectors Ukwezi PDF' : 'Kurohamo Raporo Rusange y\'Abacunda (PDF)'}
            >
              {isEn ? 'Overall PDF' : 'Raporo Rusange (PDF)'}
            </button>
            <button
              type="button"
              className="mcc-btn mcc-btn-secondary"
              onClick={downloadOverallExcel}
              title={isEn ? 'Download Overall Collectors Ukwezi Excel' : 'Kurohamo Raporo Rusange y\'Abacunda (Excel)'}
            >
              {isEn ? 'Overall Excel' : 'Raporo Rusange (Excel)'}
            </button>
            <button
              type="button"
              className="mcc-btn mcc-btn-secondary"
              onClick={download15DayPdf}
              title={isEn ? 'Download 15-Day Summary Sheet (PDF)' : 'Incamake y\'Iminsi 15 (PDF)'}
            >
              {isEn ? 'Summary PDF' : 'Incamake (PDF)'}
            </button>
            <button
              type="button"
              className="mcc-btn mcc-btn-secondary"
              onClick={download15DayExcel}
              title={isEn ? 'Download 15-Day Summary Sheet (Excel)' : 'Incamake y\'Iminsi 15 (Excel)'}
            >
              {isEn ? 'Summary Excel' : 'Incamake (Excel)'}
            </button>
          </div>
        </div>

        {confirmApproveOpen && (
          <div className="mcc-alert-info" style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>
              {isEn
                ? 'Confirm approval of this 15-day accounting report? Historical figures will be frozen.'
                : "Uremeza ko wemeje iyi raporo y'iminsi 15? Imibare yayo irahita ibikwa mu mateka."}
            </span>
            <div className="mcc-btn-group">
              <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-success" disabled={approving} onClick={handleApprove}>
                {approving ? (isEn ? 'Approving...' : 'Biri kwemezwa...') : (isEn ? 'Confirm Approval' : 'Emeza Burundu')}
              </button>
              <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" disabled={approving} onClick={() => setConfirmApproveOpen(false)}>
                {isEn ? 'Cancel' : 'Hagarika'}
              </button>
            </div>
          </div>
        )}

        {(loadError || actionError) && (
          <div className="mcc-alert-danger" style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>{actionError || loadError}</span>
            <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" onClick={loadPeriod}>
              {isEn ? 'Retry' : 'Ongera ugerageze'}
            </button>
          </div>
        )}

        {/* Period Selector & Search Filter Bar */}
        <div className="mcc-toolbar-row">
          <div className="mcc-period-group">
            <label className="mcc-label">{isEn ? 'Accounting Period:' : 'Igihe cy\'Ibaruramari:'}</label>
            <select
              className="mcc-select"
              value={periodType}
              onChange={(e) => setPeriodType(e.target.value as any)}
            >
              <option value="first-half">{isEn ? 'Period 1: Days 1–15' : 'Igihe cya 1: Iminsi 1–15'}</option>
              <option value="second-half">{isEn ? 'Period 2: Days 16–Month End' : 'Igihe cya 2: Iminsi 16–Impera'}</option>
            </select>
            <select
              className="mcc-select"
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => (
                <option key={m} value={m}>{isEn ? `Month ${m}` : `Ukwezi ${m}`}</option>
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

          <div className="mcc-filter-group">
            {/* Searchable Collector Filter */}
            <input
              type="text"
              className="mcc-input"
              placeholder={isEn ? 'Search collector by name/code...' : 'Shakisha umucunda...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ width: 'min(220px, 100%)', maxWidth: '100%' }}
            />
            <select
              className="mcc-select"
              value={selectedCollectorFilter}
              onChange={(e) => setSelectedCollectorFilter(e.target.value)}
            >
              <option value="">{isEn ? `All Collectors (${rawCollectors.length})` : `Abacunda Bose (${rawCollectors.length})`}</option>
              {rawCollectors.map((c: any) => (
                <option key={c.collectorId} value={String(c.collectorId)}>
                  {c.collectorName} ({c.collectorCode})
                </option>
              ))}
            </select>
            <span className={`mcc-badge ${isApproved ? 'mcc-badge-success' : 'mcc-badge-neutral'}`}>
              {summary?.status || (isEn ? 'Draft' : 'Iteganywa')}
            </span>
          </div>
        </div>
      </div>

      {/* 5-Step Concise Report Summary Cards */}
      <div className="mcc-grid mcc-grid-5">
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">1. {isEn ? 'RECORDED MILK' : 'AMATA MEZA YOSE'}</div>
          <div className="mcc-stat-value">{formatLiters(summary?.totalVolume)}</div>
          <div className="mcc-stat-meta">{summary?.startDate} → {summary?.endDate}</div>
        </div>
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">2. {isEn ? 'GROSS MILK VALUE' : 'AGACIRO MBISI (RWF)'}</div>
          <div className="mcc-stat-value">{formatRwf(summary?.totalGross)}</div>
          <div className="mcc-stat-meta">{isEn ? 'Actual period rates' : 'Hagendewe ku biciro'}</div>
        </div>
        <div className="mcc-card mcc-stat-card" style={{ borderLeft: '4px solid #1681ab' }}>
          <div className="mcc-stat-label" style={{ color: '#1681ab', fontWeight: 700 }}>3. EJOHEZA (50 RWF/L)</div>
          <div className="mcc-stat-value" style={{ color: '#105a78' }}>
            {formatRwf(summary?.totalEjoheza !== undefined ? summary.totalEjoheza : ((summary?.totalVolume || 0) * 50))}
          </div>
          <div className="mcc-stat-meta">{isEn ? '50 RWF per recorded liter' : '50 RWF kuri buri litiro'}</div>
        </div>
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">4. {isEn ? 'TOTAL DEDUCTIONS' : 'IBYAKUWEHO (RWF)'}</div>
          <div className="mcc-stat-value mcc-text-warning">{formatRwf(summary?.totalDeductions)}</div>
          <div className="mcc-stat-meta">{isEn ? 'Ejoheza + itemized' : 'Ejoheza n\'ibindi'}</div>
        </div>
        <div className="mcc-card mcc-stat-card mcc-stat-card-highlight">
          <div className="mcc-stat-label">5. {isEn ? 'NET PAYABLE' : 'AYISHYURWA / NET'}</div>
          <div className="mcc-stat-value">{formatRwf(summary?.totalNet)}</div>
          <div className="mcc-stat-meta">{isEn ? `Paid: ${formatRwf(summary?.totalPaid)}` : `Yishyuwe: ${formatRwf(summary?.totalPaid)}`}</div>
        </div>
      </div>

      {/* Collector Level Reconciliation with Expandable Farmer Details */}
      <div className="mcc-card">
        <div className="mcc-card-header-row" style={{ marginBottom: '12px' }}>
          <div>
            <h2 className="mcc-card-title">{isEn ? 'Collector Level Reconciliation' : 'Imbonerahamwe y\'Ibaruramari ry\'Abacunda'}</h2>
            <p className="mcc-card-subtitle">
              {isEn
                ? 'Accounting breakdown for each registered collector. Click "Show Farmers" to inspect assigned farmers without cluttering the screen.'
                : 'Imbonerahamwe y\'abacunda. Kanda "Reba Aborozi" kugira ngo urebe aborozi bashamikiye kuri uwo mucunda gusa.'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="mcc-btn mcc-btn-sm mcc-btn-secondary"
              onClick={() => setExpandedCollectorIds({})}
            >
              {isEn ? 'Collapse All' : 'Kina Byose'}
            </button>
          </div>
        </div>

        {loading ? (
          <div className="mcc-loading">{isEn ? 'Calculating 15-day reconciliation...' : 'Turimo gukora ibaruramari...'}</div>
        ) : filteredCollectors.length === 0 ? (
          <div className="mcc-empty-state">
            <p>{isEn ? 'No collectors match the selected filter.' : 'Nta mucunda uhuye n\'ibyo mushakishije.'}</p>
          </div>
        ) : (
          <div className="mcc-table-wrapper">
            <table className="mcc-table">
              <thead>
                <tr>
                  <th style={{ width: '40px' }} />
                  <th>No</th>
                  <th>{isEn ? 'Collector' : 'Umucunda'}</th>
                  <th>{isEn ? 'Farmers' : 'Aborozi'}</th>
                  <th>{isEn ? 'Days Active' : 'Iminsi'}</th>
                  <th>{isEn ? 'Morning (L)' : 'Igitondo'}</th>
                  <th>{isEn ? 'Evening (L)' : 'Umugoroba'}</th>
                  <th>{isEn ? 'Total Liters' : 'Litiro Zose'}</th>
                  <th>{isEn ? 'Rate' : 'Igiciro'}</th>
                  <th>{isEn ? 'Gross (RWF)' : 'Mbisi'}</th>
                  <th style={{ backgroundColor: '#eaf4f8', color: '#105a78', fontWeight: 700 }}>Ejoheza (50 RWF/L)</th>
                  <th>{isEn ? 'Other Ded.' : 'Ibindi'}</th>
                  <th>{isEn ? 'Total Ded.' : 'Ibyakuweho'}</th>
                  <th>{isEn ? 'Net Payable' : 'Ayishyurwa'}</th>
                  <th style={{ textAlign: 'center' }}>{isEn ? 'Export Actions' : 'Kurohamo Raporo'}</th>
                </tr>
              </thead>
              <tbody>
                {filteredCollectors.map((c: any, idx: number) => {
                  const ejoheza = c.ejohezaAmount !== undefined ? c.ejohezaAmount : ((c.totalLiters || 0) * 50);
                  const otherDed = c.otherDeductionsAmount !== undefined ? c.otherDeductionsAmount : Math.max(0, Number(c.deductionsAmount || 0) - ejoheza);
                  const isExpanded = Boolean(expandedCollectorIds[c.collectorId]);
                  const assignedFarmers = allFarmers.filter((f: any) => Number(f.collectorId) === Number(c.collectorId));

                  return (
                    <React.Fragment key={c.collectorId}>
                      <tr style={{ background: isExpanded ? '#f0f9fd' : undefined }}>
                        <td style={{ textAlign: 'center' }}>
                          <button
                            type="button"
                            className="mcc-btn mcc-btn-sm mcc-btn-secondary"
                            style={{ padding: '2px 6px', fontSize: '11px', minHeight: '26px' }}
                            onClick={() => toggleExpand(c.collectorId)}
                            title={isExpanded ? (isEn ? 'Collapse farmers' : 'Kina aborozi') : (isEn ? 'Expand farmers' : 'Fungura aborozi')}
                          >
                            {isExpanded ? '▼' : '►'}
                          </button>
                        </td>
                        <td>{idx + 1}</td>
                        <td className="mcc-td-bold">
                          <div>{c.collectorName}</div>
                          <span className="mcc-code-pill">{c.collectorCode}</span>
                        </td>
                        <td>
                          <span className="mcc-badge mcc-badge-neutral">
                            {assignedFarmers.length || c.assignedFarmersCount || 0} {isEn ? 'farmers' : 'aborozi'}
                          </span>
                        </td>
                        <td>{c.deliveryDaysCount || 0}</td>
                        <td>{formatLiters(c.morningLiters)}</td>
                        <td>{formatLiters(c.eveningLiters)}</td>
                        <td className="mcc-td-bold">{formatLiters(c.totalLiters)}</td>
                        <td>{formatRwf((Number(c.pricePerLiter) || 400) + (Number(c.additionalRate) || 0))}</td>
                        <td>{formatRwf(c.grossAmount)}</td>
                        <td className="mcc-td-bold" style={{ backgroundColor: '#f0f9fd', color: '#105a78' }}>
                          {formatRwf(ejoheza)}
                        </td>
                        <td>{formatRwf(otherDed)}</td>
                        <td className="mcc-text-warning">{formatRwf(c.deductionsAmount)}</td>
                        <td className="mcc-td-bold mcc-text-primary">{formatRwf(c.netAmount)}</td>
                        <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: '4px' }}>
                            <button
                              type="button"
                              className="mcc-btn mcc-btn-sm mcc-btn-secondary"
                              style={{ padding: '3px 8px', fontSize: '11px' }}
                              onClick={() => downloadCollectorPdf(c.collectorId)}
                              title={isEn ? `Download PDF for ${c.collectorName}` : `Kurohamo PDF ya ${c.collectorName}`}
                            >
                              📄 PDF
                            </button>
                            <button
                              type="button"
                              className="mcc-btn mcc-btn-sm mcc-btn-secondary"
                              style={{ padding: '3px 8px', fontSize: '11px' }}
                              onClick={() => downloadCollectorExcel(c.collectorId)}
                              title={isEn ? `Download Excel for ${c.collectorName}` : `Kurohamo Excel ya ${c.collectorName}`}
                            >
                              📊 Excel
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Expandable Grouped Farmer Section */}
                      {isExpanded && (
                        <tr style={{ background: '#f8fafc' }}>
                          <td colSpan={15} style={{ padding: '16px 20px', borderBottom: '2px solid #cbd5e1' }}>
                            <div style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '14px' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                                <div>
                                  <strong style={{ fontSize: '13px', color: '#105a78' }}>
                                    {isEn
                                      ? `Assigned Farmers under ${c.collectorName} (${assignedFarmers.length} registered)`
                                      : `Aborozi bashamikiye kuri ${c.collectorName} (${assignedFarmers.length})`}
                                  </strong>
                                  <span style={{ fontSize: '12px', color: '#64748b', marginLeft: '10px' }}>
                                    {isEn ? 'Individual farmer accounting figures' : 'Imibare y\'ibaruramari rya buri mworozi'}
                                  </span>
                                </div>
                                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                  <button
                                    type="button"
                                    className="mcc-btn mcc-btn-sm mcc-btn-primary"
                                    onClick={() => downloadCollectorPdf(c.collectorId)}
                                  >
                                    📄 {isEn ? 'Collector & Farmers PDF' : 'Raporo Yuzuye (PDF)'}
                                  </button>
                                  <button
                                    type="button"
                                    className="mcc-btn mcc-btn-sm mcc-btn-secondary"
                                    onClick={() => downloadCollectorExcel(c.collectorId)}
                                  >
                                    📊 {isEn ? 'Excel' : 'Excel'}
                                  </button>
                                </div>
                              </div>

                              {assignedFarmers.length === 0 ? (
                                <p style={{ margin: '8px 0', fontSize: '12px', color: '#64748b', fontStyle: 'italic' }}>
                                  {isEn
                                    ? 'No farmers currently assigned to this collector in this period. Collector retains independent reporting.'
                                    : 'Nta borozi bashamikiye kuri uyu mucunda muri iki gihe. Umucunda agumana ibaruramari rye.'}
                                </p>
                              ) : (
                                <div className="mcc-table-wrapper" style={{ margin: 0 }}>
                                  <table className="mcc-table mcc-table-dense">
                                    <thead>
                                      <tr style={{ background: '#f1f5f9' }}>
                                        <th>#</th>
                                        <th>{isEn ? 'Farmer Code' : 'Kode'}</th>
                                        <th>{isEn ? 'Farmer Name' : 'Umworozi'}</th>
                                        <th>{isEn ? 'Phone / Account' : 'Telefoni / Konti'}</th>
                                        <th style={{ textAlign: 'right' }}>{isEn ? 'AM (L)' : 'Igitondo'}</th>
                                        <th style={{ textAlign: 'right' }}>{isEn ? 'PM (L)' : 'Umugoroba'}</th>
                                        <th style={{ textAlign: 'right' }}>{isEn ? 'Total (L)' : 'Yose (L)'}</th>
                                        <th style={{ textAlign: 'right' }}>{isEn ? 'Price' : 'Igiciro'}</th>
                                        <th style={{ textAlign: 'right' }}>{isEn ? 'Gross (RWF)' : 'Mbisi'}</th>
                                        <th style={{ textAlign: 'right', background: '#eaf4f8', color: '#105a78', fontWeight: 700 }}>Ejoheza (50)</th>
                                        <th style={{ textAlign: 'right' }}>{isEn ? 'Other Ded.' : 'Ibindi'}</th>
                                        <th style={{ textAlign: 'right' }}>{isEn ? 'Net Payable' : 'Ayishyurwa'}</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {assignedFarmers.map((f: any, fIdx: number) => {
                                        const fEjoheza = f.ejohezaAmount !== undefined ? f.ejohezaAmount : ((f.totalLiters || 0) * 50);
                                        const fOther = f.otherDeductionsAmount !== undefined ? f.otherDeductionsAmount : Math.max(0, Number(f.deductionsAmount || 0) - fEjoheza);
                                        return (
                                          <tr key={f.farmerId || fIdx}>
                                            <td>{fIdx + 1}</td>
                                            <td><span className="mcc-code-pill">{f.farmerCode}</span></td>
                                            <td className="mcc-td-bold">{f.farmerName}</td>
                                            <td>
                                              <small style={{ color: '#475569' }}>{f.phone || '—'} {f.bankName ? `· ${f.bankName}` : ''}</small>
                                            </td>
                                            <td style={{ textAlign: 'right' }}>{formatLiters(f.morningLiters)}</td>
                                            <td style={{ textAlign: 'right' }}>{formatLiters(f.eveningLiters)}</td>
                                            <td style={{ textAlign: 'right' }} className="mcc-td-bold">{formatLiters(f.totalLiters)}</td>
                                            <td style={{ textAlign: 'right' }}>{formatRwf(f.pricePerLiter)}</td>
                                            <td style={{ textAlign: 'right' }}>{formatRwf(f.grossAmount)}</td>
                                            <td style={{ textAlign: 'right', background: '#f0f9fd', color: '#105a78', fontWeight: 700 }}>
                                              {formatRwf(fEjoheza)}
                                            </td>
                                            <td style={{ textAlign: 'right' }}>{formatRwf(fOther)}</td>
                                            <td style={{ textAlign: 'right' }} className="mcc-td-bold mcc-text-primary">{formatRwf(f.netAmount)}</td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                    <tfoot>
                                      <tr style={{ background: '#f1f5f9', fontWeight: 700 }}>
                                        <td colSpan={6}>{isEn ? `Subtotal for ${c.collectorName}'s Farmers` : `Igiteranyo cy'Aborozi ba ${c.collectorName}`}</td>
                                        <td style={{ textAlign: 'right' }}>
                                          {formatLiters(assignedFarmers.reduce((s: number, f: any) => s + Number(f.totalLiters || 0), 0))}
                                        </td>
                                        <td>—</td>
                                        <td style={{ textAlign: 'right' }}>
                                          {formatRwf(assignedFarmers.reduce((s: number, f: any) => s + Number(f.grossAmount || 0), 0))}
                                        </td>
                                        <td style={{ textAlign: 'right', background: '#105a78', color: '#ffffff' }}>
                                          {formatRwf(assignedFarmers.reduce((s: number, f: any) => s + Number(f.ejohezaAmount !== undefined ? f.ejohezaAmount : (Number(f.totalLiters || 0) * 50)), 0))}
                                        </td>
                                        <td style={{ textAlign: 'right' }}>
                                          {formatRwf(assignedFarmers.reduce((s: number, f: any) => s + Number(f.otherDeductionsAmount || 0), 0))}
                                        </td>
                                        <td style={{ textAlign: 'right' }}>
                                          {formatRwf(assignedFarmers.reduce((s: number, f: any) => s + Number(f.netAmount || 0), 0))}
                                        </td>
                                      </tr>
                                    </tfoot>
                                  </table>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="mcc-table-total-row">
                  <td colSpan={7}>{isEn ? 'TOTALS (RECONCILED)' : 'IGITERANYO CYOSE (CYAGENZUWE)'}</td>
                  <td>{formatLiters(summary?.totalVolume)}</td>
                  <td>—</td>
                  <td>{formatRwf(summary?.totalGross)}</td>
                  <td style={{ backgroundColor: '#105a78', color: '#ffffff' }}>
                    {formatRwf(summary?.totalEjoheza !== undefined ? summary.totalEjoheza : ((summary?.totalVolume || 0) * 50))}
                  </td>
                  <td>{formatRwf(summary?.totalOtherDeductions !== undefined ? summary.totalOtherDeductions : Math.max(0, Number(summary?.totalDeductions || 0) - (summary?.totalEjoheza || 0)))}</td>
                  <td>{formatRwf(summary?.totalDeductions)}</td>
                  <td>{formatRwf(summary?.totalNet)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
