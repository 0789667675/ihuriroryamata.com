import React, { useState, useEffect, useRef } from 'react';
import { MCCCollector, MCCFarmer, MCCOrgSettings, formatLiters, formatRwf } from './mcc-types';

interface MCCMilkGridProps {
  settings: MCCOrgSettings | null;
  collectors: MCCCollector[];
  farmers: MCCFarmer[];
  selectedDate: string;
  onDateChange: (date: string) => void;
  onRefreshRecords: () => void;
  lang: 'rw' | 'en';
}

interface GridRow {
  farmerId: number | null; // null if collector-only mode
  farmerCode: string;
  farmerName: string;
  phone: string;
  existingRecordId: number | null;
  morningLiters: string;
  eveningLiters: string;
  originalMorning: string;
  originalEvening: string;
  pricePerLiter: number;
  additionalRate: number;
  notes: string;
  correctionReason: string;
  isDirty: boolean;
  isCorrected: boolean;
  status: string;
  auditCount?: number;
}

export default function MCCMilkGrid({
  settings,
  collectors,
  farmers,
  selectedDate,
  onDateChange,
  onRefreshRecords,
  lang,
}: MCCMilkGridProps) {
  const isEn = lang === 'en';
  const isModeB = settings?.farmerAccountingEnabled || settings?.accountingMode === 'MODE_B';

  const [selectedCollectorId, setSelectedCollectorId] = useState<string>(
    collectors[0]?.id ? String(collectors[0].id) : ''
  );
  const [sessionFilter, setSessionFilter] = useState<'both' | 'morning' | 'evening'>('both');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMissing, setFilterMissing] = useState(false);

  const [rows, setRows] = useState<GridRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [saveErrorMsg, setSaveErrorMsg] = useState('');

  // Audit modal state
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [auditRecordName, setAuditRecordName] = useState('');
  const [loadingAudit, setLoadingAudit] = useState(false);

  // Keyboard navigation refs map: key = `${farmerId}_${session}`
  const inputRefs = useRef<{ [key: string]: HTMLInputElement | null }>({});

  const selectedCollector = collectors.find((c) => Number(c.id) === Number(selectedCollectorId)) || collectors[0];
  const basePrice = selectedCollector?.customPricePerLiter || settings?.baseMilkPrice || 400;
  const baseAddRate = selectedCollector?.customAdditionalRate || settings?.additionalRate || 0;

  // Load existing milk records for this collector on selected date
  const loadGridRows = async () => {
    if (!selectedCollectorId) return;
    try {
      setLoading(true);
      setSaveErrorMsg('');
      setSaveSuccessMsg('');

      const res = await fetch(
        `/api/mcc/milk?date=${selectedDate}&collectorId=${selectedCollectorId}`,
        { credentials: 'include' }
      );
      const existingData = res.ok ? await res.json() : [];
      const recordsMap = new Map();
      (Array.isArray(existingData) ? existingData : []).forEach((r: any) => {
        if (r.status === 'valid') {
          const key = r.mccFarmerId ? String(r.mccFarmerId) : 'collector-only';
          recordsMap.set(key, r);
        }
      });

      if (isModeB) {
        // Mode B: Load all farmers assigned to this collector
        const assignedFarmers = farmers.filter(
          (f) => Number(f.mccCollectorId) === Number(selectedCollectorId) && f.status === 'active'
        );

        const newRows: GridRow[] = assignedFarmers.map((f) => {
          const existing = recordsMap.get(String(f.id));
          const morning = existing ? String(Number(existing.morningLiters) || '') : '';
          const evening = existing ? String(Number(existing.eveningLiters) || '') : '';

          return {
            farmerId: f.id,
            farmerCode: f.farmerCode || `FAR-${f.id}`,
            farmerName: f.name,
            phone: f.phone || '',
            existingRecordId: existing ? existing.id : null,
            morningLiters: morning,
            eveningLiters: evening,
            originalMorning: morning,
            originalEvening: evening,
            pricePerLiter: existing?.pricePerLiter ? Number(existing.pricePerLiter) : basePrice,
            additionalRate: existing?.additionalRate ? Number(existing.additionalRate) : baseAddRate,
            notes: existing?.notes || '',
            correctionReason: '',
            isDirty: false,
            isCorrected: false,
            status: existing ? 'saved' : 'missing',
          };
        });

        setRows(newRows);
      } else {
        // Mode A: Collector-Only Single Direct Row
        const existing = recordsMap.get('collector-only');
        const morning = existing ? String(Number(existing.morningLiters) || '') : '';
        const evening = existing ? String(Number(existing.eveningLiters) || '') : '';

        const newRows: GridRow[] = [
          {
            farmerId: null,
            farmerCode: selectedCollector?.collectorCode || 'COL-001',
            farmerName: selectedCollector?.name || 'Collector Delivery',
            phone: selectedCollector?.phone || '',
            existingRecordId: existing ? existing.id : null,
            morningLiters: morning,
            eveningLiters: evening,
            originalMorning: morning,
            originalEvening: evening,
            pricePerLiter: basePrice,
            additionalRate: baseAddRate,
            notes: existing?.notes || '',
            correctionReason: '',
            isDirty: false,
            isCorrected: false,
            status: existing ? 'saved' : 'missing',
          },
        ];
        setRows(newRows);
      }
    } catch (err: any) {
      console.error('Failed to load milk grid rows:', err);
      setSaveErrorMsg(err.message || 'Error loading milk entries.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGridRows();
  }, [selectedCollectorId, selectedDate, isModeB, farmers]);

  const handleCellChange = (farmerKey: string, session: 'morning' | 'evening', val: string) => {
    // Sanitize numeric input (allow digits and single dot)
    let sanitized = val.replace(/[^0-9.]/g, '');
    const parts = sanitized.split('.');
    if (parts.length > 2) sanitized = `${parts[0]}.${parts.slice(1).join('')}`;

    setRows((prev) =>
      prev.map((r) => {
        const key = r.farmerId ? String(r.farmerId) : 'collector-only';
        if (key !== farmerKey) return r;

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

  // Keyboard navigation handler: Enter, ArrowUp, ArrowDown, Tab
  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIndex: number,
    session: 'morning' | 'evening'
  ) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextRow = filteredRows[rowIndex + 1];
      if (nextRow) {
        const nextKey = `${nextRow.farmerId || 'col'}_${session}`;
        inputRefs.current[nextKey]?.focus();
        inputRefs.current[nextKey]?.select();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevRow = filteredRows[rowIndex - 1];
      if (prevRow) {
        const prevKey = `${prevRow.farmerId || 'col'}_${session}`;
        inputRefs.current[prevKey]?.focus();
        inputRefs.current[prevKey]?.select();
      }
    } else if (e.key === 'ArrowRight' && session === 'morning' && sessionFilter === 'both') {
      const curRow = filteredRows[rowIndex];
      if (curRow && e.currentTarget.selectionStart === e.currentTarget.value.length) {
        e.preventDefault();
        const evKey = `${curRow.farmerId || 'col'}_evening`;
        inputRefs.current[evKey]?.focus();
        inputRefs.current[evKey]?.select();
      }
    } else if (e.key === 'ArrowLeft' && session === 'evening' && sessionFilter === 'both') {
      const curRow = filteredRows[rowIndex];
      if (curRow && e.currentTarget.selectionStart === 0) {
        e.preventDefault();
        const mKey = `${curRow.farmerId || 'col'}_morning`;
        inputRefs.current[mKey]?.focus();
        inputRefs.current[mKey]?.select();
      }
    }
  };

  // Batch Save all changed rows
  const handleSaveAll = async () => {
    const dirtyRows = rows.filter((r) => r.isDirty);
    if (dirtyRows.length === 0) return;

    try {
      setSaving(true);
      setSaveErrorMsg('');
      setSaveSuccessMsg('');

      const payload = {
        recordDate: selectedDate,
        collectorId: Number(selectedCollectorId),
        records: dirtyRows.map((r) => ({
          id: r.existingRecordId || undefined,
          mccFarmerId: r.farmerId,
          morningLiters: Number(r.morningLiters || 0),
          eveningLiters: Number(r.eveningLiters || 0),
          pricePerLiter: r.pricePerLiter,
          additionalRate: r.additionalRate,
          notes: r.notes || null,
          reason: r.isCorrected ? (r.correctionReason || 'Fast spreadsheet correction') : 'Spreadsheet intake',
        })),
      };

      const res = await fetch('/api/mcc/milk/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to save batch milk entries.');
      }

      setSaveSuccessMsg(
        isEn
          ? `✓ Saved ${dirtyRows.length} milk delivery entries successfully!`
          : `✓ Amata y'aborozi ${dirtyRows.length} yabitswe neza!`
      );
      setTimeout(() => setSaveSuccessMsg(''), 5000);

      // Refresh records to get generated IDs and clean dirty state
      loadGridRows();
      onRefreshRecords();
    } catch (err: any) {
      setSaveErrorMsg(err.message || 'Error saving milk batch.');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenAudit = async (recordId: number, farmerName: string) => {
    try {
      setAuditRecordName(farmerName);
      setAuditModalOpen(true);
      setLoadingAudit(true);
      const res = await fetch(`/api/mcc/milk/${recordId}/audit`, { credentials: 'include' });
      if (res.ok) {
        const logs = await res.json();
        setAuditLogs(Array.isArray(logs) ? logs : []);
      }
    } catch (err) {
      console.error('Failed to load audit logs:', err);
    } finally {
      setLoadingAudit(false);
    }
  };

  // Filter rows by search and missing status
  const filteredRows = rows.filter((r) => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase().trim();
      const matchName = r.farmerName.toLowerCase().includes(q);
      const matchCode = r.farmerCode.toLowerCase().includes(q);
      const matchPhone = r.phone.includes(q);
      if (!matchName && !matchCode && !matchPhone) return false;
    }
    if (filterMissing) {
      const hasLiters = Number(r.morningLiters || 0) > 0 || Number(r.eveningLiters || 0) > 0;
      if (hasLiters) return false;
    }
    return true;
  });

  // Calculate live summary totals
  const totalEnteredFarmers = rows.filter(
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
              {isEn ? '1. Recording Date:' : '1. Itariki yo Kwakira:'}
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
              {isEn ? '2. Select Collector:' : '2. Hitamo Umucunda:'}
            </label>
            <select
              className="mcc-select"
              value={selectedCollectorId}
              onChange={(e) => setSelectedCollectorId(e.target.value)}
            >
              {collectors.map((c) => {
                const count = isModeB
                  ? farmers.filter((f) => Number(f.mccCollectorId) === Number(c.id)).length
                  : 0;
                return (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.collectorCode || 'COL'}) {isModeB ? `— ${count} Farmers` : ''}
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <label className="mcc-label" style={{ marginBottom: 4 }}>
              {isEn ? '3. Session Columns:' : '3. Igihe cy\'Amata:'}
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
                ? `💾 Save Changes (${dirtyCount})`
                : `💾 Bika Impinduka (${dirtyCount})`}
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="mcc-toolbar-row" style={{ padding: '8px 18px', background: '#ffffff', borderBottom: '1px solid #f1f5f9' }}>
        <div className="mcc-search-box" style={{ maxWidth: 320 }}>
          <span className="mcc-search-icon" aria-hidden="true">🔍</span>
          <input
            type="text"
            className="mcc-input"
            placeholder={isEn ? 'Search farmer name, code, phone...' : 'Shakisha umworozi ku izina, code...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="mcc-search-clear"
              onClick={() => setSearchQuery('')}
              aria-label={isEn ? 'Clear search' : 'Gusiba ibyo washakishije'}
            >
              ✕
            </button>
          )}
        </div>

        <div className="mcc-filter-group" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.85rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={filterMissing}
              onChange={(e) => setFilterMissing(e.target.checked)}
            />
            {isEn ? 'Show unentered only' : 'Erekana abatarafashwe gusa'}
          </label>

          <span className="mcc-badge mcc-badge-info">
            {isEn
              ? `${filteredRows.length} farmers listed`
              : `${filteredRows.length} aborozi ku rutonde`}
          </span>
        </div>
      </div>

      {saveSuccessMsg && <div className="mcc-alert-success" style={{ margin: '12px 18px' }}>{saveSuccessMsg}</div>}
      {saveErrorMsg && <div className="mcc-alert-danger" style={{ margin: '12px 18px' }}>{saveErrorMsg}</div>}

      {/* Spreadsheet Grid Table */}
      <div style={{ maxHeight: '60vh', overflowX: 'auto', overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}>
        {loading ? (
          <div className="mcc-loading">{isEn ? 'Loading farmers spreadsheet...' : 'Turimo gutegura imbonerahamwe...'}</div>
        ) : filteredRows.length === 0 ? (
          <div className="mcc-empty-state" style={{ padding: '30px 10px' }}>
            <p>
              {isEn
                ? 'No farmers found for this collector. Please register or bulk import farmers under this collector.'
                : 'Nta borozi bashamikiye kuri uyu mucunda. Andika cyangwa winjize aborozi benshi.'}
            </p>
          </div>
        ) : (
          <table className="mcc-sheet-table">
            <thead>
              <tr>
                <th style={{ width: 40, textAlign: 'center' }}>#</th>
                <th style={{ width: 100 }}>{isEn ? 'Code' : 'Kode'}</th>
                <th>{isEn ? 'Farmer Name' : 'Amazina y\'Umworozi'}</th>
                {sessionFilter !== 'evening' && (
                  <th style={{ width: 140, textAlign: 'right' }}>
                    {isEn ? 'Morning (AM Litres)' : 'Igitondo (L)'}
                  </th>
                )}
                {sessionFilter !== 'morning' && (
                  <th style={{ width: 140, textAlign: 'right' }}>
                    {isEn ? 'Evening (PM Litres)' : 'Umugoroba (L)'}
                  </th>
                )}
                <th style={{ width: 120, textAlign: 'right' }}>{isEn ? 'Total (L)' : 'Yose (L)'}</th>
                <th style={{ width: 110, textAlign: 'center' }}>{isEn ? 'Status' : 'Imiterere'}</th>
                <th style={{ width: 80, textAlign: 'center' }}>{isEn ? 'Audit' : 'Amateka'}</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r, rowIdx) => {
                const farmerKey = r.farmerId ? String(r.farmerId) : 'col';
                const mVal = Number(r.morningLiters || 0);
                const evVal = Number(r.eveningLiters || 0);
                const rowTotal = Number((mVal + evVal).toFixed(2));
                const hasValue = rowTotal > 0;

                return (
                  <tr key={farmerKey} className={r.isDirty ? 'mcc-tr-dirty' : ''}>
                    <td style={{ textAlign: 'center', color: '#64748b', fontSize: '0.8rem' }}>
                      {rowIdx + 1}
                    </td>
                    <td style={{ fontWeight: 600, color: '#334155' }}>
                      {r.farmerCode}
                    </td>
                    <td>
                      <div style={{ fontWeight: 700, color: '#0f172a' }}>{r.farmerName}</div>
                      {r.phone && <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{r.phone}</div>}
                    </td>

                    {/* Morning Input */}
                    {sessionFilter !== 'evening' && (
                      <td>
                        <input
                          ref={(el) => { inputRefs.current[`${farmerKey}_morning`] = el; }}
                          type="text"
                          inputMode="decimal"
                          className={`mcc-sheet-input ${r.isDirty ? 'is-dirty' : ''} ${Number(r.morningLiters) > 0 ? 'has-val' : ''}`}
                          placeholder="0.0"
                          value={r.morningLiters}
                          onChange={(e) => handleCellChange(farmerKey, 'morning', e.target.value)}
                          onKeyDown={(e) => handleKeyDown(e, rowIdx, 'morning')}
                        />
                      </td>
                    )}

                    {/* Evening Input */}
                    {sessionFilter !== 'morning' && (
                      <td>
                        <input
                          ref={(el) => { inputRefs.current[`${farmerKey}_evening`] = el; }}
                          type="text"
                          inputMode="decimal"
                          className={`mcc-sheet-input ${r.isDirty ? 'is-dirty' : ''} ${Number(r.eveningLiters) > 0 ? 'has-val' : ''}`}
                          placeholder="0.0"
                          value={r.eveningLiters}
                          onChange={(e) => handleCellChange(farmerKey, 'evening', e.target.value)}
                          onKeyDown={(e) => handleKeyDown(e, rowIdx, 'evening')}
                        />
                      </td>
                    )}

                    {/* Auto Total */}
                    <td className="mcc-sheet-total-cell">
                      {rowTotal > 0 ? (
                        <span style={{ color: '#0284c7' }}>{formatLiters(rowTotal)}</span>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>—</span>
                      )}
                    </td>

                    {/* Status Badge */}
                    <td style={{ textAlign: 'center' }}>
                      {r.isDirty ? (
                        <span className="mcc-badge mcc-badge-warning">{isEn ? '● Unsaved' : '● Ntibirabikwa'}</span>
                      ) : r.existingRecordId ? (
                        <span className="mcc-badge mcc-badge-success">{isEn ? '✓ Saved' : '✓ Byabitswe'}</span>
                      ) : (
                        <span className="mcc-badge mcc-badge-secondary" style={{ opacity: 0.6 }}>
                          {isEn ? 'Empty' : 'Nta mata'}
                        </span>
                      )}
                    </td>

                    {/* Audit / Correction Action */}
                    <td style={{ textAlign: 'center' }}>
                      {r.existingRecordId ? (
                        <button
                          type="button"
                          className="mcc-btn mcc-btn-xs mcc-btn-secondary"
                          title={isEn ? 'View correction history' : 'Reba amateka y\'ikosora'}
                          onClick={() => handleOpenAudit(r.existingRecordId!, r.farmerName)}
                        >
                          📜
                        </button>
                      ) : (
                        <span style={{ color: '#cbd5e1' }}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Floating Bottom Live Summary Bar */}
      <div className="mcc-spreadsheet-footer">
        <div className="mcc-stat-strip">
          <div className="mcc-stat-strip-item">
            <span className="mcc-stat-strip-label">{isEn ? 'Entered Farmers:' : 'Abafashwe:'}</span>
            <span className="mcc-stat-strip-val">{totalEnteredFarmers} / {rows.length}</span>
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
              ? `💾 Save Changes (${dirtyCount})`
              : `💾 Bika Impinduka (${dirtyCount})`}
        </button>
      </div>

      {/* Audit History Modal */}
      {auditModalOpen && (
        <div className="mcc-modal-backdrop" onClick={() => setAuditModalOpen(false)}>
          <div className="mcc-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="mcc-modal-header">
              <div>
                <div className="mcc-badge mcc-badge-primary">
                  {isEn ? 'AUDIT TRAIL & CORRECTION LOG' : 'AMATEKA Y\'IKOSORA'}
                </div>
                <h3 className="mcc-modal-title">
                  {auditRecordName} — {selectedDate}
                </h3>
              </div>
              <button
                type="button"
                className="mcc-modal-close-btn"
                onClick={() => setAuditModalOpen(false)}
              >
                ✕
              </button>
            </div>

            <div style={{ padding: '16px 0' }}>
              {loadingAudit ? (
                <div className="mcc-loading">{isEn ? 'Loading audit trail...' : 'Turimo gushaka amateka...'}</div>
              ) : auditLogs.length === 0 ? (
                <p style={{ color: '#64748b', textAlign: 'center', padding: 20 }}>
                  {isEn ? 'No previous modifications recorded for this entry.' : 'Nta zindi mpinduka zigeze zikorwa kuri uyu mworozi.'}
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
