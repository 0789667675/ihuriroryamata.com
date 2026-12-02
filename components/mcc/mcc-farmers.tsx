import React, { useState, useEffect } from 'react';
import { MCCFarmer, MCCCollector, MCCOrgSettings, formatLiters, formatRwf } from './mcc-types';
import MCCBulkImportModal from './mcc-bulk-import-modal';

interface MCCFarmersProps {
  settings: MCCOrgSettings | null;
  onUpdateSettings: (settings: Partial<MCCOrgSettings>) => Promise<void>;
  onNavigateTab: (tab: string) => void;
  lang: 'rw' | 'en';
}

const getKigaliDate = () => {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Africa/Kigali',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${date.year}-${date.month}-${date.day}`;
};

export default function MCCFarmers({ settings, onUpdateSettings, onNavigateTab, lang }: MCCFarmersProps) {
  const [farmers, setFarmers] = useState<MCCFarmer[]>([]);
  const [collectors, setCollectors] = useState<MCCCollector[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [collectorFilter, setCollectorFilter] = useState('');
  const [page, setPage] = useState(1);
  const limit = 50;

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [editingFarmer, setEditingFarmer] = useState<MCCFarmer | null>(null);
  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formCollectorId, setFormCollectorId] = useState('');
  const [formNationalId, setFormNationalId] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formBankName, setFormBankName] = useState('BK');
  const [formAccountNumber, setFormAccountNumber] = useState('');
  const [formStatus, setFormStatus] = useState<'active' | 'inactive'>('active');
  const [formEffectiveDate, setFormEffectiveDate] = useState(getKigaliDate);
  const [formError, setFormError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isEn = lang === 'en';
  const isFarmerAccountingActive = settings?.farmerAccountingEnabled || settings?.accountingMode === 'MODE_B';

  const loadData = async () => {
    try {
      setLoading(true);
      setLoadError('');
      // Load collectors for dropdown
      const colRes = await fetch(`/api/mcc/collectors`, { credentials: 'include' });
      if (colRes.ok) {
        const colData = await colRes.json();
        setCollectors(Array.isArray(colData) ? colData : []);
      }

      // Load farmers
      const offset = (page - 1) * limit;
      let url = `/api/mcc/farmers?limit=${limit}&offset=${offset}&search=${encodeURIComponent(search)}`;
      if (collectorFilter) url += `&collectorId=${collectorFilter}`;

      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to load farmers.' : 'Ntibyakunze gushaka aborozi.'));
      }
      const data = await res.json();
      setFarmers(data.data || []);
      setTotalCount(data.total || 0);
    } catch (err: any) {
      console.error('Failed to load farmers:', err);
      setLoadError(err?.message || (isEn ? 'Failed to load farmers.' : 'Ntibyakunze gushaka aborozi.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [search, collectorFilter, page]);

  const openCreateModal = () => {
    setEditingFarmer(null);
    setFormName('');
    setFormCode(`FAR-${String(Date.now()).slice(-4)}`);
    setFormCollectorId(collectors[0]?.id ? String(collectors[0].id) : '');
    setFormNationalId('');
    setFormPhone('');
    setFormBankName('BK');
    setFormAccountNumber('');
    setFormStatus('active');
    setFormEffectiveDate(getKigaliDate());
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditModal = (f: MCCFarmer) => {
    setEditingFarmer(f);
    setFormName(f.name);
    setFormCode(f.farmerCode || '');
    setFormCollectorId(String(f.mccCollectorId));
    setFormNationalId(f.nationalId || '');
    setFormPhone(f.phone || '');
    setFormBankName(f.bankName || 'BK');
    setFormAccountNumber(f.accountNumber || '');
    setFormStatus(f.status);
    setFormEffectiveDate(getKigaliDate());
    setFormError('');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      setFormError(isEn ? 'Farmer name is required.' : "Izina ry'umworozi rirakenewe.");
      return;
    }
    if (!formCollectorId) {
      setFormError(isEn ? 'Please select an assigned collector.' : 'Hitamo umucunda ashamikiyeho.');
      return;
    }
    try {
      setSubmitting(true);
      setFormError('');
      const payload = {
        name: formName.trim(),
        farmerCode: formCode.trim().toUpperCase(),
        mccCollectorId: Number(formCollectorId),
        nationalId: formNationalId.trim() || null,
        phone: formPhone.trim() || null,
        bankName: formBankName.trim() || null,
        accountNumber: formAccountNumber.trim() || null,
        status: formStatus,
        effectiveDate: formEffectiveDate,
      };

      const url = editingFarmer ? `/api/mcc/farmers/${editingFarmer.id}` : `/api/mcc/farmers`;
      const method = editingFarmer ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Failed to save farmer.');
      }

      setIsModalOpen(false);
      loadData();
    } catch (err: any) {
      setFormError(err.message || 'Error saving farmer.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnableFarmerAccounting = async () => {
    await onUpdateSettings({
      farmerAccountingEnabled: true,
      accountingMode: 'MODE_B',
    });
  };

  return (
    <div className="mcc-container">
      {/* Top Banner / Mode Notice */}
      <div className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge mcc-badge-primary">
              {isEn ? 'OPTIONAL FARMER ACCOUNTING (DOCUMENT 2)' : 'URUTONDE RW\'ABOROZI B\'ABACUNDA'}
            </div>
            <h1 className="mcc-card-title">{isEn ? "Collectors' Farmers Register" : "Aborozi b'Abacunda"}</h1>
            <p className="mcc-card-subtitle">
              {isEn
                ? 'Register and manage farmers assigned to specific MCC collectors. Farmer registration is optional.'
                : 'Iri kaye ryunganira ibaruramari ry\'abacunda ryemerera MCC kwandika aborozi bishamikiye kuri buri mucunda.'}
            </p>
          </div>
          {isFarmerAccountingActive && (
            <div className="mcc-hero-actions">
              <button
                type="button"
                className="mcc-btn mcc-btn-secondary"
                onClick={() => setIsBulkImportOpen(true)}
              >
                {isEn ? '📥 Bulk Import (Excel, CSV, PDF)' : '📥 Injiza Benshi (Excel, CSV, PDF)'}
              </button>
              <button
                type="button"
                className="mcc-btn mcc-btn-primary"
                onClick={openCreateModal}
              >
                {isEn ? '+ Register Farmer' : '+ Andika Umworozi'}
              </button>
            </div>
          )}
        </div>

        {/* Collector-only accounting callout if Farmer accounting is inactive */}
        {!isFarmerAccountingActive && (
          <div className="mcc-alert-info">
            <div className="mcc-alert-title">
              {isEn ? 'Collector-Only Accounting is Active' : 'Ibaruramari ry\'Abacunda Gusa Rirakora'}
            </div>
            <p>
              {isEn
                ? 'Your organization is currently operating with collector-only accounting. Record and manage collectors without registering individual farmers. You can enable collector and farmer accounting at any time to manage collectors and their associated farmers.'
                : 'Iri kusanyirizo rikoresha ibaruramari ry\'abacunda gusa. Kwandika no gucunga abacunda bikorwa nta kwandika aborozi ku giti cyabo. Ushobora gufungura ibaruramari ry\'abacunda n\'aborozi igihe cyose ubishakiye.'}
            </p>
            <button
              type="button"
              className="mcc-btn mcc-btn-sm mcc-btn-primary"
              onClick={handleEnableFarmerAccounting}
            >
              {isEn ? 'Enable Collector and Farmer Accounting' : 'Koresha Ibaruramari ry\'Abacunda n\'Aborozi'}
            </button>
          </div>
        )}

        {/* Toolbar */}
        {isFarmerAccountingActive && (
          <div className="mcc-toolbar-row">
            <div className="mcc-search-box">
              <span className="mcc-search-icon" aria-hidden="true">🔍</span>
              <input
                type="text"
                className="mcc-input"
                placeholder={isEn ? 'Search farmer name, phone, code...' : 'Shakisha umworozi ku izina, telefoni, kode...'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  className="mcc-search-clear"
                  onClick={() => setSearch('')}
                  aria-label={isEn ? 'Clear search' : 'Gusiba ibyo washakishije'}
                >
                  ✕
                </button>
              )}
            </div>
            <div className="mcc-filter-group">
              <label className="mcc-label" style={{ marginBottom: 0 }}>{isEn ? 'Filter by Collector:' : 'Hitamo Umucunda:'}</label>
              <select
                className="mcc-select"
                value={collectorFilter}
                onChange={(e) => {
                  setCollectorFilter(e.target.value);
                  setPage(1);
                }}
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

      {/* Farmers Table */}
      {isFarmerAccountingActive && (
        <div className="mcc-card">
          {loadError ? (
            <div className="mcc-alert-danger" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span>{loadError}</span>
              <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" onClick={loadData}>
                {isEn ? 'Retry' : 'Ongera ugerageze'}
              </button>
            </div>
          ) : loading ? (
            <div className="mcc-loading">{isEn ? 'Loading farmers...' : 'Turimo gushaka aborozi...'}</div>
          ) : farmers.length === 0 ? (
            <div className="mcc-empty-state">
              <p>{isEn ? 'No farmers registered yet.' : 'Nta mworozi wanditse aragaragara.'}</p>
              <button type="button" className="mcc-btn mcc-btn-primary" onClick={openCreateModal}>
                {isEn ? 'Register First Farmer' : 'Andika Umworozi wa Mbere'}
              </button>
            </div>
          ) : (
            <>
              <div className="mcc-table-wrapper mcc-desktop-only">
                <table className="mcc-table">
                  <thead>
                    <tr>
                      <th>{isEn ? 'Code' : 'Kode'}</th>
                      <th>{isEn ? 'Farmer Name' : 'Izina ry\'Umworozi'}</th>
                      <th>{isEn ? 'Assigned Collector' : 'Umucunda Ashamikiyeho'}</th>
                      <th>{isEn ? 'National ID' : 'Indangamuntu'}</th>
                      <th>{isEn ? 'Phone' : 'Telefoni'}</th>
                      <th>{isEn ? 'Bank & Account' : 'Banki na Konti'}</th>
                      <th>{isEn ? 'Total Liters' : 'Amata (L)'}</th>
                      <th>Ejoheza (50 RWF/L)</th>
                      <th>{isEn ? 'Status' : 'Imiterere'}</th>
                      <th style={{ textAlign: 'right' }}>{isEn ? 'Actions' : 'Ibikorwa'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {farmers.map((f) => (
                      <tr key={f.id}>
                        <td><span className="mcc-code-pill">{f.farmerCode || 'FAR'}</span></td>
                        <td className="mcc-td-bold">{f.name}</td>
                        <td>
                          <span className="mcc-badge mcc-badge-neutral">
                            {f.collectorName} ({f.collectorCode})
                          </span>
                        </td>
                        <td>{f.nationalId || '—'}</td>
                        <td>{f.phone || '—'}</td>
                        <td>
                          <div className="mcc-bank-cell">
                            <span className="mcc-bank-name">{f.bankName || 'BK'}</span>
                            <span className="mcc-account-no">{f.accountNumber || '—'}</span>
                          </div>
                        </td>
                        <td className="mcc-td-bold">{formatLiters(f.totalLiters)}</td>
                        <td className="mcc-td-bold" style={{ color: '#105a78' }}>
                          {formatRwf((Number(f.totalLiters) || 0) * 50)}
                        </td>
                        <td>
                          <span className={`mcc-badge ${f.status === 'active' ? 'mcc-badge-success' : 'mcc-badge-danger'}`}>
                            {f.status === 'active' ? (isEn ? 'Active' : 'Arakora') : (isEn ? 'Inactive' : 'Hagaritswe')}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="mcc-btn mcc-btn-xs mcc-btn-secondary"
                            onClick={() => openEditModal(f)}
                          >
                            {isEn ? 'Edit' : 'Hindura'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mcc-mobile-cards">
                {farmers.map((f) => (
                  <article key={`m-${f.id}`} className="mcc-mobile-card">
                    <div className="mcc-mobile-card-head">
                      <div>
                        <span className="mcc-code-pill">{f.farmerCode || 'FAR'}</span>
                        <h3 className="mcc-mobile-card-title">{f.name}</h3>
                        <span className="mcc-mobile-card-sub">{f.collectorName} ({f.collectorCode})</span>
                      </div>
                      <span className={`mcc-badge ${f.status === 'active' ? 'mcc-badge-success' : 'mcc-badge-danger'}`}>
                        {f.status === 'active' ? (isEn ? 'Active' : 'Arakora') : (isEn ? 'Inactive' : 'Hagaritswe')}
                      </span>
                    </div>
                    <dl className="mcc-mobile-card-dl">
                      <div><dt>{isEn ? 'Phone' : 'Telefoni'}</dt><dd>{f.phone || '—'}</dd></div>
                      <div><dt>{isEn ? 'National ID' : 'Indangamuntu'}</dt><dd>{f.nationalId || '—'}</dd></div>
                      <div><dt>{isEn ? 'Bank & Account' : 'Banki na Konti'}</dt><dd>{f.bankName || 'BK'} · {f.accountNumber || '—'}</dd></div>
                      <div><dt>{isEn ? 'Total Milk' : 'Amata (L)'}</dt><dd><strong>{formatLiters(f.totalLiters)}</strong></dd></div>
                      <div><dt>Ejoheza (50 RWF/L)</dt><dd style={{ color: '#105a78', fontWeight: 700 }}>{formatRwf((Number(f.totalLiters) || 0) * 50)}</dd></div>
                    </dl>
                    <div className="mcc-mobile-card-actions">
                      <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" onClick={() => openEditModal(f)}>
                        {isEn ? 'Edit Farmer' : 'Hindura Umworozi'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>

              {/* Pagination */}
              {totalCount > limit && (
                <div className="mcc-pagination-row">
                  <span>
                    {isEn ? `Showing ${(page - 1) * limit + 1} to ${Math.min(page * limit, totalCount)} of ${totalCount}` : `Herekanwe ${(page - 1) * limit + 1} kugeza ${Math.min(page * limit, totalCount)} kuri ${totalCount}`}
                  </span>
                  <div className="mcc-btn-group">
                    <button
                      type="button"
                      className="mcc-btn mcc-btn-xs mcc-btn-secondary"
                      disabled={page <= 1}
                      onClick={() => setPage(page - 1)}
                    >
                      {isEn ? 'Previous' : 'Ibanza'}
                    </button>
                    <button
                      type="button"
                      className="mcc-btn mcc-btn-xs mcc-btn-secondary"
                      disabled={page * limit >= totalCount}
                      onClick={() => setPage(page + 1)}
                    >
                      {isEn ? 'Next' : 'Ikurikira'}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Modal for Create/Edit */}
      {isModalOpen && (
        <div className="mcc-modal-backdrop" onClick={() => setIsModalOpen(false)}>
          <div className="mcc-modal" onClick={(e) => e.stopPropagation()}>
            <div className="mcc-modal-header">
              <h2>{editingFarmer ? (isEn ? 'Edit Farmer' : 'Hindura Umworozi') : (isEn ? 'Register Farmer under Collector' : 'Andika Umworozi munsi y\'Umucunda')}</h2>
              <button type="button" className="mcc-modal-close" onClick={() => setIsModalOpen(false)}>×</button>
            </div>
            <form onSubmit={handleSubmit} className="mcc-form">
              {formError && <div className="mcc-alert-danger">{formError}</div>}

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Assigned Collector *' : 'Umucunda Ashamikiyeho *'}</label>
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
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Farmer Code' : 'Kode y\'Umworozi'}</label>
                  <input
                    type="text"
                    className="mcc-input"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="FAR-001"
                  />
                </div>
              </div>

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Farmer Full Name *' : 'Amazina Yombi y\'Umworozi *'}</label>
                  <input
                    type="text"
                    className="mcc-input"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder={isEn ? 'Farmer full name' : 'Amazina yose y\'umworozi'}
                  />
                </div>
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'National ID Number' : 'Numero y\'Indangamuntu'}</label>
                  <input
                    type="text"
                    className="mcc-input"
                    value={formNationalId}
                    onChange={(e) => setFormNationalId(e.target.value)}
                    placeholder="119..."
                  />
                </div>
              </div>

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Telephone' : 'Numero ya Telefoni'}</label>
                  <input
                    type="text"
                    className="mcc-input"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="078..."
                  />
                </div>
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Bank Name' : 'Izina rya Banki'}</label>
                  <input
                    type="text"
                    className="mcc-input"
                    value={formBankName}
                    onChange={(e) => setFormBankName(e.target.value)}
                    placeholder="BK, BPR, Equity..."
                  />
                </div>
              </div>

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Bank Account Number' : 'Numero ya Konti'}</label>
                  <input
                    type="text"
                    className="mcc-input"
                    value={formAccountNumber}
                    onChange={(e) => setFormAccountNumber(e.target.value)}
                    placeholder="00045..."
                  />
                </div>
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Effective Date' : 'Itariki yatangira'}</label>
                  <input
                    type="date"
                    className="mcc-input"
                    value={formEffectiveDate}
                    onChange={(e) => setFormEffectiveDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Status' : 'Imiterere'}</label>
                  <select
                    className="mcc-select"
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as any)}
                  >
                    <option value="active">{isEn ? 'Active' : 'Arakora'}</option>
                    <option value="inactive">{isEn ? 'Inactive' : 'Hagaritswe'}</option>
                  </select>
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
                  {submitting ? (isEn ? 'Saving...' : 'Biri kubikwa...') : (isEn ? 'Save Farmer' : 'Bika Umworozi')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Import Modal */}
      <MCCBulkImportModal
        isOpen={isBulkImportOpen}
        onClose={() => setIsBulkImportOpen(false)}
        onSuccess={() => {
          setIsBulkImportOpen(false);
          loadData();
        }}
        entityType="farmers"
        collectors={collectors}
        defaultCollectorId={collectorFilter ? Number(collectorFilter) : null}
        lang={lang}
      />
    </div>
  );
}
