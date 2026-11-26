import React, { useState, useEffect } from 'react';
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

  const isEn = lang === 'en';

  const loadPeriod = async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/mcc/ukwezi?year=${year}&month=${month}&periodType=${periodType}`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setSummary(data);
      }
    } catch (err) {
      console.error('Failed to load MCC ukwezi:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPeriod();
  }, [year, month, periodType]);

  const handleApprove = async () => {
    if (!confirm(isEn
      ? 'Confirm approval of this 15-day accounting report? The historical values will be frozen.'
      : 'Uremeza ko wemeje iyi raporo y\'iminsi 15? Imibare yayo irahita ibikwa mu mateka.')) {
      return;
    }
    try {
      setApproving(true);
      const res = await fetch(`/api/mcc/ukwezi/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ periodType, year, month }),
        credentials: 'include',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Approval failed.');
      }
      loadPeriod();
    } catch (err: any) {
      alert(err.message || 'Error approving period.');
    } finally {
      setApproving(false);
    }
  };

  const download15DayPdf = () => {
    window.open(`/api/mcc/pdf?documentType=15day_accounting_report&periodType=${periodType}&year=${year}&month=${month}`, '_blank');
  };

  const download15DayExcel = () => {
    window.open(`/api/mcc/excel?documentType=15day_accounting_report&periodType=${periodType}&year=${year}&month=${month}`, '_blank');
  };

  const isApproved = summary?.status === 'Approved' || summary?.status === 'Partially paid' || summary?.status === 'Paid';
  const collectors = summary?.collectors || [];

  return (
    <div className="mcc-container">
      {/* Top Card */}
      <div className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge mcc-badge-primary">
              {isEn ? 'FIFTEEN-DAY UKWEZI ACCOUNTING (DOCUMENT 5)' : 'IBARURAMARI RY\'IMINSI 15 (UKWEZI)'}
            </div>
            <h1 className="mcc-card-title">{isEn ? '15-Day Ukwezi Accounting' : 'Ibaruramari ry\'Ukwezi (Iminsi 15)'}</h1>
            <p className="mcc-card-subtitle">
              {isEn
                ? 'Cooperative milk accounting for Period 1 (1–15) and Period 2 (16–Month End). Complete reconciliation and approvals.'
                : 'Ibarurishamari ry\'iminsi 15 (1–15 n\'iya 16–Impera). Kwemeza imibare n\'ubugenzuzi bwa buri mucunda.'}
            </p>
          </div>
          <div className="mcc-hero-actions">
            {!isApproved && (
              <button
                type="button"
                className="mcc-btn mcc-btn-success"
                disabled={approving || collectors.length === 0}
                onClick={handleApprove}
              >
                {approving ? (isEn ? 'Approving...' : 'Biri kwemezwa...') : (isEn ? '✓ Approve 15-Day Report' : '✓ Emeza Raporo y\'Iminsi 15')}
              </button>
            )}
            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              onClick={download15DayPdf}
            >
              {isEn ? '📄 15-Day PDF' : '📄 Raporo y\'Iminsi 15 (PDF)'}
            </button>
            <button
              type="button"
              className="mcc-btn mcc-btn-secondary"
              onClick={download15DayExcel}
            >
              {isEn ? '📊 15-Day Excel' : '📊 Raporo y\'Iminsi 15 (Excel)'}
            </button>
          </div>
        </div>

        {/* Period Selector */}
        <div className="mcc-toolbar-row">
          <div className="mcc-period-group">
            <label className="mcc-label">{isEn ? 'Period Selection:' : 'Guhitamo Igihe:'}</label>
            <select
              className="mcc-select"
              value={periodType}
              onChange={(e) => setPeriodType(e.target.value as any)}
            >
              <option value="first-half">{isEn ? 'Period 1: 1–15' : 'Igihe cya 1: 1–15'}</option>
              <option value="second-half">{isEn ? 'Period 2: 16–Month End' : 'Igihe cya 2: 16–Impera z\'Ukwezi'}</option>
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

          <div className="mcc-status-pill">
            <span className={`mcc-badge ${isApproved ? 'mcc-badge-success' : 'mcc-badge-neutral'}`}>
              {summary?.status || (isEn ? 'Draft' : 'Iteganywa')}
            </span>
          </div>
        </div>
      </div>

      {/* 10-Step Reconciliation Highlights */}
      <div className="mcc-grid mcc-grid-5">
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">1. {isEn ? 'RECORDED MILK' : 'AMATA MEZA YOSE'}</div>
          <div className="mcc-stat-value">{formatLiters(summary?.totalVolume)}</div>
          <div className="mcc-stat-meta">{summary?.startDate} → {summary?.endDate}</div>
        </div>
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">2. {isEn ? 'GROSS MILK VALUE' : 'AGACIRO MBISI (RWF)'}</div>
          <div className="mcc-stat-value">{formatRwf(summary?.totalGross)}</div>
          <div className="mcc-stat-meta">{isEn ? 'Based on actual rates' : 'Hagendewe ku biciro'}</div>
        </div>
        <div className="mcc-card mcc-stat-card" style={{ borderLeft: '4px solid #1681ab' }}>
          <div className="mcc-stat-label" style={{ color: '#1681ab', fontWeight: 700 }}>3. EJOHEZA (50 RWF/L)</div>
          <div className="mcc-stat-value" style={{ color: '#105a78' }}>
            {formatRwf(summary?.totalEjoheza !== undefined ? summary.totalEjoheza : ((summary?.totalVolume || 0) * 50))}
          </div>
          <div className="mcc-stat-meta">{isEn ? '50 RWF per liter' : '50 RWF kuri buri litiro'}</div>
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

      {/* Collector Reconciliation Table */}
      <div className="mcc-card">
        <h2 className="mcc-card-title">{isEn ? 'Collector Level Reconciliation' : 'Imbonerahamwe y\'Ibaruramari ry\'Abacunda'}</h2>
        <p className="mcc-card-subtitle">
          {isEn
            ? 'Detailed accounting breakdown for each registered collector in this 15-day period with explicit Ejoheza statutory deduction.'
            : 'Imbonerahamwe igaragaza litiro zose, agaciro mbisi, Ejoheza (50 RWF/L), ibyakuweho n\'amafaranga asigara kuri buri mucunda.'}
        </p>

        {loading ? (
          <div className="mcc-loading">{isEn ? 'Calculating 15-day reconciliation...' : 'Turimo gukora ibaruramari...'}</div>
        ) : collectors.length === 0 ? (
          <div className="mcc-empty-state">
            <p>{isEn ? 'No milk records found for this period.' : 'Nta mata yanditswe muri iki gihe cy\'iminsi 15.'}</p>
          </div>
        ) : (
          <div className="mcc-table-wrapper">
            <table className="mcc-table">
              <thead>
                <tr>
                  <th>No</th>
                  <th>{isEn ? 'Collector' : 'Umucunda'}</th>
                  <th>{isEn ? 'Days Active' : 'Iminsi Yazanye'}</th>
                  <th>{isEn ? 'Morning (L)' : 'Igitondo (L)'}</th>
                  <th>{isEn ? 'Evening (L)' : 'Umugoroba (L)'}</th>
                  <th>{isEn ? 'Total Liters' : 'Litiro Zose'}</th>
                  <th>{isEn ? 'Rate' : 'Igiciro'}</th>
                  <th>{isEn ? 'Gross (RWF)' : 'Mbisi'}</th>
                  <th style={{ backgroundColor: '#eaf4f8', color: '#105a78', fontWeight: 700 }}>Ejoheza (50 RWF/L)</th>
                  <th>{isEn ? 'Other Ded.' : 'Ibindi'}</th>
                  <th>{isEn ? 'Total Ded.' : 'Ibyakuweho'}</th>
                  <th>{isEn ? 'Net Payable' : 'Ayishyurwa'}</th>
                  <th>{isEn ? 'Status' : 'Imiterere'}</th>
                </tr>
              </thead>
              <tbody>
                {collectors.map((c: any, idx: number) => {
                  const ejoheza = c.ejohezaAmount !== undefined ? c.ejohezaAmount : ((c.totalLiters || 0) * 50);
                  const otherDed = c.otherDeductionsAmount !== undefined ? c.otherDeductionsAmount : Math.max(0, Number(c.deductionsAmount || 0) - ejoheza);
                  return (
                    <tr key={c.collectorId}>
                      <td>{idx + 1}</td>
                      <td className="mcc-td-bold">{c.collectorName} ({c.collectorCode})</td>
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
                      <td>
                        <span className="mcc-badge mcc-badge-neutral">{c.paymentStatus || 'Draft'}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="mcc-table-total-row">
                  <td colSpan={5}>{isEn ? 'TOTALS' : 'IGITERANYO CYOSE'}</td>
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
