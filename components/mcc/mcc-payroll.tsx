import React, { useState, useEffect } from 'react';
import { MCCOrgSettings, formatRwf, formatLiters } from './mcc-types';
import { downloadReportFile } from '@/lib/utils/safe-download';

interface MCCPayrollProps {
  settings: MCCOrgSettings | null;
  onNavigateTab: (tab: string) => void;
  lang: 'rw' | 'en';
}

export default function MCCPayroll({ settings, onNavigateTab, lang }: MCCPayrollProps) {
  const [now] = useState(new Date());
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [periodType, setPeriodType] = useState<'first-half' | 'second-half'>('first-half');
  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Payment Modal State
  const [paymentRecord, setPaymentRecord] = useState<any>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Bank Transfer');
  const [payRef, setPayRef] = useState('');
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState('');

  // Approve & Load Error State
  const [approving, setApproving] = useState(false);
  const [confirmApproveOpen, setConfirmApproveOpen] = useState(false);
  const [actionError, setActionError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadStatus, setDownloadStatus] = useState('');

  const isEn = lang === 'en';
  const isModeB = settings?.farmerAccountingEnabled || settings?.accountingMode === 'MODE_B';

  const loadPayroll = async () => {
    try {
      setLoading(true);
      setLoadError('');
      const res = await fetch(`/api/mcc/ukwezi?year=${year}&month=${month}&periodType=${periodType}`, { credentials: 'include' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to load payroll summary.' : 'Ntibyakunze gushaka payroll.'));
      }
      const data = await res.json();
      setSummary(data);
    } catch (err: any) {
      console.error('Failed to load payroll summary:', err);
      setLoadError(err?.message || (isEn ? 'Failed to load payroll summary.' : 'Ntibyakunze gushaka payroll.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPayroll();
  }, [year, month, periodType]);

  const handleApprove = async () => {
    try {
      setApproving(true);
      setActionError('');
      const res = await fetch(`/api/mcc/ukwezi/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          periodType,
          year,
          month,
          notes: 'Approved via MCC Manager Portal',
        }),
        credentials: 'include',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to approve period.' : 'Ntibyakunze kwemeza iyi payroll.'));
      }
      setConfirmApproveOpen(false);
      loadPayroll();
    } catch (err: any) {
      setActionError(err?.message || (isEn ? 'Error approving period.' : 'Habaye ikibazo mu kwemeza payroll.'));
    } finally {
      setApproving(false);
    }
  };

  const openPaymentModal = (record: any) => {
    setPaymentRecord(record);
    const balance = Number(record.remainingBalance ?? record.netAmount ?? 0);
    setPayAmount(String(balance > 0 ? balance : 0));
    setPayMethod('Bank Transfer');
    setPayRef(`PAY-${String(Date.now()).slice(-6)}`);
    setPayError('');
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payAmount || Number(payAmount) <= 0) {
      setPayError(isEn ? 'Amount paid must be greater than 0.' : 'Amafaranga yishyuwe agomba kurenga zero.');
      return;
    }
    try {
      setPaying(true);
      setPayError('');

      // If we don't have a stored payroll ID yet (e.g. before period approval), approve first or save
      let payrollId = paymentRecord.id;
      if (!payrollId) {
        // Auto-approve period so payroll records are persisted
        const appRes = await fetch(`/api/mcc/ukwezi/approve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ periodType, year, month }),
          credentials: 'include',
        });
        if (appRes.ok) {
          const appData = await appRes.json();
          const pRec = (appData.payrollRecords || []).find((pr: any) => Number(pr.mccCollectorId) === Number(paymentRecord.collectorId));
          if (pRec) payrollId = pRec.id;
        }
      }

      if (!payrollId) throw new Error('Payroll record not initialized.');

      const res = await fetch(`/api/mcc/payroll/${payrollId}/payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountPaid: Number(payAmount),
          paymentMethod: payMethod,
          paymentReference: payRef,
        }),
        credentials: 'include',
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Failed to record payment.');
      }

      setPaymentRecord(null);
      loadPayroll();
    } catch (err: any) {
      setPayError(err.message || 'Error recording payment.');
    } finally {
      setPaying(false);
    }
  };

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
        setActionError('');
        setDownloadStatus(isEn ? 'Preparing payroll file...' : 'Dosiye ya payroll iri gutegurwa...');
      },
      onSuccess: (filename) => {
        setDownloadStatus(
          isEn ? `Downloaded safely as ${filename}` : `Dosiye yabitse neza nka ${filename}`
        );
        window.setTimeout(() => setDownloadStatus(''), 5000);
      },
      onError: (msg) => {
        setDownloadStatus('');
        setActionError(msg);
      },
      onFinally: () => {
        setDownloadingKey(null);
      },
    });
  };

  const downloadConsolidatedPdf = () => {
    void triggerExport(
      `payroll-all-pdf-${year}-${month}-${periodType}`,
      `/api/mcc/pdf?documentType=consolidated_collector_payroll&periodType=${periodType}&year=${year}&month=${month}`,
      'pdf',
      `MCC-Payroll-${year}-${month}-${periodType}.pdf`,
    );
  };

  const downloadConsolidatedExcel = () => {
    void triggerExport(
      `payroll-all-excel-${year}-${month}-${periodType}`,
      `/api/mcc/excel?documentType=consolidated_collector_payroll&periodType=${periodType}&year=${year}&month=${month}`,
      'excel',
      `MCC-Payroll-${year}-${month}-${periodType}.xlsx`,
    );
  };

  const downloadCollectorPdf = (colId: number) => {
    void triggerExport(
      `payroll-col-pdf-${colId}-${year}-${month}-${periodType}`,
      `/api/mcc/pdf?documentType=individual_collector_payroll&collectorId=${colId}&periodType=${periodType}&year=${year}&month=${month}`,
      'pdf',
      `Payroll-Collector-${colId}-${year}-${month}-${periodType}.pdf`,
    );
  };

  const downloadCollectorExcel = (colId: number) => {
    void triggerExport(
      `payroll-col-excel-${colId}-${year}-${month}-${periodType}`,
      `/api/mcc/excel?documentType=individual_collector_payroll&collectorId=${colId}&periodType=${periodType}&year=${year}&month=${month}`,
      'excel',
      `Payroll-Collector-${colId}-${year}-${month}-${periodType}.xlsx`,
    );
  };

  const downloadCollectorGroupedPdf = (colId: number) => {
    void triggerExport(
      `payroll-farmers-pdf-${colId}-${year}-${month}-${periodType}`,
      `/api/mcc/pdf?documentType=collector_grouped_farmer_statement&collectorId=${colId}&periodType=${periodType}&year=${year}&month=${month}`,
      'pdf',
      `Farmers-Collector-${colId}-${year}-${month}-${periodType}.pdf`,
    );
  };

  const downloadCollectorGroupedExcel = (colId: number) => {
    void triggerExport(
      `payroll-farmers-excel-${colId}-${year}-${month}-${periodType}`,
      `/api/mcc/excel?documentType=collector_grouped_farmer_statement&collectorId=${colId}&periodType=${periodType}&year=${year}&month=${month}`,
      'excel',
      `Farmers-Collector-${colId}-${year}-${month}-${periodType}.xlsx`,
    );
  };

  const collectorsList: any[] = summary?.payrollRecords && summary.payrollRecords.length > 0
    ? summary.payrollRecords
    : summary?.collectors || [];

  const isApproved = summary?.status === 'Approved' || summary?.status === 'Partially paid' || summary?.status === 'Paid';

  return (
    <div className="mcc-container">
      {/* Top Banner Card */}
      <div className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge mcc-badge-primary">
              {isEn ? 'COLLECTOR PAYROLL (DOCUMENT 1)' : 'PAYROLL Y\'ABACUNDA BOSE'}
            </div>
            <h1 className="mcc-card-title">{isEn ? 'Collector Payroll System' : 'Payroll y\'Abacunda'}</h1>
            <p className="mcc-card-subtitle">
              {isEn
                ? 'Review, approve, and record payments for all MCC milk collectors with independent payroll statements.'
                : 'Ibarurishamari ry\'ubwishyu bw\'abacunda, kwemeza payroll, no kwandika imyishyurire.'}
            </p>
          </div>
          <div className="mcc-hero-actions">
            {!isApproved && !confirmApproveOpen && (
              <button
                type="button"
                className="mcc-btn mcc-btn-success"
                disabled={approving || collectorsList.length === 0}
                onClick={() => { setActionError(''); setConfirmApproveOpen(true); }}
              >
                {approving ? (isEn ? 'Approving...' : 'Biri kwemezwa...') : (isEn ? 'Approve Payroll' : 'Emeza Payroll')}
              </button>
            )}
            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              disabled={Boolean(downloadingKey)}
              onClick={downloadConsolidatedPdf}
            >
              {downloadingKey?.startsWith('payroll-all-pdf') ? (isEn ? 'Preparing PDF...' : 'PDF irakorwa...') : (isEn ? 'Payroll PDF' : 'Payroll (PDF)')}
            </button>
            <button
              type="button"
              className="mcc-btn mcc-btn-secondary"
              disabled={Boolean(downloadingKey)}
              onClick={downloadConsolidatedExcel}
            >
              {downloadingKey?.startsWith('payroll-all-excel') ? (isEn ? 'Preparing Excel...' : 'Excel irakorwa...') : (isEn ? 'Payroll Excel' : 'Payroll (Excel)')}
            </button>
          </div>
        </div>

        {downloadStatus && (
          <div className="mcc-alert-info" role="status" style={{ marginTop: 12 }}>
            {downloadStatus}
          </div>
        )}

        {confirmApproveOpen && (
          <div className="mcc-alert-info" style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>
              {isEn
                ? 'Confirm payroll approval? Period figures will be locked and frozen for official records.'
                : "Uremeza ko wemeje iyi payroll? Imibare y'amateka izabikwa burundu ntishobore guhinduka."}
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
            <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" onClick={loadPayroll}>
              {isEn ? 'Retry' : 'Ongera ugerageze'}
            </button>
          </div>
        )}

        {/* Period Selector */}
        <div className="mcc-toolbar-row">
          <div className="mcc-period-group">
            <label className="mcc-label">{isEn ? 'Period:' : 'Igihe:'}</label>
            <select
              className="mcc-select"
              value={periodType}
              onChange={(e) => setPeriodType(e.target.value as any)}
            >
              <option value="first-half">{isEn ? '1–15 (First Half)' : '1–15 (Igihe cya Mbere)'}</option>
              <option value="second-half">{isEn ? '16–Month End' : '16–Impera z\'Ukwezi'}</option>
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

      {/* KPI Cards Strip */}
      <div className="mcc-grid mcc-grid-5">
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'TOTAL LITERS' : 'AMATA YOSE (L)'}</div>
          <div className="mcc-stat-value">{formatLiters(summary?.totalVolume)}</div>
        </div>
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'GROSS AMOUNT' : 'AGACIRO MBISI (RWF)'}</div>
          <div className="mcc-stat-value">{formatRwf(summary?.totalGross)}</div>
        </div>
        <div className="mcc-card mcc-stat-card" style={{ borderLeft: '4px solid #1681ab' }}>
          <div className="mcc-stat-label" style={{ color: '#1681ab', fontWeight: 700 }}>EJOHEZA (50 RWF/L)</div>
          <div className="mcc-stat-value" style={{ color: '#105a78' }}>
            {formatRwf(summary?.totalEjoheza !== undefined ? summary.totalEjoheza : ((summary?.totalVolume || 0) * 50))}
          </div>
          <div className="mcc-stat-meta">{isEn ? '50 RWF/L statutory' : '50 RWF kuri buri litiro'}</div>
        </div>
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'TOTAL DEDUCTIONS' : 'IBYAKUWEHO (RWF)'}</div>
          <div className="mcc-stat-value mcc-text-warning">{formatRwf(summary?.totalDeductions)}</div>
        </div>
        <div className="mcc-card mcc-stat-card mcc-stat-card-highlight">
          <div className="mcc-stat-label">{isEn ? 'NET PAYABLE' : 'AYISHYURWA / NET (RWF)'}</div>
          <div className="mcc-stat-value">{formatRwf(summary?.totalNet)}</div>
          <div className="mcc-stat-meta">
            {isEn ? `Paid: ${formatRwf(summary?.totalPaid)} | Rem: ${formatRwf(summary?.outstandingBalance)}` : `Yishyuwe: ${formatRwf(summary?.totalPaid)} | Hasigaye: ${formatRwf(summary?.outstandingBalance)}`}
          </div>
        </div>
      </div>

      {/* Payroll Table */}
      <div className="mcc-card">
        {loading ? (
          <div className="mcc-loading">{isEn ? 'Calculating payroll...' : 'Turimo kubara payroll...'}</div>
        ) : collectorsList.length === 0 ? (
          <div className="mcc-empty-state">
            <p>{isEn ? 'No collector milk recorded for this period.' : 'Nta mata y\'abacunda yanditse muri iki gihe.'}</p>
          </div>
        ) : (
          <div className="mcc-table-wrapper">
            <table className="mcc-table">
              <thead>
                <tr>
                  <th>No</th>
                  <th>{isEn ? 'Code' : 'Kode'}</th>
                  <th>{isEn ? 'Collector' : 'Umucunda'}</th>
                  <th>{isEn ? 'Bank & Account' : 'Banki na Konti'}</th>
                  <th>{isEn ? 'Liters (L)' : 'Litiro (L)'}</th>
                  <th>{isEn ? 'Rate' : 'Igiciro'}</th>
                  <th>{isEn ? 'Gross (RWF)' : 'Mbisi'}</th>
                  <th style={{ backgroundColor: '#eaf4f8', color: '#105a78', fontWeight: 700 }}>Ejoheza (50 RWF/L)</th>
                  <th>{isEn ? 'Other Ded.' : 'Ibindi'}</th>
                  <th>{isEn ? 'Total Ded.' : 'Ibyakuweho'}</th>
                  <th>{isEn ? 'Net Payable' : 'Ayishyurwa'}</th>
                  <th>{isEn ? 'Paid' : 'Yishyuwe'}</th>
                  <th>{isEn ? 'Remaining' : 'Hasigaye'}</th>
                  <th>{isEn ? 'Status' : 'Imiterere'}</th>
                  <th style={{ textAlign: 'right' }}>{isEn ? 'Actions' : 'Ibikorwa'}</th>
                </tr>
              </thead>
              <tbody>
                {collectorsList.map((c, idx) => {
                  const ejoheza = c.ejohezaAmount !== undefined ? c.ejohezaAmount : ((c.totalLiters || 0) * 50);
                  const otherDed = c.otherDeductionsAmount !== undefined ? c.otherDeductionsAmount : Math.max(0, Number(c.deductionsAmount || 0) - ejoheza);
                  return (
                    <tr key={c.id || c.collectorId}>
                      <td>{idx + 1}</td>
                      <td><span className="mcc-code-pill">{c.collectorCode}</span></td>
                      <td className="mcc-td-bold">{c.collectorName || c.name}</td>
                      <td>
                        <div className="mcc-bank-cell">
                          <span className="mcc-bank-name">{c.bankName || 'BK'}</span>
                          <span className="mcc-account-no">{c.accountNumber || '—'}</span>
                        </div>
                      </td>
                      <td className="mcc-td-bold">{formatLiters(c.totalLiters)}</td>
                      <td>{formatRwf((c.pricePerLiter || 400) + (c.additionalRate || 0))}</td>
                      <td>{formatRwf(c.grossAmount)}</td>
                      <td className="mcc-td-bold" style={{ backgroundColor: '#f0f9fd', color: '#105a78' }}>
                        {formatRwf(ejoheza)}
                      </td>
                      <td>{formatRwf(otherDed)}</td>
                      <td className="mcc-text-warning">{formatRwf(c.deductionsAmount)}</td>
                      <td className="mcc-td-bold mcc-text-primary">{formatRwf(c.netAmount)}</td>
                      <td>{formatRwf(c.amountPaid || 0)}</td>
                      <td className="mcc-td-bold">{formatRwf(c.remainingBalance ?? c.netAmount)}</td>
                      <td>
                        <span className={`mcc-badge ${c.paymentStatus === 'Paid' ? 'mcc-badge-success' : c.paymentStatus === 'Partially paid' ? 'mcc-badge-warning' : 'mcc-badge-neutral'}`}>
                          {c.paymentStatus || 'Draft'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="mcc-btn-group" style={{ justifyContent: 'flex-end', flexWrap: 'wrap', gap: 4 }}>
                          <button
                            type="button"
                            className="mcc-btn mcc-btn-xs mcc-btn-primary"
                            onClick={() => openPaymentModal(c)}
                          >
                            {isEn ? 'Pay' : 'Ishyura'}
                          </button>
                          <button
                            type="button"
                            className="mcc-btn mcc-btn-xs mcc-btn-secondary"
                            disabled={Boolean(downloadingKey)}
                            title={isEn ? 'Download Collector Payroll Statement (PDF)' : "Kurohamo Payroll y'Umucunda (PDF)"}
                            onClick={() => downloadCollectorPdf(c.mccCollectorId || c.collectorId || c.id)}
                          >
                            {isEn ? 'Payroll PDF' : 'Payroll PDF'}
                          </button>
                          <button
                            type="button"
                            className="mcc-btn mcc-btn-xs mcc-btn-secondary"
                            disabled={Boolean(downloadingKey)}
                            title={isEn ? 'Download Collector Payroll Statement (Excel)' : "Kurohamo Payroll y'Umucunda (Excel)"}
                            onClick={() => downloadCollectorExcel(c.mccCollectorId || c.collectorId || c.id)}
                          >
                            {isEn ? 'Payroll Excel' : 'Payroll Excel'}
                          </button>
                          {isModeB && (
                            <>
                              <button
                                type="button"
                                className="mcc-btn mcc-btn-xs"
                                style={{ backgroundColor: '#eaf4f8', color: '#105a78', border: '1px solid #cad9df' }}
                                disabled={Boolean(downloadingKey)}
                                title={isEn ? 'Collector Report with Farmers Grouped (PDF)' : "Raporo y'Umucunda n'Aborozi be (PDF)"}
                                onClick={() => downloadCollectorGroupedPdf(c.mccCollectorId || c.collectorId || c.id)}
                              >
                                {isEn ? '+Farmers PDF' : '+Aborozi PDF'}
                              </button>
                              <button
                                type="button"
                                className="mcc-btn mcc-btn-xs"
                                style={{ backgroundColor: '#eaf4f8', color: '#105a78', border: '1px solid #cad9df' }}
                                disabled={Boolean(downloadingKey)}
                                title={isEn ? 'Collector Report with Farmers Grouped (Excel)' : "Raporo y'Umucunda n'Aborozi be (Excel)"}
                                onClick={() => downloadCollectorGroupedExcel(c.mccCollectorId || c.collectorId || c.id)}
                              >
                                {isEn ? '+Farmers Excel' : '+Aborozi Excel'}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Record Payment */}
      {paymentRecord && (
        <div className="mcc-modal-backdrop" onClick={() => setPaymentRecord(null)}>
          <div className="mcc-modal" onClick={(e) => e.stopPropagation()}>
            <div className="mcc-modal-header">
              <h2>{isEn ? 'Record Collector Payment' : 'Andika Ubwishyu bw\'Umucunda'}</h2>
              <button type="button" className="mcc-modal-close" onClick={() => setPaymentRecord(null)}>×</button>
            </div>
            <form onSubmit={handleRecordPayment} className="mcc-form">
              {payError && <div className="mcc-alert-danger">{payError}</div>}

              <div className="mcc-payment-summary-box">
                <div>
                  <div className="mcc-label">{isEn ? 'Collector' : 'Umucunda'}:</div>
                  <div className="mcc-td-bold">{paymentRecord.collectorName || paymentRecord.name} ({paymentRecord.collectorCode})</div>
                </div>
                <div>
                  <div className="mcc-label">{isEn ? 'Bank Account' : 'Konti ya Banki'}:</div>
                  <div>{paymentRecord.bankName || 'BK'} - {paymentRecord.accountNumber || '—'}</div>
                </div>
                <div>
                  <div className="mcc-label">{isEn ? 'Gross Amount' : 'Agaciro Mbisi'}:</div>
                  <div className="mcc-td-bold">{formatRwf(paymentRecord.grossAmount)}</div>
                </div>
                <div>
                  <div className="mcc-label">Ejoheza (50 RWF/L):</div>
                  <div className="mcc-td-bold" style={{ color: '#105a78' }}>
                    {formatRwf(paymentRecord.ejohezaAmount !== undefined ? paymentRecord.ejohezaAmount : ((paymentRecord.totalLiters || 0) * 50))}
                  </div>
                </div>
                <div>
                  <div className="mcc-label">{isEn ? 'Total Net Payable' : 'Ayishyurwa Yose'}:</div>
                  <div className="mcc-td-bold mcc-text-primary">{formatRwf(paymentRecord.netAmount)}</div>
                </div>
                <div>
                  <div className="mcc-label">{isEn ? 'Remaining Balance' : 'Asigaye Kwishyurwa'}:</div>
                  <div className="mcc-td-bold">{formatRwf(paymentRecord.remainingBalance ?? paymentRecord.netAmount)}</div>
                </div>
              </div>

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Amount to Pay (RWF) *' : 'Amafaranga Wishyuye (RWF) *'}</label>
                  <input
                    type="number"
                    className="mcc-input"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                </div>
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Payment Method' : 'Uburyo bwo Kwishyura'}</label>
                  <select
                    className="mcc-select"
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                  >
                    <option value="Bank Transfer">Bank Transfer (Bisi ya Banki)</option>
                    <option value="Financial Institution">Financial Institution (Ikigo cy'Imari)</option>
                    <option value="Mobile Money">Mobile Money (MoMo)</option>
                    <option value="Cash">Cash (Mu Ntoki)</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
              </div>

              <div className="mcc-form-field">
                <label className="mcc-label">{isEn ? 'Payment Reference / Slip No.' : 'Numero y\'Inyemezabwishyu (Reference / Slip)'}</label>
                <input
                  type="text"
                  className="mcc-input"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="e.g. TX-98432"
                />
              </div>

              <div className="mcc-modal-footer">
                <button
                  type="button"
                  className="mcc-btn mcc-btn-secondary"
                  onClick={() => setPaymentRecord(null)}
                >
                  {isEn ? 'Cancel' : 'Reka'}
                </button>
                <button
                  type="submit"
                  className="mcc-btn mcc-btn-primary"
                  disabled={paying}
                >
                  {paying ? (isEn ? 'Recording...' : 'Biri kwandikwa...') : (isEn ? 'Confirm Payment' : 'Emeza Ubwishyu')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
