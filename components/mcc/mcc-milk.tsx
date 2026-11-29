import React, { useState, useEffect, useCallback } from 'react';
import { MCCDailyMilk, MCCCollector, MCCOrgSettings, formatRwf, formatLiters } from './mcc-types';
import MCCMilkGrid from './mcc-milk-grid';

interface MCCMilkProps {
  settings: MCCOrgSettings | null;
  onNavigateTab: (tab: string) => void;
  lang: 'rw' | 'en';
}

export default function MCCMilk({ settings, onNavigateTab, lang }: MCCMilkProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'log'>('grid');
  const [records, setRecords] = useState<MCCDailyMilk[]>([]);
  const [collectors, setCollectors] = useState<MCCCollector[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Filters
  const todayStr = new Date().toISOString().slice(0, 10);
  const [filterDate, setFilterDate] = useState(todayStr);
  const [filterCollector, setFilterCollector] = useState('');
  const [useDateRange, setUseDateRange] = useState(false);
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<MCCDailyMilk | null>(null);
  const [formDate, setFormDate] = useState(todayStr);
  const [formCollectorId, setFormCollectorId] = useState('');
  const [formMorning, setFormMorning] = useState('');
  const [formEvening, setFormEvening] = useState('');
  const [formPrice, setFormPrice] = useState('');
  const [formAddRate, setFormAddRate] = useState('');
  const [formDeductions, setFormDeductions] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formReason, setFormReason] = useState('');
  const [formError, setFormError] = useState('');
  const [duplicateConfirmed, setDuplicateConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Void Modal State
  const [voidRecordId, setVoidRecordId] = useState<number | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidError, setVoidError] = useState('');
  const [voidSubmitting, setVoidSubmitting] = useState(false);

  const isEn = lang === 'en';

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');

      const cRes = await fetch(`/api/mcc/collectors`, { credentials: 'include' });
      if (!cRes.ok) {
        const err = await cRes.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to load collectors.' : 'Ntibyakunze gushaka abacunda.'));
      }
      const cData = await cRes.json();
      setCollectors(Array.isArray(cData) ? cData : []);

      let url = `/api/mcc/milk?`;
      if (useDateRange) {
        url += `startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`;
      } else {
        url += `date=${encodeURIComponent(filterDate)}`;
      }
      if (filterCollector) url += `&collectorId=${encodeURIComponent(filterCollector)}`;

      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to load daily milk records.' : 'Ntibyakunze gushaka amata ya buri munsi.'));
      }
      const data = await res.json();
      // Keep daily MCC intake strictly collector-level (mccFarmerId == null)
      const collectorOnly = (Array.isArray(data) ? data : []).filter((r: MCCDailyMilk) => !r.mccFarmerId);
      setRecords(collectorOnly);
    } catch (err: any) {
      console.error('Failed to load milk records:', err);
      setLoadError(err?.message || (isEn ? 'Failed to load milk records.' : 'Ntibyakunze gushaka amata.'));
    } finally {
      setLoading(false);
    }
  }, [filterDate, startDate, endDate, useDateRange, filterCollector, isEn]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Auto-fill collector rate when collector selection or settings change (only for new records)
  useEffect(() => {
    if (editingRecord || !formCollectorId) return;
    const col = collectors.find((c) => Number(c.id) === Number(formCollectorId));
    if (col) {
      setFormPrice(String(col.customPricePerLiter || settings?.baseMilkPrice || 400));
      setFormAddRate(String(col.customAdditionalRate || settings?.additionalRate || 0));
    }
  }, [formCollectorId, collectors, settings, editingRecord]);

  const openRecordModal = () => {
    const firstCol = collectors.find((c) => c.status !== 'inactive') || collectors[0];
    setEditingRecord(null);
    setFormDate(filterDate || todayStr);
    setFormCollectorId(firstCol?.id ? String(firstCol.id) : '');
    setFormMorning('');
    setFormEvening('');
    const baseP = firstCol?.customPricePerLiter || settings?.baseMilkPrice || 400;
    const addR = firstCol?.customAdditionalRate || settings?.additionalRate || 0;
    setFormPrice(String(baseP));
    setFormAddRate(String(addR));
    setFormDeductions('');
    setFormNotes('');
    setFormReason('');
    setFormError('');
    setDuplicateConfirmed(false);
    setIsModalOpen(true);
  };

  const openEditModal = (r: MCCDailyMilk) => {
    setEditingRecord(r);
    setFormDate(r.recordDate);
    setFormCollectorId(String(r.mccCollectorId));
    setFormMorning(String(r.morningLiters));
    setFormEvening(String(r.eveningLiters));
    setFormPrice(String(r.pricePerLiter));
    setFormAddRate(String(r.additionalRate));
    setFormDeductions(String(r.deductionsAmount));
    setFormNotes(r.notes || '');
    setFormReason('');
    setFormError('');
    setDuplicateConfirmed(false);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formCollectorId) {
      setFormError(isEn ? 'Please select a collector.' : 'Hitamo umucunda.');
      return;
    }
    const m = Number(formMorning || 0);
    const ev = Number(formEvening || 0);
    if (m <= 0 && ev <= 0) {
      setFormError(isEn ? 'Morning or evening milk quantity must be greater than 0.' : "Amata y'igitondo cyangwa umugoroba agomba kurenga zero.");
      return;
    }

    if (!editingRecord && !duplicateConfirmed) {
      const isDuplicate = records.some(
        (r) =>
          r.recordDate === formDate
          && Number(r.mccCollectorId) === Number(formCollectorId)
          && !r.mccFarmerId
          && r.status === 'valid'
      );
      if (isDuplicate) {
        setDuplicateConfirmed(true);
        setFormError(
          isEn
            ? 'A delivery already exists for this collector on this date. Submit again to confirm recording an additional entry.'
            : 'Hari andi mata asanzwe yanditse kuri uyu munsi n’uyu mucunda. Kanda kongera ubike niba ushaka kuyongera.'
        );
        return;
      }
    }

    try {
      setSubmitting(true);
      setFormError('');
      const payload = {
        mccCollectorId: Number(formCollectorId),
        mccFarmerId: null,
        recordDate: formDate,
        morningLiters: m,
        eveningLiters: ev,
        pricePerLiter: Number(formPrice || 400),
        additionalRate: Number(formAddRate || 0),
        deductionsAmount: Number(formDeductions || 0),
        notes: formNotes || null,
        reason: formReason || 'Correction',
      };

      const url = editingRecord ? `/api/mcc/milk/${editingRecord.id}` : `/api/mcc/milk`;
      const method = editingRecord ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to save daily milk.' : 'Ntibyakunze kubika amata.'));
      }

      setIsModalOpen(false);
      setDuplicateConfirmed(false);
      loadData();
    } catch (err: any) {
      setFormError(err?.message || (isEn ? 'Error saving milk record.' : 'Habaye ikibazo mu kubika amata.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidReason.trim() || !voidRecordId) return;
    try {
      setVoidSubmitting(true);
      setVoidError('');
      const res = await fetch(`/api/mcc/milk/${voidRecordId}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: voidReason.trim() }),
        credentials: 'include',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to void record.' : 'Ntibyakunze gutesha agaciro aya mata.'));
      }
      setVoidRecordId(null);
      setVoidReason('');
      loadData();
    } catch (err: any) {
      setVoidError(err instanceof Error ? err.message : (isEn ? 'Error voiding record.' : 'Habaye ikibazo mu gutesha agaciro.'));
    } finally {
      setVoidSubmitting(false);
    }
  };

  // Calculations for modal preview
  const mVal = Number(formMorning || 0);
  const evVal = Number(formEvening || 0);
  const totL = Number((mVal + evVal).toFixed(2));
  const prVal = Number(formPrice || 400);
  const addVal = Number(formAddRate || 0);
  const grossVal = Number((totL * (prVal + addVal)).toFixed(2));
  const dedVal = Number(formDeductions || 0);
  const netVal = Number((grossVal - dedVal).toFixed(2));

  // Totals for filtered records
  const validRecords = records.filter((r) => r.status === 'valid');
  const sumMorning = validRecords.reduce((s, r) => s + Number(r.morningLiters || 0), 0);
  const sumEvening = validRecords.reduce((s, r) => s + Number(r.eveningLiters || 0), 0);
  const sumTotalL = validRecords.reduce((s, r) => s + Number(r.totalLiters || 0), 0);
  const sumGross = validRecords.reduce((s, r) => s + Number(r.grossAmount || 0), 0);
  const sumNet = validRecords.reduce((s, r) => s + Number(r.netAmount || 0), 0);

  return (
    <div className="mcc-container">
      {/* Top Banner & Actions */}
      <div className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge mcc-badge-primary">
              {isEn ? 'COLLECTOR DAILY MILK INTAKE' : "IKAYE Y'AMATA Y'ABACUNDA"}
            </div>
            <h1 className="mcc-card-title">{isEn ? 'Daily Milk Register (Collectors)' : 'Amata ya Buri Munsi (Abacunda)'}</h1>
            <p className="mcc-card-subtitle">
              {isEn
                ? 'Record daily morning and evening collector deliveries cleanly. Individual farmer distributions are handled separately under Farmers / Ifishi.'
                : "Injiza amata y'igitondo n'ay'umugoroba ya buri mucunda. Aborozi ku giti cyabo bakurikiranwa mu bice by'Aborozi n'Ifishi."}
            </p>
          </div>
          <div className="mcc-hero-actions">
            <div className="mcc-mode-toggle">
              <button
                type="button"
                className={`mcc-btn mcc-btn-xs ${viewMode === 'grid' ? 'mcc-btn-primary' : 'mcc-btn-secondary'}`}
                onClick={() => setViewMode('grid')}
                style={{ border: 'none' }}
              >
                {isEn ? 'Fast Collector Sheet' : 'Urutonde rw’Abacunda'}
              </button>
              <button
                type="button"
                className={`mcc-btn mcc-btn-xs ${viewMode === 'log' ? 'mcc-btn-primary' : 'mcc-btn-secondary'}`}
                onClick={() => setViewMode('log')}
                style={{ border: 'none' }}
              >
                {isEn ? 'Delivery Log' : "Urutonde rw'Ibyanditswe"}
              </button>
            </div>
            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              onClick={openRecordModal}
            >
              {isEn ? '+ Record Single Delivery' : '+ Injiza Amata'}
            </button>
          </div>
        </div>

        {/* Toolbar & Filter Controls (Log Mode only) */}
        {viewMode === 'log' && (
          <div className="mcc-toolbar-row">
            <div className="mcc-date-controls">
              <button
                type="button"
                className={`mcc-btn mcc-btn-xs ${!useDateRange ? 'mcc-btn-primary' : 'mcc-btn-secondary'}`}
                onClick={() => setUseDateRange(false)}
              >
                {isEn ? 'Single Day' : 'Umunsi Umwe'}
              </button>
              <button
                type="button"
                className={`mcc-btn mcc-btn-xs ${useDateRange ? 'mcc-btn-primary' : 'mcc-btn-secondary'}`}
                onClick={() => setUseDateRange(true)}
              >
                {isEn ? 'Date Range' : 'Igihe (Kuva–Kugeza)'}
              </button>

              {!useDateRange ? (
                <input
                  type="date"
                  className="mcc-input mcc-input-date"
                  value={filterDate}
                  onChange={(e) => setFilterDate(e.target.value)}
                />
              ) : (
                <div className="mcc-date-range-inputs">
                  <input
                    type="date"
                    className="mcc-input mcc-input-date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                  <span className="mcc-range-sep">→</span>
                  <input
                    type="date"
                    className="mcc-input mcc-input-date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </div>
              )}
            </div>

            <div className="mcc-filter-group">
              <select
                className="mcc-select"
                value={filterCollector}
                onChange={(e) => setFilterCollector(e.target.value)}
              >
                <option value="">{isEn ? 'All Collectors' : 'Abacunda Bose'}</option>
                {collectors.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.collectorCode})</option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {viewMode === 'grid' ? (
        <MCCMilkGrid
          settings={settings}
          collectors={collectors}
          selectedDate={filterDate}
          onDateChange={(d) => setFilterDate(d)}
          onRefreshRecords={loadData}
          lang={lang}
        />
      ) : (
        <>
          <div className="mcc-grid mcc-grid-4">
            <div className="mcc-card mcc-stat-card">
              <div className="mcc-stat-label">{isEn ? 'VALID DELIVERIES' : 'IBIKORWA BYEMEWE'}</div>
              <div className="mcc-stat-value">{validRecords.length}</div>
            </div>
            <div className="mcc-card mcc-stat-card">
              <div className="mcc-stat-label">{isEn ? 'MORNING MILK' : 'IGITONDO (L)'}</div>
              <div className="mcc-stat-value">{formatLiters(sumMorning)}</div>
            </div>
            <div className="mcc-card mcc-stat-card">
              <div className="mcc-stat-label">{isEn ? 'EVENING MILK' : 'UMUGOROBA (L)'}</div>
              <div className="mcc-stat-value">{formatLiters(sumEvening)}</div>
            </div>
            <div className="mcc-card mcc-stat-card mcc-stat-card-highlight">
              <div className="mcc-stat-label">{isEn ? 'TOTAL LITERS' : 'YOSE HAMWE (L)'}</div>
              <div className="mcc-stat-value">{formatLiters(sumTotalL)}</div>
            </div>
          </div>

          <div className="mcc-card">
            {loadError ? (
              <div className="mcc-alert-danger" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span>{loadError}</span>
                <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" onClick={loadData}>
                  {isEn ? 'Retry' : 'Ongera ugerageze'}
                </button>
              </div>
            ) : loading ? (
              <div className="mcc-loading">{isEn ? 'Loading milk records...' : 'Turimo gushaka amata...'}</div>
            ) : records.length === 0 ? (
              <div className="mcc-empty-state">
                <p>{isEn ? 'No collector milk records found for this date/range.' : "Nta mata y'abacunda yabonetse kuri iyi tariki."}</p>
                <button type="button" className="mcc-btn mcc-btn-primary" onClick={openRecordModal}>
                  {isEn ? 'Record Collector Delivery' : 'Injiza Amata Ubu'}
                </button>
              </div>
            ) : (
              <>
              <div className="mcc-table-wrapper mcc-desktop-only">
                <table className="mcc-table">
                  <thead>
                    <tr>
                      <th>No</th>
                      <th>{isEn ? 'Date' : 'Itariki'}</th>
                      <th>{isEn ? 'Collector' : 'Umucunda'}</th>
                      <th>{isEn ? 'Morning' : 'Igitondo'}</th>
                      <th>{isEn ? 'Evening' : 'Umugoroba'}</th>
                      <th>{isEn ? 'Total (L)' : 'Litiro (L)'}</th>
                      <th>{isEn ? 'Rate' : 'Igiciro'}</th>
                      <th>{isEn ? 'Gross (RWF)' : 'Mbisi'}</th>
                      <th>{isEn ? 'Deductions' : 'Ibyakuweho'}</th>
                      <th>{isEn ? 'Net (RWF)' : 'Ayishyurwa'}</th>
                      <th>{isEn ? 'Status' : 'Imiterere'}</th>
                      <th style={{ textAlign: 'right' }}>{isEn ? 'Actions' : 'Ibikorwa'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.map((r, idx) => (
                      <tr key={r.id} className={r.status === 'voided' ? 'mcc-row-voided' : ''}>
                        <td>{idx + 1}</td>
                        <td>{r.recordDate}</td>
                        <td className="mcc-td-bold">{r.collectorName} ({r.collectorCode})</td>
                        <td>{formatLiters(r.morningLiters)}</td>
                        <td>{formatLiters(r.eveningLiters)}</td>
                        <td className="mcc-td-bold">{formatLiters(r.totalLiters)}</td>
                        <td>{formatRwf(r.pricePerLiter + r.additionalRate)}</td>
                        <td>{formatRwf(r.grossAmount)}</td>
                        <td className="mcc-text-warning">{formatRwf(r.deductionsAmount)}</td>
                        <td className="mcc-td-bold mcc-text-primary">{formatRwf(r.netAmount)}</td>
                        <td>
                          <span className={`mcc-badge ${r.status === 'valid' ? 'mcc-badge-success' : 'mcc-badge-danger'}`}>
                            {r.status === 'valid' ? (isEn ? 'Valid' : 'Yemejwe') : (isEn ? 'Voided' : 'Yateshejwe')}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {r.status === 'valid' && (
                            <div className="mcc-btn-group" style={{ justifyContent: 'flex-end' }}>
                              <button
                                type="button"
                                className="mcc-btn mcc-btn-xs mcc-btn-secondary"
                                onClick={() => openEditModal(r)}
                              >
                                {isEn ? 'Edit' : 'Kosora'}
                              </button>
                              <button
                                type="button"
                                className="mcc-btn mcc-btn-xs mcc-btn-danger"
                                onClick={() => {
                                  setVoidRecordId(r.id);
                                  setVoidReason('');
                                  setVoidError('');
                                }}
                              >
                                {isEn ? 'Void' : 'Tesha agaciro'}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="mcc-table-total-row">
                      <td colSpan={3}>{isEn ? 'TOTALS' : 'IGITERANYO CYOSE'}</td>
                      <td>{formatLiters(sumMorning)}</td>
                      <td>{formatLiters(sumEvening)}</td>
                      <td>{formatLiters(sumTotalL)}</td>
                      <td>—</td>
                      <td>{formatRwf(sumGross)}</td>
                      <td>—</td>
                      <td>{formatRwf(sumNet)}</td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="mcc-mobile-cards">
                {records.map((r) => (
                  <article key={`m-${r.id}`} className={`mcc-mobile-card${r.status === 'voided' ? ' mcc-row-voided' : ''}`}>
                    <div className="mcc-mobile-card-head">
                      <div>
                        <span className="mcc-code-pill">{r.collectorCode || 'COL'}</span>
                        <h3 className="mcc-mobile-card-title">{r.collectorName}</h3>
                        <span className="mcc-mobile-card-sub">{r.recordDate}</span>
                      </div>
                      <span className={`mcc-badge ${r.status === 'valid' ? 'mcc-badge-success' : 'mcc-badge-danger'}`}>
                        {r.status === 'valid' ? (isEn ? 'Valid' : 'Yemejwe') : (isEn ? 'Voided' : 'Yateshejwe')}
                      </span>
                    </div>
                    <dl className="mcc-mobile-card-dl">
                      <div><dt>{isEn ? 'Morning' : 'Igitondo'}</dt><dd>{formatLiters(r.morningLiters)}</dd></div>
                      <div><dt>{isEn ? 'Evening' : 'Umugoroba'}</dt><dd>{formatLiters(r.eveningLiters)}</dd></div>
                      <div><dt>{isEn ? 'Total' : 'Yose (L)'}</dt><dd><strong>{formatLiters(r.totalLiters)}</strong></dd></div>
                      <div><dt>{isEn ? 'Gross' : 'Mbisi'}</dt><dd>{formatRwf(r.grossAmount)}</dd></div>
                      <div><dt>{isEn ? 'Deductions' : 'Ibyakuweho'}</dt><dd className="mcc-text-warning">{formatRwf(r.deductionsAmount)}</dd></div>
                      <div><dt>{isEn ? 'Net' : 'Ayishyurwa'}</dt><dd className="mcc-text-primary"><strong>{formatRwf(r.netAmount)}</strong></dd></div>
                    </dl>
                    {r.status === 'valid' && (
                      <div className="mcc-mobile-card-actions">
                        <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" onClick={() => openEditModal(r)}>
                          {isEn ? 'Edit' : 'Kosora'}
                        </button>
                        <button
                          type="button"
                          className="mcc-btn mcc-btn-xs mcc-btn-danger"
                          onClick={() => {
                            setVoidRecordId(r.id);
                            setVoidReason('');
                            setVoidError('');
                          }}
                        >
                          {isEn ? 'Void' : 'Tesha agaciro'}
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
              </>
            )}
          </div>
        </>
      )}

      {/* Modal: Record / Edit Collector Milk */}
      {isModalOpen && (
        <div className="mcc-modal-backdrop" onClick={() => setIsModalOpen(false)}>
          <div className="mcc-modal" onClick={(e) => e.stopPropagation()}>
            <div className="mcc-modal-header">
              <h2>{editingRecord ? (isEn ? 'Edit Collector Milk' : 'Kosora Amata Yanditse') : (isEn ? 'Record Collector Delivery' : 'Injiza Amata y’Umucunda')}</h2>
              <button type="button" className="mcc-modal-close" onClick={() => setIsModalOpen(false)} aria-label={isEn ? 'Close' : 'Funga'}>×</button>
            </div>
            <form onSubmit={handleSubmit} className="mcc-form">
              {formError && <div className="mcc-alert-danger">{formError}</div>}

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Date *' : 'Itariki *'}</label>
                  <input
                    type="date"
                    className="mcc-input"
                    required
                    value={formDate}
                    onChange={(e) => { setFormDate(e.target.value); setDuplicateConfirmed(false); }}
                  />
                </div>
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Select Collector *' : 'Hitamo Umucunda *'}</label>
                  <select
                    className="mcc-select"
                    required
                    value={formCollectorId}
                    onChange={(e) => { setFormCollectorId(e.target.value); setDuplicateConfirmed(false); }}
                  >
                    <option value="">{isEn ? 'Select Collector' : 'Hitamo Umucunda'}</option>
                    {collectors.map((c) => (
                      <option key={c.id} value={c.id}>{c.name} ({c.collectorCode})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Morning Quantity (L)' : 'Igitondo (L)'}</label>
                  <input
                    type="number"
                    step="0.1"
                    className="mcc-input"
                    value={formMorning}
                    onChange={(e) => setFormMorning(e.target.value)}
                    placeholder="0.0"
                  />
                </div>
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Evening Quantity (L)' : 'Umugoroba (L)'}</label>
                  <input
                    type="number"
                    step="0.1"
                    className="mcc-input"
                    value={formEvening}
                    onChange={(e) => setFormEvening(e.target.value)}
                    placeholder="0.0"
                  />
                </div>
              </div>

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Base Price (RWF/L)' : 'Igiciro Shingiro (RWF/L)'}</label>
                  <input
                    type="number"
                    className="mcc-input"
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                  />
                </div>
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Additional Rate (RWF/L)' : 'Inyongera (RWF/L)'}</label>
                  <input
                    type="number"
                    className="mcc-input"
                    value={formAddRate}
                    onChange={(e) => setFormAddRate(e.target.value)}
                  />
                </div>
              </div>

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Daily Deductions (RWF)' : 'Ibyakuweho uyu munsi (RWF)'}</label>
                  <input
                    type="number"
                    className="mcc-input"
                    value={formDeductions}
                    onChange={(e) => setFormDeductions(e.target.value)}
                    placeholder="0"
                  />
                </div>
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Notes' : 'Ibisobanuro'}</label>
                  <input
                    type="text"
                    className="mcc-input"
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    placeholder={isEn ? 'Optional note' : 'Icyitonderwa'}
                  />
                </div>
              </div>

              {editingRecord && (
                <div className="mcc-form-row">
                  <div className="mcc-form-field">
                    <label className="mcc-label">{isEn ? 'Reason for correction (Audit trail) *' : 'Impamvu yo gukosora (Ubugenzuzi) *'}</label>
                    <input
                      type="text"
                      className="mcc-input"
                      required
                      value={formReason}
                      onChange={(e) => setFormReason(e.target.value)}
                      placeholder={isEn ? 'e.g. Typo in morning liters' : 'Urugero: Habaye kwibeshya ku gitondo'}
                    />
                  </div>
                </div>
              )}

              <div className="mcc-calc-box">
                <div className="mcc-calc-row">
                  <span>{isEn ? 'Total Liters:' : 'Litiro zose:'}</span>
                  <strong>{formatLiters(totL)}</strong>
                </div>
                <div className="mcc-calc-row">
                  <span>{isEn ? 'Gross Value:' : 'Agaciro mbisi:'}</span>
                  <strong>{formatRwf(grossVal)}</strong>
                </div>
                <div className="mcc-calc-row">
                  <span>{isEn ? 'Net Payable:' : 'Ayishyurwa / Net:'}</span>
                  <strong className="mcc-text-primary">{formatRwf(netVal)}</strong>
                </div>
              </div>

              <div className="mcc-modal-footer">
                <button
                  type="button"
                  className="mcc-btn mcc-btn-secondary"
                  onClick={() => setIsModalOpen(false)}
                >
                  {isEn ? 'Cancel' : 'Reka'}
                </button>
                <button
                  type="submit"
                  className="mcc-btn mcc-btn-primary"
                  disabled={submitting}
                >
                  {submitting
                    ? (isEn ? 'Saving...' : 'Biri kubikwa...')
                    : duplicateConfirmed
                      ? (isEn ? 'Confirm & Save Duplicate' : 'Emeza Ubikwe')
                      : (isEn ? 'Save Milk Entry' : 'Bika Amata')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Void Confirmation */}
      {voidRecordId && (
        <div className="mcc-modal-backdrop" onClick={() => setVoidRecordId(null)}>
          <div className="mcc-modal" onClick={(e) => e.stopPropagation()}>
            <div className="mcc-modal-header">
              <h2>{isEn ? 'Void Milk Record' : 'Tesha Agaciro Amata Yanditswe'}</h2>
              <button type="button" className="mcc-modal-close" onClick={() => setVoidRecordId(null)} aria-label={isEn ? 'Close' : 'Funga'}>×</button>
            </div>
            <form onSubmit={handleVoid} className="mcc-form">
              {voidError && <div className="mcc-alert-danger">{voidError}</div>}
              <p className="mcc-text-muted">
                {isEn
                  ? 'Voiding this entry will zero out its volume and financial contribution while retaining an auditable log entry.'
                  : "Gutesha agaciro aya mata bizatuma adaharurwa mu bwishyu ariko bibikwe mu nyandiko y'ubugenzuzi."}
              </p>
              <div className="mcc-form-field">
                <label className="mcc-label">{isEn ? 'Reason for voiding *' : 'Impamvu yo gutesha agaciro *'}</label>
                <textarea
                  className="mcc-input mcc-textarea"
                  required
                  rows={3}
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder={isEn ? 'Provide a clear explanation for this audit log...' : 'Sobanura impamvu aya mata atagomba kubarwa...'}
                />
              </div>
              <div className="mcc-modal-footer">
                <button
                  type="button"
                  className="mcc-btn mcc-btn-secondary"
                  onClick={() => setVoidRecordId(null)}
                >
                  {isEn ? 'Cancel' : 'Reka'}
                </button>
                <button
                  type="submit"
                  className="mcc-btn mcc-btn-danger"
                  disabled={voidSubmitting}
                >
                  {voidSubmitting ? (isEn ? 'Voiding...' : 'Biri guteshwa...') : (isEn ? 'Confirm Void' : 'Emeza Gutesha Agaciro')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
