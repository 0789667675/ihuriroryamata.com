import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MCCCollector, MCCOrgSettings, formatLiters, formatRwf } from './mcc-types';

interface MCCMilkGridProps {
  settings: MCCOrgSettings | null;
  collectors: MCCCollector[];
  selectedDate: string;
  onDateChange: (date: string) => void;
  onRefreshRecords: () => void;
  lang: 'rw' | 'en';
}

interface CollectorGridRow {
  collectorId: number;
  collectorCode: string;
  collectorName: string;
  phone: string;
  location: string;
  existingRecordId: number | null;
  morningLiters: string;
  eveningLiters: string;
  originalMorning: string;
  originalEvening: string;
  pricePerLiter: number;
  additionalRate: number;
  notes: string;
  isDirty: boolean;
  isCorrected: boolean;
  status: string;
}

export default function MCCMilkGrid({
  settings,
  collectors,
  selectedDate,
  onDateChange,
  onRefreshRecords,
  lang,
}: MCCMilkGridProps) {
  const isEn = lang === 'en';

  const [sessionFilter, setSessionFilter] = useState<'both' | 'morning' | 'evening'>('both');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMissing, setFilterMissing] = useState(false);

  const [rows, setRows] = useState<CollectorGridRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingRowId, setSavingRowId] = useState<number | null>(null);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [saveErrorMsg, setSaveErrorMsg] = useState('');

  // Audit modal state
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [auditRecordName, setAuditRecordName] = useState('');
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState('');

  // Keyboard navigation refs map: key = `${collectorId}_${session}`
  const inputRefs = useRef<{ [key: string]: HTMLInputElement | null }>({});

  const activeCollectors = collectors.filter((c) => c.status !== 'inactive');

  const loadGridRows = useCallback(async () => {
    try {
      setLoading(true);
      setSaveErrorMsg('');

      const res = await fetch(`/api/mcc/milk?date=${encodeURIComponent(selectedDate)}`, {
        credentials: 'include',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to load daily milk records.' : "Ntibyakunze gushaka amata y'uwo munsi."));
      }
      const existingData = await res.json();
      // Collector-only daily milk records (mccFarmerId must be null)
      const recordsByCollector = new Map<number, any>();
      (Array.isArray(existingData) ? existingData : []).forEach((r: any) => {
        if (r.status === 'valid' && !r.mccFarmerId) {
          recordsByCollector.set(Number(r.mccCollectorId), r);
        }
      });

      const listToRender = activeCollectors.length > 0 ? activeCollectors : collectors;
      const newRows: CollectorGridRow[] = listToRender.map((col) => {
        const existing = recordsByCollector.get(Number(col.id));
        const morning = existing && Number(existing.morningLiters) > 0 ? String(Number(existing.morningLiters)) : '';
        const evening = existing && Number(existing.eveningLiters) > 0 ? String(Number(existing.eveningLiters)) : '';
        const fallbackPrice = Number(col.customPricePerLiter ?? settings?.baseMilkPrice ?? 400);
        const fallbackAddRate = Number(col.customAdditionalRate ?? settings?.additionalRate ?? 0);

        return {
          collectorId: col.id,
          collectorCode: col.collectorCode || `COL-${col.id}`,
          collectorName: col.name,
          phone: col.phone || '',
          location: col.location || '',
          existingRecordId: existing ? existing.id : null,
          morningLiters: morning,
          eveningLiters: evening,
          originalMorning: morning,
          originalEvening: evening,
          pricePerLiter: existing?.pricePerLiter !== undefined ? Number(existing.pricePerLiter) : fallbackPrice,
          additionalRate: existing?.additionalRate !== undefined ? Number(existing.additionalRate) : fallbackAddRate,
          notes: existing?.notes || '',
          isDirty: false,
          isCorrected: false,
          status: existing ? 'saved' : 'missing',
        };
      });

      setRows(newRows);
    } catch (err: any) {
      console.error('Failed to load collector milk grid rows:', err);
      setSaveErrorMsg(err?.message || (isEn ? 'Error loading daily milk entries.' : "Habaye ikibazo mu gushaka amata y'abacunda."));
    } finally {
      setLoading(false);
    }
  }, [selectedDate, collectors, settings?.baseMilkPrice, settings?.additionalRate, isEn]);

  useEffect(() => {
    loadGridRows();
  }, [loadGridRows]);

  const handleCellChange = (collectorId: number, session: 'morning' | 'evening', val: string) => {
    let sanitized = val.replace(/[^0-9.]/g, '');
    const parts = sanitized.split('.');
    if (parts.length > 2) sanitized = `${parts[0]}.${parts.slice(1).join('')}`;

    setRows((prev) =>
      prev.map((r) => {
        if (r.collectorId !== collectorId) return r;

        const updated = {
          ...r,
          [session === 'morning' ? 'morningLiters' : 'eveningLiters']: sanitized,
        };

        const changed =
          updated.morningLiters !== updated.originalMorning ||
          updated.eveningLiters !== updated.originalEvening;

        const wasExisting = updated.existingRecordId !== null;

        return {
          ...updated,
          isDirty: changed,
          isCorrected: wasExisting && changed,
        };
      })
    );
  };

  // Filter rows by search and missing status
  const filteredRows = rows.filter((r) => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase().trim();
      const matchName = r.collectorName.toLowerCase().includes(q);
      const matchCode = r.collectorCode.toLowerCase().includes(q);
      const matchPhone = r.phone.includes(q);
      const matchLocation = r.location.toLowerCase().includes(q);
      if (!matchName && !matchCode && !matchPhone && !matchLocation) return false;
    }
    if (filterMissing) {
      const hasLiters = Number(r.morningLiters || 0) > 0 || Number(r.eveningLiters || 0) > 0;
      if (hasLiters) return false;
    }
    return true;
  });

  // Keyboard navigation handler: Enter, ArrowUp, ArrowDown, ArrowRight, ArrowLeft
  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIndex: number,
    session: 'morning' | 'evening'
  ) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextRow = filteredRows[rowIndex + 1];
      if (nextRow) {
        const nextKey = `${nextRow.collectorId}_${session}`;
        inputRefs.current[nextKey]?.focus();
        inputRefs.current[nextKey]?.select();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevRow = filteredRows[rowIndex - 1];
      if (prevRow) {
        const prevKey = `${prevRow.collectorId}_${session}`;
        inputRefs.current[prevKey]?.focus();
        inputRefs.current[prevKey]?.select();
      }
    } else if (e.key === 'ArrowRight' && session === 'morning' && sessionFilter === 'both') {
      const curRow = filteredRows[rowIndex];
      if (curRow && e.currentTarget.selectionStart === e.currentTarget.value.length) {
        e.preventDefault();
        const evKey = `${curRow.collectorId}_evening`;
        inputRefs.current[evKey]?.focus();
        inputRefs.current[evKey]?.select();
      }
    } else if (e.key === 'ArrowLeft' && session === 'evening' && sessionFilter === 'both') {
      const curRow = filteredRows[rowIndex];
      if (curRow && e.currentTarget.selectionStart === 0) {
        e.preventDefault();
        const mKey = `${curRow.collectorId}_morning`;
        inputRefs.current[mKey]?.focus();
        inputRefs.current[mKey]?.select();
      }
    }
  };

  const saveCollectorRows = async (targetRows: CollectorGridRow[]) => {
    if (targetRows.length === 0) return;

    const results = await Promise.allSettled(
      targetRows.map(async (r) => {
        const payload = {
          recordDate: selectedDate,
          collectorId: r.collectorId,
          records: [
            {
              id: r.existingRecordId || undefined,
              mccFarmerId: null,
              morningLiters: Number(r.morningLiters || 0),
              eveningLiters: Number(r.eveningLiters || 0),
              pricePerLiter: r.pricePerLiter,
              additionalRate: r.additionalRate,
              notes: r.notes || null,
              reason: r.isCorrected ? 'Collector daily milk correction' : 'Collector daily intake',
            },
          ],
        };

        const res = await fetch('/api/mcc/milk/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          credentials: 'include',
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(`${r.collectorName}: ${data.message || 'Save failed'}`);
        }
        return r.collectorId;
      })
    );

    const failedMessages = results
      .filter((r): r is PromiseRejectedResult => r.status === 'rejected')
      .map((r) => (r.reason instanceof Error ? r.reason.message : 'Save failed'));

    const savedCount = results.filter((r) => r.status === 'fulfilled').length;

    if (savedCount > 0) {
      setSaveSuccessMsg(
        isEn
          ? `Saved ${savedCount} collector delivery ${savedCount === 1 ? 'entry' : 'entries'}.`
          : `Amata y'abacunda ${savedCount} yabitswe neza!`
      );
      setTimeout(() => setSaveSuccessMsg(''), 5000);
      await loadGridRows();
      onRefreshRecords();
    }

    if (failedMessages.length > 0) {
      setSaveErrorMsg(failedMessages.join(' | '));
    }
  };

  const handleSaveAll = async () => {
    const dirtyRows = rows.filter((r) => r.isDirty);
    if (dirtyRows.length === 0) return;

    try {
      setSaving(true);
      setSaveErrorMsg('');
      setSaveSuccessMsg('');
      await saveCollectorRows(dirtyRows);
    } catch (err: any) {
      setSaveErrorMsg(err?.message || (isEn ? 'Error saving collector milk batch.' : "Habaye ikibazo mu kubika amata y'abacunda."));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSingleRow = async (row: CollectorGridRow) => {
    try {
      setSavingRowId(row.collectorId);
      setSaveErrorMsg('');
      setSaveSuccessMsg('');
      await saveCollectorRows([row]);
    } catch (err: any) {
      setSaveErrorMsg(err?.message || (isEn ? 'Failed to save entry.' : 'Ntibyakunze kubika.'));
    } finally {
      setSavingRowId(null);
    }
  };

  const handleOpenAudit = async (recordId: number, collectorName: string) => {
    try {
      setAuditRecordName(collectorName);
      setAuditModalOpen(true);
      setLoadingAudit(true);
      setAuditError('');
      const res = await fetch(`/api/mcc/milk/${recordId}/audit`, { credentials: 'include' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to load audit trail.' : 'Ntibyakunze gushaka amateka.'));
      }
      const logs = await res.json();
      setAuditLogs(Array.isArray(logs) ? logs : []);
    } catch (err: any) {
      console.error('Failed to load audit logs:', err);
      setAuditError(err?.message || (isEn ? 'Failed to load audit trail.' : 'Ntibyakunze gushaka amateka.'));
    } finally {
      setLoadingAudit(false);
    }
  };

  // Live summary totals
  const enteredCollectorsCount = rows.filter(
    (r) => Number(r.morningLiters || 0) > 0 || Number(r.eveningLiters || 0) > 0
  ).length;
  const liveMorningSum = rows.reduce((s, r) => s + Number(r.morningLiters || 0), 0);
  const liveEveningSum = rows.reduce((s, r) => s + Number(r.eveningLiters || 0), 0);
  const liveTotalLiters = liveMorningSum + liveEveningSum;
  const liveTotalGross = rows.reduce((s, r) => {
    const tot = Number(r.morningLiters || 0) + Number(r.eveningLiters || 0);
    return s + tot * (r.pricePerLiter + r.additionalRate);
  }, 0);

  const dirtyCount = rows.filter((r) => r.isDirty).length;

  return (
    <div className="mcc-spreadsheet-card">
      {/* Top Toolbar */}
      <div className="mcc-spreadsheet-toolbar">
        <div className="mcc-spreadsheet-controls">
          <div>
            <label className="mcc-label" style={{ marginBottom: 4 }}>
              {isEn ? '1. Recording Date' : '1. Itariki yo Kwakira'}
            </label>
            <input
              type="date"
              className="mcc-input mcc-input-date"
              value={selectedDate}
              onChange={(e) => onDateChange(e.target.value)}
            />
          </div>

          <div>
            <label className="mcc-label" style={{ marginBottom: 4 }}>
              {isEn ? '2. Session Columns' : "2. Igihe cy'Amata"}
            </label>
            <div className="mcc-btn-group">
              <button
                type="button"
                className={`mcc-btn mcc-btn-xs ${sessionFilter === 'both' ? 'mcc-btn-primary' : 'mcc-btn-secondary'}`}
                onClick={() => setSessionFilter('both')}
              >
                {isEn ? 'Both (AM & PM)' : 'Byose (AM & PM)'}
              </button>
              <button
                type="button"
                className={`mcc-btn mcc-btn-xs ${sessionFilter === 'morning' ? 'mcc-btn-primary' : 'mcc-btn-secondary'}`}
                onClick={() => setSessionFilter('morning')}
              >
                {isEn ? 'Morning (AM)' : 'Igitondo'}
              </button>
              <button
                type="button"
                className={`mcc-btn mcc-btn-xs ${sessionFilter === 'evening' ? 'mcc-btn-primary' : 'mcc-btn-secondary'}`}
                onClick={() => setSessionFilter('evening')}
              >
                {isEn ? 'Evening (PM)' : 'Umugoroba'}
              </button>
            </div>
          </div>
        </div>

        <div className="mcc-spreadsheet-actions">
          <div className="mcc-shortcut-hint">
            <span>{isEn ? 'Use' : 'Koresha'}</span>
            <kbd className="mcc-kbd">Enter</kbd>
            <span>{isEn ? 'or' : 'cyangwa'}</span>
            <kbd className="mcc-kbd">↓</kbd>
            <span>{isEn ? 'to advance' : 'kuri buri murongo'}</span>
          </div>

          <button
            type="button"
            className="mcc-btn mcc-btn-success"
            disabled={saving || dirtyCount === 0}
            onClick={handleSaveAll}
            style={{ fontWeight: 700 }}
          >
            {saving
              ? (isEn ? 'Saving...' : 'Biri kubikwa...')
              : isEn
                ? `Save Changes (${dirtyCount})`
                : `Bika Impinduka (${dirtyCount})`}
          </button>
        </div>
      </div>

      {/* Collector-only operational notice + Filter Bar */}
      <div className="mcc-toolbar-row mcc-sheet-filter-bar">
        <div className="mcc-search-box" style={{ maxWidth: 340 }}>
          <input
            type="text"
            className="mcc-input"
            placeholder={isEn ? 'Search collector name, code, phone...' : 'Shakisha umucunda ku izina, kode...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="mcc-search-clear"
              onClick={() => setSearchQuery('')}
              aria-label={isEn ? 'Clear search' : 'Siba ishakisha'}
            >
              ×
            </button>
          )}
        </div>

        <div className="mcc-filter-group">
          <label className="mcc-checkbox-inline">
            <input
              type="checkbox"
              checked={filterMissing}
              onChange={(e) => setFilterMissing(e.target.checked)}
            />
            <span>{isEn ? 'Show unentered collectors only' : 'Erekana abacunda batarandikwa gusa'}</span>
          </label>

          <span className="mcc-badge mcc-badge-info">
            {isEn
              ? `${filteredRows.length} collectors listed`
              : `${filteredRows.length} abacunda ku rutonde`}
          </span>
        </div>
      </div>

      {saveSuccessMsg && <div className="mcc-alert-success" style={{ margin: '12px 18px' }}>{saveSuccessMsg}</div>}
      {saveErrorMsg && <div className="mcc-alert-danger" style={{ margin: '12px 18px' }}>{saveErrorMsg}</div>}

      {/* Desktop Spreadsheet Table */}
      <div className="mcc-sheet-scroll-wrap mcc-desktop-only">
        {loading ? (
          <div className="mcc-loading">{isEn ? 'Loading collector milk sheet...' : 'Turimo gutegura urutonde rw’abacunda...'}</div>
        ) : filteredRows.length === 0 ? (
          <div className="mcc-empty-state" style={{ padding: '30px 10px' }}>
            <p>
              {collectors.length === 0
                ? (isEn
                    ? 'No collectors registered yet. Add collectors first under Collectors.'
                    : 'Nta mucunda urandikwa muri MCC. Banza wandike abacunda.')
                : (isEn
                    ? 'No collectors match your current filter.'
                    : 'Nta mucunda uhura n’ishakisha ryawe.')}
            </p>
          </div>
        ) : (
          <table className="mcc-sheet-table">
            <thead>
              <tr>
                <th style={{ width: 42, textAlign: 'center' }}>#</th>
                <th style={{ width: 100 }}>{isEn ? 'Code' : 'Kode'}</th>
                <th>{isEn ? 'Collector Name' : "Amazina y'Umucunda"}</th>
                {sessionFilter !== 'evening' && (
                  <th style={{ width: 140, textAlign: 'right' }}>
                    {isEn ? 'Morning (AM L)' : 'Igitondo (L)'}
                  </th>
                )}
                {sessionFilter !== 'morning' && (
                  <th style={{ width: 140, textAlign: 'right' }}>
                    {isEn ? 'Evening (PM L)' : 'Umugoroba (L)'}
                  </th>
                )}
                <th style={{ width: 110, textAlign: 'right' }}>{isEn ? 'Total (L)' : 'Yose (L)'}</th>
                <th style={{ width: 110, textAlign: 'right' }}>{isEn ? 'Rate (RWF/L)' : 'Igiciro'}</th>
                <th style={{ width: 115, textAlign: 'center' }}>{isEn ? 'Status' : 'Imiterere'}</th>
                <th style={{ width: 120, textAlign: 'center' }}>{isEn ? 'Actions' : 'Ibikorwa'}</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r, rowIdx) => {
                const mVal = Number(r.morningLiters || 0);
                const evVal = Number(r.eveningLiters || 0);
                const rowTotal = Number((mVal + evVal).toFixed(2));
                const effectiveRate = r.pricePerLiter + r.additionalRate;

                return (
                  <tr key={r.collectorId} className={r.isDirty ? 'mcc-tr-dirty' : ''}>
                    <td style={{ textAlign: 'center', color: '#64748b', fontSize: '0.8rem' }}>
                      {rowIdx + 1}
                    </td>
                    <td><span className="mcc-code-pill">{r.collectorCode}</span></td>
                    <td>
                      <div style={{ fontWeight: 700, color: '#0f172a' }}>{r.collectorName}</div>
                      {(r.phone || r.location) && (
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                          {[r.location, r.phone].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </td>

                    {sessionFilter !== 'evening' && (
                      <td>
                        <input
                          ref={(el) => { inputRefs.current[`${r.collectorId}_morning`] = el; }}
                          type="text"
                          inputMode="decimal"
                          aria-label={`${r.collectorName} ${isEn ? 'Morning Litres' : 'Igitondo'}`}
                          className={`mcc-sheet-input ${r.isDirty ? 'is-dirty' : ''} ${Number(r.morningLiters) > 0 ? 'has-val' : ''}`}
                          placeholder="0.0"
                          value={r.morningLiters}
                          onChange={(e) => handleCellChange(r.collectorId, 'morning', e.target.value)}
                          onKeyDown={(e) => handleKeyDown(e, rowIdx, 'morning')}
                        />
                      </td>
                    )}

                    {sessionFilter !== 'morning' && (
                      <td>
                        <input
                          ref={(el) => { inputRefs.current[`${r.collectorId}_evening`] = el; }}
                          type="text"
                          inputMode="decimal"
                          aria-label={`${r.collectorName} ${isEn ? 'Evening Litres' : 'Umugoroba'}`}
                          className={`mcc-sheet-input ${r.isDirty ? 'is-dirty' : ''} ${Number(r.eveningLiters) > 0 ? 'has-val' : ''}`}
                          placeholder="0.0"
                          value={r.eveningLiters}
                          onChange={(e) => handleCellChange(r.collectorId, 'evening', e.target.value)}
                          onKeyDown={(e) => handleKeyDown(e, rowIdx, 'evening')}
                        />
                      </td>
                    )}

                    <td className="mcc-sheet-total-cell">
                      {rowTotal > 0 ? (
                        <span style={{ color: '#1681ab' }}>{formatLiters(rowTotal)}</span>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>—</span>
                      )}
                    </td>

                    <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#334155', fontWeight: 600 }}>
                      {formatRwf(effectiveRate)}
                    </td>

                    <td style={{ textAlign: 'center' }}>
                      {r.isDirty ? (
                        <span className="mcc-badge mcc-badge-warning">{isEn ? 'Unsaved' : 'Ntibirabikwa'}</span>
                      ) : r.existingRecordId ? (
                        <span className="mcc-badge mcc-badge-success">{isEn ? 'Saved' : 'Byabitswe'}</span>
                      ) : (
                        <span className="mcc-badge mcc-badge-neutral">{isEn ? 'Empty' : 'Nta mata'}</span>
                      )}
                    </td>

                    <td style={{ textAlign: 'center' }}>
                      <div className="mcc-btn-group" style={{ justifyContent: 'center' }}>
                        {r.isDirty ? (
                          <button
                            type="button"
                            className="mcc-btn mcc-btn-xs mcc-btn-primary"
                            disabled={savingRowId === r.collectorId || saving}
                            onClick={() => handleSaveSingleRow(r)}
                          >
                            {savingRowId === r.collectorId ? '...' : (isEn ? 'Save' : 'Bika')}
                          </button>
                        ) : null}
                        {r.existingRecordId ? (
                          <button
                            type="button"
                            className="mcc-btn mcc-btn-xs mcc-btn-secondary"
                            title={isEn ? 'View correction history' : "Reba amateka y'ikosora"}
                            onClick={() => handleOpenAudit(r.existingRecordId!, r.collectorName)}
                          >
                            {isEn ? 'Log' : 'Amateka'}
                          </button>
                        ) : !r.isDirty ? (
                          <span style={{ color: '#cbd5e1' }}>—</span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Mobile Collector Intake Cards */}
      <div className="mcc-mobile-cards" style={{ padding: '12px' }}>
        {loading ? (
          <div className="mcc-loading">{isEn ? 'Loading collector milk sheet...' : 'Turimo gutegura urutonde rw’abacunda...'}</div>
        ) : filteredRows.length === 0 ? (
          <div className="mcc-empty-state" style={{ padding: '24px 10px' }}>
            <p>
              {collectors.length === 0
                ? (isEn ? 'No collectors registered yet.' : 'Nta mucunda urandikwa muri MCC.')
                : (isEn ? 'No collectors match your current filter.' : 'Nta mucunda uhura n’ishakisha ryawe.')}
            </p>
          </div>
        ) : (
          filteredRows.map((r) => {
            const rowTotal = Number((Number(r.morningLiters || 0) + Number(r.eveningLiters || 0)).toFixed(2));
            return (
              <article key={`mob-${r.collectorId}`} className={`mcc-mobile-card${r.isDirty ? ' is-dirty' : ''}`}>
                <div className="mcc-mobile-card-head">
                  <div>
                    <span className="mcc-code-pill">{r.collectorCode}</span>
                    <h3 className="mcc-mobile-card-title">{r.collectorName}</h3>
                    {r.location || r.phone ? (
                      <span className="mcc-mobile-card-sub">{[r.location, r.phone].filter(Boolean).join(' · ')}</span>
                    ) : null}
                  </div>
                  {r.isDirty ? (
                    <span className="mcc-badge mcc-badge-warning">{isEn ? 'Unsaved' : 'Ntibirabikwa'}</span>
                  ) : r.existingRecordId ? (
                    <span className="mcc-badge mcc-badge-success">{isEn ? 'Saved' : 'Byabitswe'}</span>
                  ) : (
                    <span className="mcc-badge mcc-badge-neutral">{isEn ? 'Empty' : 'Nta mata'}</span>
                  )}
                </div>

                <div className="mcc-mobile-milk-inputs">
                  {sessionFilter !== 'evening' && (
                    <div className="mcc-form-field">
                      <label className="mcc-label">{isEn ? 'Morning (AM L)' : 'Igitondo (L)'}</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        className={`mcc-input mcc-mobile-litre-input ${r.isDirty ? 'is-dirty' : ''}`}
                        placeholder="0.0"
                        value={r.morningLiters}
                        onChange={(e) => handleCellChange(r.collectorId, 'morning', e.target.value)}
                      />
                    </div>
                  )}
                  {sessionFilter !== 'morning' && (
                    <div className="mcc-form-field">
                      <label className="mcc-label">{isEn ? 'Evening (PM L)' : 'Umugoroba (L)'}</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        className={`mcc-input mcc-mobile-litre-input ${r.isDirty ? 'is-dirty' : ''}`}
                        placeholder="0.0"
                        value={r.eveningLiters}
                        onChange={(e) => handleCellChange(r.collectorId, 'evening', e.target.value)}
                      />
                    </div>
                  )}
                </div>

                <div className="mcc-mobile-card-foot">
                  <div>
                    <small>{isEn ? 'Total' : 'Yose'}: </small>
                    <strong style={{ color: '#1681ab' }}>{formatLiters(rowTotal)}</strong>
                    <small style={{ marginLeft: 8, color: '#64748b' }}>{formatRwf(r.pricePerLiter + r.additionalRate)}/L</small>
                  </div>
                  <div className="mcc-btn-group">
                    {r.isDirty ? (
                      <button
                        type="button"
                        className="mcc-btn mcc-btn-xs mcc-btn-primary"
                        disabled={savingRowId === r.collectorId || saving}
                        onClick={() => handleSaveSingleRow(r)}
                      >
                        {savingRowId === r.collectorId ? '...' : (isEn ? 'Save' : 'Bika')}
                      </button>
                    ) : null}
                    {r.existingRecordId ? (
                      <button
                        type="button"
                        className="mcc-btn mcc-btn-xs mcc-btn-secondary"
                        onClick={() => handleOpenAudit(r.existingRecordId!, r.collectorName)}
                      >
                        {isEn ? 'Log' : 'Amateka'}
                      </button>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Floating Bottom Live Summary Bar */}
      <div className="mcc-spreadsheet-footer">
        <div className="mcc-stat-strip">
          <div className="mcc-stat-strip-item">
            <span className="mcc-stat-strip-label">{isEn ? 'Entered Collectors:' : 'Abacunda Banditswe:'}</span>
            <span className="mcc-stat-strip-val">{enteredCollectorsCount} / {rows.length}</span>
          </div>
          <div className="mcc-stat-strip-item">
            <span className="mcc-stat-strip-label">{isEn ? 'Morning (AM):' : 'Igitondo:'}</span>
            <span className="mcc-stat-strip-val">{formatLiters(liveMorningSum)}</span>
          </div>
          <div className="mcc-stat-strip-item">
            <span className="mcc-stat-strip-label">{isEn ? 'Evening (PM):' : 'Umugoroba:'}</span>
            <span className="mcc-stat-strip-val">{formatLiters(liveEveningSum)}</span>
          </div>
          <div className="mcc-stat-strip-item">
            <span className="mcc-stat-strip-label">{isEn ? 'Total Litres:' : 'Yose Hamwe:'}</span>
            <span className="mcc-stat-strip-val" style={{ color: '#4ade80' }}>
              {formatLiters(liveTotalLiters)}
            </span>
          </div>
          <div className="mcc-stat-strip-item">
            <span className="mcc-stat-strip-label">{isEn ? 'Est. Value:' : 'Agaciro Mbisi:'}</span>
            <span className="mcc-stat-strip-val" style={{ color: '#facc15' }}>
              {formatRwf(liveTotalGross)}
            </span>
          </div>
        </div>

        <button
          type="button"
          className="mcc-btn mcc-btn-success"
          disabled={saving || dirtyCount === 0}
          onClick={handleSaveAll}
          style={{ fontWeight: 700 }}
        >
          {saving
            ? (isEn ? 'Saving...' : 'Biri kubikwa...')
            : isEn
              ? `Save Changes (${dirtyCount})`
              : `Bika Impinduka (${dirtyCount})`}
        </button>
      </div>

      {/* Audit History Modal */}
      {auditModalOpen && (
        <div className="mcc-modal-backdrop" onClick={() => setAuditModalOpen(false)}>
          <div className="mcc-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="mcc-modal-header">
              <div>
                <div className="mcc-badge mcc-badge-primary">
                  {isEn ? 'AUDIT TRAIL & CORRECTION LOG' : "AMATEKA Y'IKOSORA"}
                </div>
                <h3 className="mcc-modal-title">
                  {auditRecordName} — {selectedDate}
                </h3>
              </div>
              <button
                type="button"
                className="mcc-modal-close-btn"
                onClick={() => setAuditModalOpen(false)}
                aria-label={isEn ? 'Close' : 'Funga'}
              >
                ×
              </button>
            </div>

            <div style={{ padding: '16px 0' }}>
              {auditError ? (
                <div className="mcc-alert-danger">{auditError}</div>
              ) : loadingAudit ? (
                <div className="mcc-loading">{isEn ? 'Loading audit trail...' : 'Turimo gushaka amateka...'}</div>
              ) : auditLogs.length === 0 ? (
                <p style={{ color: '#64748b', textAlign: 'center', padding: 20 }}>
                  {isEn ? 'No previous modifications recorded for this entry.' : 'Nta zindi mpinduka zigeze zikorwa kuri uyu mucunda.'}
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {auditLogs.map((log: any) => (
                    <div
                      key={log.id}
                      style={{
                        padding: 12,
                        borderRadius: 8,
                        background: '#f8fafc',
                        border: '1px solid #e2e8f0',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                        <span className={`mcc-badge ${log.action === 'CORRECTED' ? 'mcc-badge-warning' : 'mcc-badge-info'}`}>
                          {log.action}
                        </span>
                        <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                          {log.createdAt ? new Date(log.createdAt).toLocaleString() : ''}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.85rem', color: '#334155', marginBottom: 4 }}>
                        <strong>{isEn ? 'User:' : 'Uwakosoye:'}</strong> {log.actorName || log.actorEmail || 'System'}
                      </div>
                      {log.reason && (
                        <div style={{ fontSize: '0.85rem', color: '#475569', marginBottom: 6 }}>
                          <strong>{isEn ? 'Reason:' : 'Impamvu:'}</strong> {log.reason}
                        </div>
                      )}
                      {log.previousData && log.newData && (
                        <div style={{ fontSize: '0.8rem', background: '#ffffff', padding: 8, borderRadius: 6, border: '1px solid #e2e8f0' }}>
                          <span style={{ color: '#dc2626' }}>
                            {isEn ? 'Before: ' : 'Mbere: '}
                            AM: {log.previousData.morning_liters || log.previousData.morningLiters || 0}L, PM: {log.previousData.evening_liters || log.previousData.eveningLiters || 0}L
                          </span>
                          {' → '}
                          <span style={{ color: '#16a34a', fontWeight: 700 }}>
                            {isEn ? 'After: ' : 'Nyuma: '}
                            AM: {log.newData.morning_liters || log.newData.morningLiters || 0}L, PM: {log.newData.evening_liters || log.newData.eveningLiters || 0}L
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mcc-modal-footer">
              <button
                type="button"
                className="mcc-btn mcc-btn-primary"
                onClick={() => setAuditModalOpen(false)}
              >
                {isEn ? 'Close' : 'Funga'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
