import React, { useState, useRef } from 'react';
import * as XLSX from 'xlsx';
import { MCCCollector } from './mcc-types';

interface MCCBulkImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  entityType: 'farmers' | 'collectors';
  collectors?: MCCCollector[];
  defaultCollectorId?: number | null;
  lang: 'rw' | 'en';
}

interface ParsedRow {
  _tempId: string;
  name: string;
  code: string;
  farmerCode?: string;
  collectorCode?: string;
  phone: string;
  nationalId: string;
  bankName: string;
  accountNumber: string;
  collector: string;
  mccCollectorId?: number | string | null;
  collectorName?: string;
  location?: string;
  pricePerLiter?: string;
  additionalRate?: string;
  isValid?: boolean;
  isDuplicate?: boolean;
  errors?: string[];
  warnings?: string[];
  selected?: boolean;
}

export default function MCCBulkImportModal({
  isOpen,
  onClose,
  onSuccess,
  entityType,
  collectors = [],
  defaultCollectorId = null,
  lang,
}: MCCBulkImportModalProps) {
  const [step, setStep] = useState<'upload' | 'preview' | 'success'>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [selectedCollectorId, setSelectedCollectorId] = useState<string>(
    defaultCollectorId ? String(defaultCollectorId) : (collectors[0]?.id ? String(collectors[0].id) : '')
  );

  // Preview data
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [filterTab, setFilterTab] = useState<'all' | 'valid' | 'issues'>('all');
  const [importSummary, setImportSummary] = useState<{ total: number; imported: number; duplicates: number; errors: number } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const isEn = lang === 'en';

  React.useEffect(() => {
    if (defaultCollectorId) {
      setSelectedCollectorId(String(defaultCollectorId));
    } else if (!selectedCollectorId && collectors[0]?.id) {
      setSelectedCollectorId(String(collectors[0].id));
    }
  }, [defaultCollectorId, collectors, selectedCollectorId]);

  if (!isOpen) return null;

  const resetState = () => {
    setStep('upload');
    setFile(null);
    setParsing(false);
    setSubmitting(false);
    setErrorMsg('');
    setRows([]);
    setFilterTab('all');
    setImportSummary(null);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleDownloadTemplate = () => {
    const wb = XLSX.utils.book_new();
    if (entityType === 'farmers') {
      const sample = [
        ['Amazina y\'Umworozi (Name)', 'Kode (Code)', 'Telefoni (Phone)', 'Indangamuntu (National ID)', 'Banki (Bank)', 'Konti (Account)', 'Umucunda (Collector)'],
        ['Habimana Emmanuel', 'FAR-1001', '0788123456', '1199080012345678', 'BK', '00045001234', collectors[0]?.collectorCode || collectors[0]?.name || 'COL-001'],
        ['Mukamana Claire', 'FAR-1002', '0789654321', '1199580098765432', 'BPR', '1300456789', collectors[0]?.collectorCode || collectors[0]?.name || 'COL-001'],
      ];
      const ws = XLSX.utils.aoa_to_sheet(sample);
      ws['!cols'] = [{ wch: 25 }, { wch: 15 }, { wch: 15 }, { wch: 20 }, { wch: 10 }, { wch: 18 }, { wch: 20 }];
      XLSX.utils.book_append_sheet(wb, ws, 'Farmers Template');
      XLSX.writeFile(wb, 'MCC_Farmers_Import_Template.xlsx');
    } else {
      const sample = [
        ['Amazina y\'Umucunda (Name)', 'Kode (Code)', 'Telefoni (Phone)', 'Indangamuntu (National ID)', 'Banki (Bank)', 'Konti (Account)', 'Ahantu (Location)'],
        ['Kwizera Pierre', 'COL-101', '0788111222', '1198580011223344', 'BK', '00045009988', 'Gasaka'],
        ['Uwase Jeannette', 'COL-102', '0788333444', '1199080033445566', 'BPR', '1300998877', 'Kaduha'],
      ];
      const ws = XLSX.utils.aoa_to_sheet(sample);
      ws['!cols'] = [{ wch: 25 }, { wch: 15 }, { wch: 15 }, { wch: 20 }, { wch: 10 }, { wch: 18 }, { wch: 15 }];
      XLSX.utils.book_append_sheet(wb, ws, 'Collectors Template');
      XLSX.writeFile(wb, 'MCC_Collectors_Import_Template.xlsx');
    }
  };

  const handleFileSelect = (selectedFile: File) => {
    setFile(selectedFile);
    setErrorMsg('');
  };

  const handleUploadAndParse = async () => {
    if (!file) {
      setErrorMsg(isEn ? 'Please choose a file to upload.' : 'Hitamo dosiye ushaka kwinjiza.');
      return;
    }

    try {
      setParsing(true);
      setErrorMsg('');

      const formData = new FormData();
      formData.append('file', file);

      const parseRes = await fetch('/api/mcc/import/parse', {
        method: 'POST',
        body: formData,
        credentials: 'include',
      });

      if (!parseRes.ok) {
        const err = await parseRes.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to read file.' : 'Ntibyakunze gusoma iyi dosiye.'));
      }

      const parsedData = await parseRes.json();
      const rawRows: ParsedRow[] = (parsedData.rows || []).map((r: any, idx: number) => ({
        ...r,
        _tempId: `row-${idx + 1}`,
        selected: true,
      }));

      // Now run server validation to check against existing database records
      const validateEndpoint = entityType === 'farmers' ? '/api/mcc/farmers/bulk' : '/api/mcc/collectors/bulk';
      const validateBody = entityType === 'farmers'
        ? { farmers: rawRows, defaultCollectorId: selectedCollectorId ? Number(selectedCollectorId) : null, validateOnly: true }
        : { collectors: rawRows, validateOnly: true };

      const valRes = await fetch(validateEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validateBody),
        credentials: 'include',
      });

      if (valRes.ok) {
        const valData = await valRes.json();
        const mergedRows = (valData.rows || rawRows).map((r: any) => ({
          ...r,
          selected: r.isValid !== false,
        }));
        setRows(mergedRows);
      } else {
        setRows(rawRows);
      }

      setStep('preview');
    } catch (err: any) {
      setErrorMsg(err.message || (isEn ? 'Error reading file.' : 'Habaye ikibazo mu gusoma dosiye.'));
    } finally {
      setParsing(false);
    }
  };

  const handleCellChange = (tempId: string, field: keyof ParsedRow, value: string) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r._tempId !== tempId) return r;
        const nextCode = field === 'code' ? value : (r.code || r.farmerCode || r.collectorCode || '');
      const updated: ParsedRow = {
        ...r,
        [field]: value,
        ...(field === 'code' ? { farmerCode: nextCode, collectorCode: nextCode } : {}),
        ...(field === 'mccCollectorId' ? { mccCollectorId: value ? Number(value) : null } : {}),
      };
        // Quick local validation recheck
        const errors = [];
        if (!updated.name || !updated.name.trim()) errors.push('Name required');
        if (entityType === 'farmers' && !updated.mccCollectorId && !selectedCollectorId && !updated.collector) {
          errors.push('Collector required');
        }
        updated.isValid = errors.length === 0;
        updated.errors = errors;
        return updated;
      })
    );
  };

  const handleToggleSelect = (tempId: string) => {
    setRows((prev) =>
      prev.map((r) => (r._tempId === tempId ? { ...r, selected: !r.selected } : r))
    );
  };

  const handleConfirmImport = async () => {
    const selectedRows = rows.filter((r) => r.selected && r.isValid !== false);
    if (selectedRows.length === 0) {
      setErrorMsg(isEn ? 'No valid rows selected for import.' : 'Nta myirondoro yemewe yahiswemo.');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg('');

      const endpoint = entityType === 'farmers' ? '/api/mcc/farmers/bulk' : '/api/mcc/collectors/bulk';
      const body = entityType === 'farmers'
        ? { farmers: selectedRows, defaultCollectorId: selectedCollectorId ? Number(selectedCollectorId) : null }
        : { collectors: selectedRows };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        credentials: 'include',
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(data.message || (isEn ? 'Failed to complete import.' : 'Kwinjiza ntibyakunze.'));
      }

      setImportSummary({
        total: rows.length,
        imported: data.summary?.imported || selectedRows.length,
        duplicates: data.summary?.duplicates || 0,
        errors: data.summary?.errors || (rows.length - selectedRows.length),
      });

      setStep('success');
      onSuccess();
    } catch (err: any) {
      setErrorMsg(err.message || 'Error executing import.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredRows = rows.filter((r) => {
    if (filterTab === 'valid') return r.isValid !== false && !r.isDuplicate;
    if (filterTab === 'issues') return r.isValid === false || r.isDuplicate;
    return true;
  });

  const validCount = rows.filter((r) => r.isValid !== false && !r.isDuplicate).length;
  const issueCount = rows.filter((r) => r.isValid === false || r.isDuplicate).length;

  return (
    <div className="mcc-modal-backdrop">
      <div className="mcc-modal-card mcc-modal-xl">
        {/* Header */}
        <div className="mcc-modal-header">
          <div>
            <div className="mcc-badge mcc-badge-primary">
              {entityType === 'farmers'
                ? (isEn ? 'BULK FARMER IMPORT' : 'KWINJIZA ABOROZI ICYARIMWE')
                : (isEn ? 'BULK COLLECTOR IMPORT' : 'KWINJIZA ABACUNDA ICYARIMWE')}
            </div>
            <h2 className="mcc-modal-title">
              {entityType === 'farmers'
                ? (isEn ? 'Import Farmers (Excel, CSV, PDF)' : 'Injiza Aborozi benshi (Excel, CSV, PDF)')
                : (isEn ? 'Import Collectors (Excel, CSV)' : 'Injiza Abacunda benshi (Excel, CSV)')}
            </h2>
          </div>
          <button type="button" className="mcc-modal-close-btn" onClick={handleClose}>
            ✕
          </button>
        </div>

        {errorMsg && <div className="mcc-alert-danger">{errorMsg}</div>}

        {/* STEP 1: UPLOAD */}
        {step === 'upload' && (
          <div className="mcc-bulk-upload-body">
            {entityType === 'farmers' && collectors.length > 0 && (
              <div className="mcc-card" style={{ marginBottom: 16 }}>
                <label className="mcc-label">
                  {isEn ? 'Default Assigned Collector (Optional):' : 'Umucunda ashamikiyeho w\'ibanze (Niba idosiye itamufite):'}
                </label>
                <select
                  className="mcc-select"
                  value={selectedCollectorId}
                  onChange={(e) => setSelectedCollectorId(e.target.value)}
                >
                  <option value="">{isEn ? '— Auto-detect from file column —' : '— Ibyisome mu mbata y\'idosiye —'}</option>
                  {collectors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.collectorCode || 'COL'})
                    </option>
                  ))}
                </select>
                <p className="mcc-hint-text">
                  {isEn
                    ? 'If your spreadsheet has a "Collector" column, each farmer will automatically be linked to their named collector. Otherwise, they will all be assigned to this collector.'
                    : 'Niba idosiye irimo inkingi y\'Umucunda, buri mworozi azashyirwa munsi y\'uwo mucunda. Bitabaye ibyo, bose bazashyirwa munsi y\'umucunda wahisemo hano.'}
                </p>
              </div>
            )}

            <div
              className={`mcc-dropzone ${file ? 'has-file' : ''}`}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                  handleFileSelect(e.dataTransfer.files[0]);
                }
              }}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                style={{ display: 'none' }}
                accept=".xlsx,.xls,.csv,.pdf"
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    handleFileSelect(e.target.files[0]);
                  }
                }}
              />
              <div className="mcc-dropzone-icon">📁</div>
              {file ? (
                <div className="mcc-dropzone-details">
                  <div className="mcc-dropzone-filename">{file.name}</div>
                  <div className="mcc-dropzone-filesize">{(file.size / 1024).toFixed(1)} KB</div>
                  <span className="mcc-badge mcc-badge-success">{isEn ? 'Ready to parse' : 'Yiteguye gusomwa'}</span>
                </div>
              ) : (
                <div className="mcc-dropzone-prompt">
                  <p><strong>{isEn ? 'Click or drag and drop your file here' : 'Kanda cyangwa kunkurira dosiye yawe hano'}</strong></p>
                  <p className="mcc-dropzone-subtext">
                    {isEn ? 'Supported formats: .xlsx, .xls, .csv, .pdf' : 'Ubwoko bwemewe: .xlsx, .xls, .csv, .pdf'}
                  </p>
                </div>
              )}
            </div>

            <div className="mcc-modal-footer" style={{ marginTop: 24 }}>
              <button
                type="button"
                className="mcc-btn mcc-btn-secondary"
                onClick={handleDownloadTemplate}
              >
                {isEn ? '📥 Download Sample Template (.xlsx)' : '📥 Kuramo Urugero rwa Dosiye (.xlsx)'}
              </button>
              <button
                type="button"
                className="mcc-btn mcc-btn-primary"
                disabled={!file || parsing}
                onClick={handleUploadAndParse}
              >
                {parsing ? (isEn ? 'Reading File...' : 'Irimo gusomwa...') : (isEn ? 'Next: Review & Edit →' : 'Komeza: Suzuma & Kosora →')}
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: PREVIEW & EDIT */}
        {step === 'preview' && (
          <div className="mcc-bulk-preview-body">
            <div className="mcc-toolbar-row" style={{ marginBottom: 12 }}>
              <div className="mcc-btn-group">
                <button
                  type="button"
                  className={`mcc-btn mcc-btn-sm ${filterTab === 'all' ? 'mcc-btn-primary' : 'mcc-btn-secondary'}`}
                  onClick={() => setFilterTab('all')}
                >
                  {isEn ? `All (${rows.length})` : `Bose (${rows.length})`}
                </button>
                <button
                  type="button"
                  className={`mcc-btn mcc-btn-sm ${filterTab === 'valid' ? 'mcc-btn-primary' : 'mcc-btn-secondary'}`}
                  onClick={() => setFilterTab('valid')}
                >
                  {isEn ? `Valid (${validCount})` : `Abejejwe (${validCount})`}
                </button>
                <button
                  type="button"
                  className={`mcc-btn mcc-btn-sm ${filterTab === 'issues' ? 'mcc-btn-danger' : 'mcc-btn-secondary'}`}
                  onClick={() => setFilterTab('issues')}
                >
                  {isEn ? `Issues / Duplicates (${issueCount})` : `Ibibazo / Ibisubiyemo (${issueCount})`}
                </button>
              </div>

              <div className="mcc-preview-actions">
                <span className="mcc-badge mcc-badge-info">
                  {isEn
                    ? `${rows.filter((r) => r.selected).length} of ${rows.length} selected`
                    : `${rows.filter((r) => r.selected).length} muri ${rows.length} batoranyijwe`}
                </span>
              </div>
            </div>

            <div className="mcc-table-wrapper" style={{ maxHeight: 380, overflowY: 'auto' }}>
              <table className="mcc-table mcc-table-dense">
                <thead>
                  <tr>
                    <th style={{ width: 36 }}>
                      <input
                        type="checkbox"
                        checked={rows.length > 0 && rows.every((r) => r.selected)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setRows((prev) => prev.map((r) => ({ ...r, selected: checked })));
                        }}
                      />
                    </th>
                    <th style={{ width: 110 }}>{isEn ? 'Status' : 'Imiterere'}</th>
                    <th>{isEn ? 'Name *' : 'Amazina *'}</th>
                    <th style={{ width: 110 }}>{isEn ? 'Code' : 'Kode'}</th>
                    {entityType === 'farmers' && <th>{isEn ? 'Collector *' : 'Umucunda *'}</th>}
                    <th>{isEn ? 'Phone' : 'Telefoni'}</th>
                    <th>{isEn ? 'Bank' : 'Banki'}</th>
                    <th>{isEn ? 'Account No.' : 'Konti'}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((r) => {
                    const hasError = r.isValid === false;
                    const isDup = r.isDuplicate;

                    return (
                      <tr key={r._tempId} className={hasError ? 'mcc-tr-error' : isDup ? 'mcc-tr-warning' : ''}>
                        <td>
                          <input
                            type="checkbox"
                            checked={Boolean(r.selected)}
                            onChange={() => handleToggleSelect(r._tempId)}
                          />
                        </td>
                        <td>
                          {hasError ? (
                            <span className="mcc-badge mcc-badge-danger" title={r.errors?.join(', ')}>
                              {isEn ? 'Error' : 'Ikosa'}
                            </span>
                          ) : isDup ? (
                            <span className="mcc-badge mcc-badge-warning" title={r.warnings?.join(', ')}>
                              {isEn ? 'Duplicate' : 'Irasanzwe'}
                            </span>
                          ) : (
                            <span className="mcc-badge mcc-badge-success">{isEn ? '✓ Ready' : '✓ Yiteguye'}</span>
                          )}
                        </td>
                        <td>
                          <input
                            type="text"
                            className="mcc-table-input"
                            value={r.name}
                            onChange={(e) => handleCellChange(r._tempId, 'name', e.target.value)}
                            placeholder={isEn ? 'Farmer Name' : 'Izina'}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            className="mcc-table-input"
                            value={r.code || r.farmerCode || r.collectorCode || ''}
                            onChange={(e) => handleCellChange(r._tempId, 'code', e.target.value)}
                            placeholder={entityType === 'collectors' ? 'COL-...' : 'FAR-...'}
                          />
                        </td>
                        {entityType === 'farmers' && (
                          <td>
                            <select
                              className="mcc-table-select"
                              value={r.mccCollectorId || selectedCollectorId || ''}
                              onChange={(e) => handleCellChange(r._tempId, 'mccCollectorId', e.target.value)}
                            >
                              <option value="">{isEn ? 'Select collector...' : 'Hitamo umucunda...'}</option>
                              {collectors.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </td>
                        )}
                        <td>
                          <input
                            type="text"
                            className="mcc-table-input"
                            value={r.phone || ''}
                            onChange={(e) => handleCellChange(r._tempId, 'phone', e.target.value)}
                            placeholder="078..."
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            className="mcc-table-input"
                            value={r.bankName || 'BK'}
                            onChange={(e) => handleCellChange(r._tempId, 'bankName', e.target.value)}
                            placeholder="BK"
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            className="mcc-table-input"
                            value={r.accountNumber || ''}
                            onChange={(e) => handleCellChange(r._tempId, 'accountNumber', e.target.value)}
                            placeholder="00045..."
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mcc-modal-footer" style={{ marginTop: 16 }}>
              <button
                type="button"
                className="mcc-btn mcc-btn-secondary"
                onClick={() => setStep('upload')}
              >
                {isEn ? '← Back to Upload' : '← Subira inyuma'}
              </button>
              <button
                type="button"
                className="mcc-btn mcc-btn-primary"
                disabled={importing || rows.filter((r) => r.selected).length === 0}
                onClick={handleConfirmImport}
              >
                {importing
                  ? (isEn ? 'Importing...' : 'Biri kwinjizwa...')
                  : isEn
                    ? `Confirm & Import ${rows.filter((r) => r.selected).length} Records`
                    : `Emeza Kwinjiza Imyirondoro ${rows.filter((r) => r.selected).length}`}
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: SUCCESS */}
        {step === 'success' && importSummary && (
          <div className="mcc-bulk-success-body" style={{ textAlign: 'center', padding: '30px 10px' }}>
            <div style={{ fontSize: 56, color: '#16a34a', marginBottom: 12 }}>✓</div>
            <h3 style={{ fontSize: 20, fontWeight: 700, color: '#0f172a', marginBottom: 8 }}>
              {isEn ? 'Import Completed Successfully!' : 'Kwinjiza byarangiye neza!'}
            </h3>
            <p style={{ color: '#475569', marginBottom: 24 }}>
              {entityType === 'farmers'
                ? (isEn ? 'The farmers have been saved and assigned to their collectors.' : 'Aborozi babitswe neza kandi bashyizwe munsi y\'abacunda babo.')
                : (isEn ? 'The collectors have been registered and are available for milk intake.' : 'Abacunda banditse neza kandi biteguye gukoreshwa.')}
            </p>

            <div className="mcc-stats-grid" style={{ marginBottom: 24 }}>
              <div className="mcc-stat-card">
                <div className="mcc-stat-label">{isEn ? 'Imported' : 'Abinjijwe'}</div>
                <div className="mcc-stat-value" style={{ color: '#16a34a' }}>{importSummary.imported}</div>
              </div>
              <div className="mcc-stat-card">
                <div className="mcc-stat-label">{isEn ? 'Duplicates Skipped' : 'Ibisubiyemo byasimbijwe'}</div>
                <div className="mcc-stat-value" style={{ color: '#d97706' }}>{importSummary.duplicates}</div>
              </div>
              <div className="mcc-stat-card">
                <div className="mcc-stat-label">{isEn ? 'Total in File' : 'Bose hamwe'}</div>
                <div className="mcc-stat-value">{importSummary.total}</div>
              </div>
            </div>

            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              onClick={handleClose}
            >
              {isEn ? 'Close & View Records' : 'Funga & Reba Amakuru'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
