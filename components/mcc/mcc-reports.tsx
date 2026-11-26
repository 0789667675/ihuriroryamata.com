import React, { useState, useEffect } from 'react';
import { MCCOrgSettings, formatRwf, formatLiters } from './mcc-types';

interface MCCReportsProps {
  settings: MCCOrgSettings | null;
  onNavigateTab: (tab: string) => void;
  lang: 'rw' | 'en';
}

export default function MCCReports({ settings, onNavigateTab, lang }: MCCReportsProps) {
  const [now] = useState(new Date());
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [monthly, setMonthly] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const isEn = lang === 'en';
  const isModeB = settings?.farmerAccountingEnabled || settings?.accountingMode === 'MODE_B';

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/mcc/reports?year=${year}&month=${month}`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setMonthly(data);
      }
    } catch (err) {
      console.error('Failed to load monthly reports:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [year, month]);

  const downloadMonthlyPdf = () => {
    window.open(`/api/mcc/pdf?documentType=monthly_accounting_report&year=${year}&month=${month}`, '_blank');
  };

  const downloadMonthlyExcel = () => {
    window.open(`/api/mcc/excel?documentType=monthly_accounting_report&year=${year}&month=${month}`, '_blank');
  };

  const downloadFarmerDistributionPdf = () => {
    window.open(`/api/mcc/pdf?documentType=consolidated_farmer_distribution&periodType=monthly&year=${year}&month=${month}`, '_blank');
  };

  const collectors = monthly?.collectors || [];
  const farmers = monthly?.farmers || [];

  return (
    <div className="mcc-container">
      {/* Top Banner Card */}
      <div className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge mcc-badge-primary">
              {isEn ? 'GENERAL ACCOUNTING & REPORTS (SECTION 10)' : 'RAPORO N\'IBARURAMARI RUSANGE'}
            </div>
            <h1 className="mcc-card-title">{isEn ? 'Monthly Consolidated Reports' : 'Raporo n\'Ibaruramari Rusange ry\'Ukwezi'}</h1>
            <p className="mcc-card-subtitle">
              {isEn
                ? 'Consolidated monthly accounting combining Period 1 (1–15) and Period 2 (16–Month End) without duplication.'
                : 'Raporo y\'ukwezi kwose igizwe n\'igihe cya 1 (1–15) n\'igihe cya 2 (16–Impera). Nta gukuba kabiri amata cyangwa ubwishyu.'}
            </p>
          </div>
          <div className="mcc-hero-actions">
            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              onClick={downloadMonthlyPdf}
            >
              {isEn ? '📄 Monthly PDF' : '📄 Raporo y\'Ukwezi (PDF)'}
            </button>
            <button
              type="button"
              className="mcc-btn mcc-btn-secondary"
              onClick={downloadMonthlyExcel}
            >
              {isEn ? '📊 Monthly Excel' : '📊 Raporo y\'Ukwezi (Excel)'}
            </button>
            {isModeB && (
              <button
                type="button"
                className="mcc-btn mcc-btn-secondary"
                onClick={downloadFarmerDistributionPdf}
              >
                {isEn ? '📑 Distribution Register (PDF)' : '📑 Urutonde rw\'Iyishyurwa (PDF)'}
              </button>
            )}
          </div>
        </div>

        {/* Month/Year Toolbar */}
        <div className="mcc-toolbar-row">
          <div className="mcc-period-group">
            <label className="mcc-label">{isEn ? 'Select Month & Year:' : 'Hitamo Ukwezi n\'Umwaka:'}</label>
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
        </div>
      </div>

      {/* Monthly Consolidated KPIs */}
      <div className="mcc-grid mcc-grid-6">
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'PERIOD 1 (1–15)' : 'IGIHE CYA 1 (L)'}</div>
          <div className="mcc-stat-value">{formatLiters(monthly?.period1?.totalVolume)}</div>
          <div className="mcc-stat-meta">{formatRwf(monthly?.period1?.totalNet)}</div>
        </div>
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'PERIOD 2 (16–END)' : 'IGIHE CYA 2 (L)'}</div>
          <div className="mcc-stat-value">{formatLiters(monthly?.period2?.totalVolume)}</div>
          <div className="mcc-stat-meta">{formatRwf(monthly?.period2?.totalNet)}</div>
        </div>
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'TOTAL MONTHLY MILK' : 'AMATA YOSE (L)'}</div>
          <div className="mcc-stat-value">{formatLiters(monthly?.totalVolume)}</div>
          <div className="mcc-stat-meta">{formatRwf(monthly?.totalGross)}</div>
        </div>
        <div className="mcc-card mcc-stat-card" style={{ borderLeft: '4px solid #1681ab' }}>
          <div className="mcc-stat-label" style={{ color: '#1681ab', fontWeight: 700 }}>EJOHEZA (50 RWF/L)</div>
          <div className="mcc-stat-value" style={{ color: '#105a78' }}>
            {formatRwf(monthly?.totalEjoheza !== undefined ? monthly.totalEjoheza : ((monthly?.totalVolume || 0) * 50))}
          </div>
          <div className="mcc-stat-meta">{isEn ? '50 RWF per recorded liter' : '50 RWF kuri buri litiro'}</div>
        </div>
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'TOTAL DEDUCTIONS' : 'IBYAKUWEHO (RWF)'}</div>
          <div className="mcc-stat-value mcc-text-warning">{formatRwf(monthly?.totalDeductions)}</div>
          <div className="mcc-stat-meta">{isEn ? 'Includes Ejoheza & others' : 'Harimo Ejoheza n\'ibindi'}</div>
        </div>
        <div className="mcc-card mcc-stat-card mcc-stat-card-highlight">
          <div className="mcc-stat-label">{isEn ? 'NET PAYABLE' : 'AYISHYURWA / NET'}</div>
          <div className="mcc-stat-value">{formatRwf(monthly?.totalNet)}</div>
          <div className="mcc-stat-meta">{isEn ? `Paid: ${formatRwf(monthly?.totalPaid)}` : `Yishyuwe: ${formatRwf(monthly?.totalPaid)}`}</div>
        </div>
      </div>

      {/* Monthly Collector Payroll Table */}
      <div className="mcc-card">
        <h2 className="mcc-card-title">{isEn ? 'Monthly Collector Payroll Consolidation' : 'Payroll y\'Ukwezi Kwose y\'Abacunda'}</h2>
        <p className="mcc-card-subtitle">
          {isEn
            ? 'Monthly summary by collector combining both accounting periods with explicit Ejoheza statutory deduction.'
            : 'Imbonerahamwe y\'ukwezi kwose igaragaza amata, agaciro mbisi, Ejoheza (50 RWF/L), ibindi byakuweho n\'ubwishyu bwa buri mucunda.'}
        </p>

        {loading ? (
          <div className="mcc-loading">{isEn ? 'Consolidating monthly report...' : 'Turimo guhuriza hamwe raporo y\'ukwezi...'}</div>
        ) : collectors.length === 0 ? (
          <div className="mcc-empty-state">
            <p>{isEn ? 'No collector records found for this month.' : 'Nta mibare y\'abacunda yabonetse muri uku kwezi.'}</p>
          </div>
        ) : (
          <div className="mcc-table-wrapper">
            <table className="mcc-table">
              <thead>
                <tr>
                  <th>No</th>
                  <th>{isEn ? 'Code' : 'Kode'}</th>
                  <th>{isEn ? 'Collector Name' : 'Izina ry\'Umucunda'}</th>
                  <th>{isEn ? 'Bank & Account' : 'Banki na Konti'}</th>
                  <th>{isEn ? 'Period 1 (L)' : 'Igihe 1 (L)'}</th>
                  <th>{isEn ? 'Period 2 (L)' : 'Igihe 2 (L)'}</th>
                  <th>{isEn ? 'Monthly Total' : 'Litiro zose'}</th>
                  <th>{isEn ? 'Gross (RWF)' : 'Mbisi'}</th>
                  <th style={{ backgroundColor: '#eaf4f8', color: '#105a78', fontWeight: 700 }}>Ejoheza (50 RWF/L)</th>
                  <th>{isEn ? 'Other Ded.' : 'Ibindi'}</th>
                  <th>{isEn ? 'Total Ded.' : 'Ibyakuweho'}</th>
                  <th>{isEn ? 'Net Payable' : 'Ayishyurwa'}</th>
                  <th>{isEn ? 'Paid' : 'Yishyuwe'}</th>
                  <th>{isEn ? 'Remaining' : 'Hasigaye'}</th>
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
                      <td><span className="mcc-code-pill">{c.collectorCode}</span></td>
                      <td className="mcc-td-bold">{c.collectorName}</td>
                      <td>
                        <div className="mcc-bank-cell">
                          <span className="mcc-bank-name">{c.bankName || 'BK'}</span>
                          <span className="mcc-account-no">{c.accountNumber || '—'}</span>
                        </div>
                      </td>
                      <td>{formatLiters(c.period1Liters)}</td>
                      <td>{formatLiters(c.period2Liters)}</td>
                      <td className="mcc-td-bold">{formatLiters(c.totalLiters)}</td>
                      <td>{formatRwf(c.grossAmount)}</td>
                      <td className="mcc-td-bold" style={{ backgroundColor: '#f0f9fd', color: '#105a78' }}>
                        {formatRwf(ejoheza)}
                      </td>
                      <td>{formatRwf(otherDed)}</td>
                      <td className="mcc-text-warning">{formatRwf(c.deductionsAmount)}</td>
                      <td className="mcc-td-bold mcc-text-primary">{formatRwf(c.netAmount)}</td>
                      <td>{formatRwf(c.amountPaid)}</td>
                      <td className="mcc-td-bold">{formatRwf(c.remainingBalance)}</td>
                      <td>
                        <span className={`mcc-badge ${c.paymentStatus === 'Paid' ? 'mcc-badge-success' : c.paymentStatus === 'Partially paid' ? 'mcc-badge-warning' : 'mcc-badge-neutral'}`}>
                          {c.paymentStatus}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="mcc-table-total-row">
                  <td colSpan={6}>{isEn ? 'MONTHLY TOTAL' : 'IGITERANYO CY\'UKWEZI'}</td>
                  <td>{formatLiters(monthly?.totalVolume)}</td>
                  <td>{formatRwf(monthly?.totalGross)}</td>
                  <td style={{ backgroundColor: '#105a78', color: '#ffffff' }}>
                    {formatRwf(monthly?.totalEjoheza !== undefined ? monthly.totalEjoheza : ((monthly?.totalVolume || 0) * 50))}
                  </td>
                  <td>{formatRwf(monthly?.totalOtherDeductions !== undefined ? monthly.totalOtherDeductions : Math.max(0, Number(monthly?.totalDeductions || 0) - (monthly?.totalEjoheza || 0)))}</td>
                  <td>{formatRwf(monthly?.totalDeductions)}</td>
                  <td>{formatRwf(monthly?.totalNet)}</td>
                  <td>{formatRwf(monthly?.totalPaid)}</td>
                  <td>{formatRwf(monthly?.outstandingBalance)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Optional Monthly Farmer Distribution Table (if Mode B) */}
      {isModeB && farmers.length > 0 && (
        <div className="mcc-card">
          <div className="mcc-card-header-row">
            <div>
              <h2 className="mcc-card-title">{isEn ? 'Farmer Payment Distribution Register' : 'Urutonde rw\'Iyishyurwa ry\'Aborozi'}</h2>
              <p className="mcc-card-subtitle">
                {isEn
                  ? 'Farmer beneficiary distribution schedule across the full month with independent farmer Ejoheza calculation.'
                  : 'Inyandiko y\'iyishyurwa ry\'aborozi bose mu kwezi kose hamwe na Ejoheza (50 RWF/L) kuri buri mworozi.'}
              </p>
            </div>
            <button
              type="button"
              className="mcc-btn mcc-btn-sm mcc-btn-secondary"
              onClick={downloadFarmerDistributionPdf}
            >
              {isEn ? 'Download Distribution Register (PDF)' : 'Kurohamo Urutonde rw\'Iyishyurwa (PDF)'}
            </button>
          </div>

          <div className="mcc-table-wrapper">
            <table className="mcc-table">
              <thead>
                <tr>
                  <th>No</th>
                  <th>{isEn ? 'Farmer' : 'Umworozi'}</th>
                  <th>{isEn ? 'Assigned Collector' : 'Umucunda'}</th>
                  <th>{isEn ? 'Payment Channel' : 'Banki / Uburyo'}</th>
                  <th>{isEn ? 'Period 1 (L)' : 'Igihe 1 (L)'}</th>
                  <th>{isEn ? 'Period 2 (L)' : 'Igihe 2 (L)'}</th>
                  <th>{isEn ? 'Total Liters' : 'Litiro Zose'}</th>
                  <th>{isEn ? 'Gross (RWF)' : 'Mbisi'}</th>
                  <th style={{ backgroundColor: '#eaf4f8', color: '#105a78', fontWeight: 700 }}>Ejoheza (50 RWF/L)</th>
                  <th>{isEn ? 'Deductions' : 'Ibyakuweho'}</th>
                  <th>{isEn ? 'Net Payable' : 'Ayishyurwa'}</th>
                </tr>
              </thead>
              <tbody>
                {farmers.map((f: any, idx: number) => {
                  const ejoheza = f.ejohezaAmount !== undefined ? f.ejohezaAmount : ((f.totalLiters || 0) * 50);
                  const maskedAcc = f.accountNumber ? `(•••• ${String(f.accountNumber).slice(-4)})` : '';
                  return (
                    <tr key={f.farmerId}>
                      <td>{idx + 1}</td>
                      <td className="mcc-td-bold">{f.farmerName}</td>
                      <td>{f.collectorName}</td>
                      <td>{f.bankName || 'BK'} {maskedAcc}</td>
                      <td>{formatLiters(f.period1Liters)}</td>
                      <td>{formatLiters(f.period2Liters)}</td>
                      <td className="mcc-td-bold">{formatLiters(f.totalLiters)}</td>
                      <td>{formatRwf(f.grossAmount)}</td>
                      <td className="mcc-td-bold" style={{ backgroundColor: '#f0f9fd', color: '#105a78' }}>
                        {formatRwf(ejoheza)}
                      </td>
                      <td className="mcc-text-warning">{formatRwf(f.deductionsAmount)}</td>
                      <td className="mcc-td-bold mcc-text-primary">{formatRwf(f.netAmount)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="mcc-table-total-row">
                  <td colSpan={6}>{isEn ? 'FARMER TOTALS' : 'IGITERANYO CY\'ABOROZI'}</td>
                  <td>{formatLiters(monthly?.totalFarmerVolume !== undefined ? monthly.totalFarmerVolume : farmers.reduce((s: number, f: any) => s + Number(f.totalLiters || 0), 0))}</td>
                  <td>{formatRwf(monthly?.totalFarmerGross !== undefined ? monthly.totalFarmerGross : farmers.reduce((s: number, f: any) => s + Number(f.grossAmount || 0), 0))}</td>
                  <td style={{ backgroundColor: '#105a78', color: '#ffffff' }}>
                    {formatRwf(monthly?.totalFarmerEjoheza !== undefined ? monthly.totalFarmerEjoheza : farmers.reduce((s: number, f: any) => s + (f.ejohezaAmount !== undefined ? Number(f.ejohezaAmount) : Number(f.totalLiters || 0) * 50), 0))}
                  </td>
                  <td>{formatRwf(monthly?.totalFarmerDeductions !== undefined ? monthly.totalFarmerDeductions : farmers.reduce((s: number, f: any) => s + Number(f.deductionsAmount || 0), 0))}</td>
                  <td>{formatRwf(monthly?.totalFarmerNet !== undefined ? monthly.totalFarmerNet : farmers.reduce((s: number, f: any) => s + Number(f.netAmount || 0), 0))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
