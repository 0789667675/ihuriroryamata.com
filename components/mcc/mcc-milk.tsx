import React, { useState, useEffect } from 'react';
import { MCCDailyMilk, MCCCollector, MCCFarmer, MCCOrgSettings, formatRwf, formatLiters } from './mcc-types';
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
  const [farmers, setFarmers] = useState<MCCFarmer[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const todayStr = new Date().toISOString().slice(0, 10);
  const [filterDate, setFilterDate] = useState(todayStr);
  const [filterCollector, setFilterCollector] = useState('');
  const [filterFarmer, setFilterFarmer] = useState('');
  const [useDateRange, setUseDateRange] = useState(false);
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<MCCDailyMilk | null>(null);
  const [formDate, setFormDate] = useState(todayStr);
  const [formCollectorId, setFormCollectorId] = useState('');
  const [formFarmerId, setFormFarmerId] = useState('');
  const [formMorning, setFormMorning] = useState('');
  const [formEvening, setFormEvening] = useState('');
  const [formPrice, setFormPrice] = useState('');
  const [formAddRate, setFormAddRate] = useState('');
  const [formDeductions, setFormDeductions] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formReason, setFormReason] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Void Modal State
  const [voidRecordId, setVoidRecordId] = useState<number | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidSubmitting, setVoidSubmitting] = useState(false);

  const isEn = lang === 'en';
  const isModeB = settings?.farmerAccountingEnabled || settings?.accountingMode === 'MODE_B';

  const loadData = async () => {
    try {
      setLoading(true);
      // Load collectors
      const cRes = await fetch(`/api/mcc/collectors`, { credentials: 'include' });
      if (cRes.ok) {
        const cData = await cRes.json();
        setCollectors(Array.isArray(cData) ? cData : []);
      }

      // Load farmers if Mode B
      if (isModeB) {
        const fRes = await fetch(`/api/mcc/farmers?limit=1000`, { credentials: 'include' });
        if (fRes.ok) {
          const fData = await fRes.json();
          setFarmers(fData.data || []);
        }
      }

      // Load milk records
      let url = `/api/mcc/milk?`;
      if (useDateRange) {
        url += `startDate=${startDate}&endDate=${endDate}`;
      } else {
        url += `date=${filterDate}`;
      }
      if (filterCollector) url += `&collectorId=${filterCollector}`;
      if (filterFarmer) url += `&farmerId=${filterFarmer}`;

      const res = await fetch(url, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setRecords(Array.isArray(data) ? data : []);
      }
    } catch (err) {
      console.error('Failed to load milk records:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [filterDate, startDate, endDate, useDateRange, filterCollector, filterFarmer]);

  // When collector selection changes in the form, auto-fill prices
  useEffect(() => {
    if (formCollectorId) {
      const col = collectors.find((c) => Number(c.id) === Number(formCollectorId));
      if (col) {
        setFormPrice(String(col.customPricePerLiter || settings?.baseMilkPrice || 400));
        setFormAddRate(String(col.customAdditionalRate || settings?.additionalRate || 0));
      }
    }
  }, [formCollectorId, settings]);

  const openRecordModal = () => {
    setEditingRecord(null);
    setFormDate(filterDate || todayStr);
    setFormCollectorId(collectors[0]?.id ? String(collectors[0].id) : '');
    setFormFarmerId('');
    setFormMorning('');
    setFormEvening('');
    const baseP = collectors[0]?.customPricePerLiter || settings?.baseMilkPrice || 400;
    const addR = collectors[0]?.customAdditionalRate || settings?.additionalRate || 0;
    setFormPrice(String(baseP));
    setFormAddRate(String(addR));
    setFormDeductions('');
    setFormNotes('');
    setFormReason('');
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditModal = (r: MCCDailyMilk) => {
    setEditingRecord(r);
    setFormDate(r.recordDate);
    setFormCollectorId(String(r.mccCollectorId));
    setFormFarmerId(r.mccFarmerId ? String(r.mccFarmerId) : '');
    setFormMorning(String(r.morningLiters));
    setFormEvening(String(r.eveningLiters));
    setFormPrice(String(r.pricePerLiter));
    setFormAddRate(String(r.additionalRate));
    setFormDeductions(String(r.deductionsAmount));
    setFormNotes(r.notes || '');
    setFormReason('');
    setFormError('');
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
      setFormError(isEn ? 'Morning or evening milk quantity must be greater than 0.' : 'Amata y\'igitondo cyangwa umugoroba agomba kurenga zero.');
      return;
    }

    // Duplicate check for new record
    if (!editingRecord) {
      const isDuplicate = records.some(
        (r) => r.recordDate === formDate
          && Number(r.mccCollectorId) === Number(formCollectorId)
          && (isModeB ? Number(r.mccFarmerId || 0) === Number(formFarmerId || 0) : true)
          && r.status === 'valid'
      );
      if (isDuplicate) {
        if (!confirm(isEn
          ? 'Warning: A milk delivery is already recorded for this collector/farmer on this date. Do you want to continue?'
          : 'Iburira: Hari andi mata asanzwe yanditse kuri uyu munsi n\'uyu mucunda. Urashaka gukomeza?')) {
          return;
        }
      }
    }

    try {
      setSubmitting(true);
      setFormError('');
      const payload = {
        mccCollectorId: Number(formCollectorId),
        mccFarmerId: formFarmerId ? Number(formFarmerId) : null,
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
        throw new Error(err.message || 'Failed to save daily milk.');
      }

      setIsModalOpen(false);
      loadData();
    } catch (err: any) {
      setFormError(err.message || 'Error saving milk record.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidReason.trim()) return;
    try {
      setVoidSubmitting(true);
      const res = await fetch(`/api/mcc/milk/${voidRecordId}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: voidReason.trim() }),
        credentials: 'include',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Failed to void record.');
      }
      setVoidRecordId(null);
      setVoidReason('');
      loadData();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Error voiding record.');
    } finally {
      setVoidSubmitting(false);
    }
  };

  // Calculations for display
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

  // Filtered farmers by selected collector in modal
  const eligibleModalFarmers = formCollectorId
    ? farmers.filter((f) => Number(f.mccCollectorId) === Number(formCollectorId))
    : farmers;

  return (
    <div className="mcc-container">
      {/* Top Banner & Actions */}
      <div className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge mcc-badge-primary">
              {isEn ? 'DAILY MILK REGISTER (DOCUMENT 3)' : 'IKAYE Y\'AMATA Y\'IKUSANYIRIZO'}
            </div>
            <h1 className="mcc-card-title">{isEn ? 'Daily Milk Register' : 'Amata ya Buri Munsi'}</h1>
            <p className="mcc-card-subtitle">
              {isEn
                ? 'Record morning and evening milk quantities, apply rates, and track financial net values.'
                : 'Injiza amata y\'igitondo n\'ay\'umugoroba, kubira ku giciro cyemejwe, ugenzure agaciro mbisi n\'agasigara.'}
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ display: 'flex', background: 'var(--mcc-bg-surface-subtle, #f1f5f9)', padding: '3px', borderRadius: '8px', border: '1px solid var(--mcc-border, #e2e8f0)' }}>
              <button
                type="button"
                className={`mcc-btn mcc-btn-xs ${viewMode === 'grid' ? 'mcc-btn-primary' : 'mcc-btn-secondary'}`}
                onClick={() => setViewMode('grid')}
                style={{ border: 'none' }}
              >
                {isEn ? '⚡ Fast Spreadsheet Grid' : '⚡ Ibonobono ry\'Umuvuduko'}
              </button>
              <button
                type="button"
                className={`mcc-btn mcc-btn-xs ${viewMode === 'log' ? 'mcc-btn-primary' : 'mcc-btn-secondary'}`}
                onClick={() => setViewMode('log')}
                style={{ border: 'none' }}
              >
                {isEn ? '📋 Delivery Log' : '📋 Urutonde n\'Ibyanditswe'}
              </button>
            </div>
            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              onClick={openRecordModal}
            >
              {isEn ? '+ Record Single Milk' : '+ Injiza Amata'}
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
          farmers={farmers}
          selectedDate={filterDate}
          onDateChange={(d) => setFilterDate(d)}
          onRefreshRecords={loadData}
          lang={lang}
        />
      ) : (
        <>
          {/* Summary KPI Strip */}
      <div className="mcc-grid mcc-grid-4">
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'TOTAL DELIVERIES' : 'IBIKORWA BYOSE'}</div>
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

      {/* Milk Records Table */}
      <div className="mcc-card">
        {loading ? (
          <div className="mcc-loading">{isEn ? 'Loading milk records...' : 'Turimo gushaka amata...'}</div>
        ) : records.length === 0 ? (
          <div className="mcc-empty-state">
            <p>{isEn ? 'No milk records found for this date/range.' : 'Nta mata yabonetse kuri iyi tariki cyangwa muri iki gihe.'}</p>
            <button type="button" className="mcc-btn mcc-btn-primary" onClick={openRecordModal}>
              {isEn ? 'Record Milk Delivery' : 'Injiza Amata Ubu'}
            </button>
          </div>
        ) : (
          <div className="mcc-table-wrapper">
            <table className="mcc-table">
              <thead>
                <tr>
                  <th>No</th>
                  <th>{isEn ? 'Date' : 'Itariki'}</th>
                  <th>{isEn ? 'Collector' : 'Umucunda'}</th>
                  {isModeB && <th>{isEn ? 'Farmer' : 'Umworozi'}</th>}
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
                    {isModeB && <td>{r.farmerName || '—'}</td>}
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
                  <td colSpan={isModeB ? 4 : 3}>{isEn ? 'TOTALS' : 'IGITERANYO CYOSE'}</td>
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
        )}
      </div>
      </>
      )}

      {/* Modal: Record / Edit Milk */}
      {isModalOpen && (
        <div className="mcc-modal-backdrop" onClick={() => setIsModalOpen(false)}>
          <div className="mcc-modal" onClick={(e) => e.stopPropagation()}>
            <div className="mcc-modal-header">
              <h2>{editingRecord ? (isEn ? 'Edit Milk Record' : 'Kosora Amata Yanditse') : (isEn ? 'Record Daily Milk Delivery' : 'Injiza Amata mu Gitabo')}</h2>
              <button type="button" className="mcc-modal-close" onClick={() => setIsModalOpen(false)}>×</button>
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
                    onChange={(e) => setFormDate(e.target.value)}
                  />
                </div>
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Select Collector *' : 'Hitamo Umucunda *'}</label>
                  <select
                    className="mcc-select"
                    required
                    value={formCollectorId}
                    onChange={(e) => setFormCollectorId(e.target.value)}
                  >
                    <option value="">{isEn ? 'Select Collector' : 'Hitamo Umucunda'}</option>
                    {collectors.map((c) => (
                      <option key={c.id} value={c.id}>{c.name} ({c.collectorCode})</option>
                    ))}
                  </select>
                </div>
              </div>

              {isModeB && (
                <div className="mcc-form-row">
                  <div className="mcc-form-field">
                    <label className="mcc-label">{isEn ? 'Farmer (Optional)' : 'Umworozi (Bihari)'}</label>
                    <select
                      className="mcc-select"
                      value={formFarmerId}
                      onChange={(e) => setFormFarmerId(e.target.value)}
                    >
                      <option value="">{isEn ? '-- None / Direct Collector --' : '-- Ntawe / Byinjire ku mucunda ubwe --'}</option>
                      {eligibleModalFarmers.map((f) => (
                        <option key={f.id} value={f.id}>{f.name} ({f.farmerCode})</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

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
                  <label className="mcc-label">{isEn ? 'Additional Rate (RWF/L)' : 'Umugabane Wiyongeraho (RWF/L)'}</label>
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

              {/* Calculated Summary Box */}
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
                  {submitting ? (isEn ? 'Saving...' : 'Biri kubikwa...') : (isEn ? 'Save Milk Entry' : 'Bika Amata')}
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
              <button type="button" className="mcc-modal-close" onClick={() => setVoidRecordId(null)}>×</button>
            </div>
            <form onSubmit={handleVoid} className="mcc-form">
              <p className="mcc-text-muted">
                {isEn
                  ? 'Voiding this entry will zero out its volume and financial contribution while retaining an auditable log entry.'
                  : 'Gutesha agaciro aya mata bizatuma adaharurwa mu bwishyu ariko bibikwe mu nyandiko y\'ubugenzuzi.'}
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
