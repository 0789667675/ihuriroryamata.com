import React, { useState, useEffect } from 'react';
import { MCCCollector, formatRwf, formatLiters } from './mcc-types';
import MCCBulkImportModal from './mcc-bulk-import-modal';

interface MCCCollectorsProps {
  onNavigateTab: (tab: string) => void;
  lang: 'rw' | 'en';
  showReviewLink: boolean;
}

export default function MCCCollectors({ onNavigateTab, lang, showReviewLink }: MCCCollectorsProps) {
  const [collectors, setCollectors] = useState<MCCCollector[]>([]);
  const [collectorAccounts, setCollectorAccounts] = useState<Array<{ collector_user_id: number; collector_name: string; collector_phone?: string | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [editingCollector, setEditingCollector] = useState<MCCCollector | null>(null);

  // Form State
  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formNationalId, setFormNationalId] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formBankName, setFormBankName] = useState('BK');
  const [formAccountNumber, setFormAccountNumber] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formCustomPrice, setFormCustomPrice] = useState('');
  const [formCustomAdditionalRate, setFormCustomAdditionalRate] = useState('');
  const [formStatus, setFormStatus] = useState<'active' | 'inactive'>('active');
  const [formReviewAccountId, setFormReviewAccountId] = useState('');
  const [formError, setFormError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [reviewAccountError, setReviewAccountError] = useState('');
  const [reviewAccountsLoading, setReviewAccountsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const isEn = lang === 'en';

  const loadCollectors = async () => {
    try {
      setLoading(true);
      setLoadError('');
      const res = await fetch(`/api/mcc/collectors?search=${encodeURIComponent(search)}&status=${statusFilter}`, { credentials: 'include' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to load collectors.' : 'Ntibyakunze gushaka abacunda.'));
      }
      const data = await res.json();
      setCollectors(Array.isArray(data) ? data : []);
    } catch (err: any) {
      console.error('Failed to load collectors:', err);
      setLoadError(err?.message || (isEn ? 'Failed to load collectors.' : 'Ntibyakunze gushaka abacunda.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCollectors();
  }, [search, statusFilter]);

  useEffect(() => {
    if (!showReviewLink) return;
    const loadCollectorAccounts = async () => {
      setReviewAccountsLoading(true);
      try {
        const response = await fetch('/api/collector-assignments?sortDirection=asc', { credentials: 'include' });
        const body = await response.json();
        if (!response.ok) throw new Error(body.message || 'Failed to load assigned Collector accounts.');
        setCollectorAccounts(Array.isArray(body) ? body : []);
      } catch (error: any) {
        setReviewAccountError(error?.message || 'Failed to load assigned Collector accounts.');
      } finally {
        setReviewAccountsLoading(false);
      }
    };
    void loadCollectorAccounts();
  }, [showReviewLink]);

  const openCreateModal = () => {
    setEditingCollector(null);
    setFormName('');
    setFormCode(`COL-${String(Date.now()).slice(-4)}`);
    setFormNationalId('');
    setFormPhone('');
    setFormBankName('BK');
    setFormAccountNumber('');
    setFormLocation('');
    setFormCustomPrice('');
    setFormCustomAdditionalRate('');
    setFormStatus('active');
    setFormReviewAccountId('');
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditModal = (col: MCCCollector) => {
    setEditingCollector(col);
    setFormName(col.name);
    setFormCode(col.collectorCode);
    setFormNationalId(col.nationalId || '');
    setFormPhone(col.phone || '');
    setFormBankName(col.bankName || 'BK');
    setFormAccountNumber(col.accountNumber || '');
    setFormLocation(col.location || '');
    setFormCustomPrice(col.customPricePerLiter !== null ? String(col.customPricePerLiter) : '');
    setFormCustomAdditionalRate(col.customAdditionalRate !== null ? String(col.customAdditionalRate) : '');
    setFormStatus(col.status);
    setFormReviewAccountId(col.mccCollectorAccountUserId ? String(col.mccCollectorAccountUserId) : '');
    setFormError('');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      setFormError(isEn ? 'Collector name is required.' : "Izina ry'umucunda rirakenewe.");
      return;
    }
    try {
      setSubmitting(true);
      setFormError('');
      const payload = {
        name: formName.trim(),
        collectorCode: formCode.trim().toUpperCase(),
        nationalId: formNationalId.trim() || null,
        phone: formPhone.trim() || null,
        bankName: formBankName.trim() || null,
        accountNumber: formAccountNumber.trim() || null,
        location: formLocation.trim() || null,
        customPricePerLiter: formCustomPrice ? Number(formCustomPrice) : null,
        customAdditionalRate: formCustomAdditionalRate ? Number(formCustomAdditionalRate) : null,
        status: formStatus,
        ...(showReviewLink ? { mccCollectorAccountUserId: formReviewAccountId || null } : {}),
      };

      const url = editingCollector ? `/api/mcc/collectors/${editingCollector.id}` : `/api/mcc/collectors`;
      const method = editingCollector ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Failed to save collector.');
      }

      setIsModalOpen(false);
      loadCollectors();
    } catch (err: any) {
      setFormError(err.message || 'Error saving collector.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mcc-container">
      {/* Top Header Card */}
      <div className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge mcc-badge-primary">
              {isEn ? 'MCC COLLECTORS REGISTER' : 'URUTONDE RW\'ABACUNDA BO MURI MCC'}
            </div>
            <h1 className="mcc-card-title">{isEn ? 'Registered Collectors (Abacunda)' : 'Abacunda Banditse muri MCC'}</h1>
            <p className="mcc-card-subtitle">
              {isEn
                ? 'Independently manage collectors, payment details, custom rates and assigned farmers.'
                : 'Genzura abacunda bose bikorera muri iri kusanyirizo, konti zabo z\'ubwishyu n\'ibiciro bagenerwa.'}
            </p>
          </div>
          <div className="mcc-hero-actions">
            <button
              type="button"
              className="mcc-btn mcc-btn-secondary"
              onClick={() => setIsBulkImportOpen(true)}
            >
              {isEn ? '📥 Bulk Import (Excel, CSV)' : '📥 Injiza Benshi (Excel, CSV)'}
            </button>
            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              onClick={openCreateModal}
            >
              {isEn ? '+ Register New Collector' : '+ Andika Umucunda Mushya'}
            </button>
          </div>
        </div>

        {/* Toolbar */}
        <div className="mcc-toolbar-row">
          <div className="mcc-search-box">
            <span className="mcc-search-icon" aria-hidden="true">🔍</span>
            <input
              type="text"
              className="mcc-input"
              placeholder={isEn ? 'Search by name, code, phone...' : 'Shakisha ku izina, code, telefoni...'}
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
            <select
              className="mcc-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">{isEn ? 'All Statuses' : 'Imiterere Yose'}</option>
              <option value="active">{isEn ? 'Active Only' : 'Abagikorera gusa'}</option>
              <option value="inactive">{isEn ? 'Inactive' : 'Abahagaze'}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Collectors Table */}
      <div className="mcc-card">
        {loadError ? (
          <div className="mcc-alert-danger" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>{loadError}</span>
            <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" onClick={loadCollectors}>
              {isEn ? 'Retry' : 'Ongera ugerageze'}
            </button>
          </div>
        ) : loading ? (
          <div className="mcc-loading">{isEn ? 'Loading collectors...' : 'Turimo gushaka abacunda...'}</div>
        ) : collectors.length === 0 ? (
          <div className="mcc-empty-state">
            <p>{isEn ? 'No collectors found.' : 'Nta mucunda waba wabonetse.'}</p>
            <button type="button" className="mcc-btn mcc-btn-primary" onClick={openCreateModal}>
              {isEn ? 'Register First Collector' : 'Andika Umucunda wa Mbere'}
            </button>
          </div>
        ) : (
          <>
          <div className="mcc-table-wrapper mcc-desktop-only">
            <table className="mcc-table">
              <thead>
                <tr>
                  <th>{isEn ? 'Code' : 'Kode'}</th>
                  <th>{isEn ? 'Collector Name' : 'Izina ry\'Umucunda'}</th>
                  <th>{isEn ? 'National ID' : 'Indangamuntu'}</th>
                  <th>{isEn ? 'Phone' : 'Telefoni'}</th>
                  <th>{isEn ? 'Bank & Account' : 'Banki na Konti'}</th>
                  <th>{isEn ? 'Farmers' : 'Aborozi'}</th>
                  <th>{isEn ? 'Delivered Milk' : 'Amata yose (L)'}</th>
                  <th>Ejoheza (50 RWF/L)</th>
                  <th>{isEn ? 'Custom Rate' : 'Igiciro cyihariye'}</th>
                  <th>{isEn ? 'Status' : 'Imiterere'}</th>
                  <th style={{ textAlign: 'right' }}>{isEn ? 'Actions' : 'Ibikorwa'}</th>
                </tr>
              </thead>
              <tbody>
                {collectors.map((col) => (
                  <tr key={col.id}>
                    <td><span className="mcc-code-pill">{col.collectorCode}</span></td>
                    <td className="mcc-td-bold">{col.name}</td>
                    <td>{col.nationalId || '—'}</td>
                    <td>{col.phone || '—'}</td>
                    <td>
                      <div className="mcc-bank-cell">
                        <span className="mcc-bank-name">{col.bankName || 'BK'}</span>
                        <span className="mcc-account-no">{col.accountNumber || '—'}</span>
                      </div>
                    </td>
                    <td>
                      <span className="mcc-badge mcc-badge-neutral">{col.farmerCount || 0}</span>
                    </td>
                    <td className="mcc-td-bold">{formatLiters(col.totalLiters)}</td>
                    <td className="mcc-td-bold" style={{ color: '#105a78' }}>
                      {formatRwf((Number(col.totalLiters) || 0) * 50)}
                    </td>
                    <td>
                      {col.customPricePerLiter ? `${formatRwf(col.customPricePerLiter)}/L` : (isEn ? 'Standard' : 'Bisanzwe')}
                    </td>
                    <td>
                      <span className={`mcc-badge ${col.status === 'active' ? 'mcc-badge-success' : 'mcc-badge-danger'}`}>
                        {col.status === 'active' ? (isEn ? 'Active' : 'Arakora') : (isEn ? 'Inactive' : 'Hagaritswe')}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="mcc-btn mcc-btn-xs mcc-btn-secondary"
                        onClick={() => openEditModal(col)}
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
            {collectors.map((col) => (
              <article key={`m-${col.id}`} className="mcc-mobile-card">
                <div className="mcc-mobile-card-head">
                  <div>
                    <span className="mcc-code-pill">{col.collectorCode}</span>
                    <h3 className="mcc-mobile-card-title">{col.name}</h3>
                    <span className="mcc-mobile-card-sub">{col.location || '—'}</span>
                  </div>
                  <span className={`mcc-badge ${col.status === 'active' ? 'mcc-badge-success' : 'mcc-badge-danger'}`}>
                    {col.status === 'active' ? (isEn ? 'Active' : 'Arakora') : (isEn ? 'Inactive' : 'Hagaritswe')}
                  </span>
                </div>
                <dl className="mcc-mobile-card-dl">
                  <div><dt>{isEn ? 'Phone' : 'Telefoni'}</dt><dd>{col.phone || '—'}</dd></div>
                  <div><dt>{isEn ? 'Bank & Account' : 'Banki na Konti'}</dt><dd>{col.bankName || 'BK'} · {col.accountNumber || '—'}</dd></div>
                  <div><dt>{isEn ? 'Delivered Milk' : 'Amata yose'}</dt><dd><strong>{formatLiters(col.totalLiters)}</strong></dd></div>
                  <div><dt>Ejoheza (50 RWF/L)</dt><dd style={{ color: '#105a78', fontWeight: 700 }}>{formatRwf((Number(col.totalLiters) || 0) * 50)}</dd></div>
                  <div><dt>{isEn ? 'Rate' : 'Igiciro'}</dt><dd>{col.customPricePerLiter ? `${formatRwf(col.customPricePerLiter)}/L` : (isEn ? 'Standard' : 'Bisanzwe')}</dd></div>
                  <div><dt>{isEn ? 'Farmers' : 'Aborozi'}</dt><dd>{col.farmerCount || 0}</dd></div>
                </dl>
                <div className="mcc-mobile-card-actions">
                  <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" onClick={() => openEditModal(col)}>
                    {isEn ? 'Edit Collector' : 'Hindura Umucunda'}
                  </button>
                </div>
              </article>
            ))}
          </div>
          </>
        )}
      </div>

      {/* Modal for Create/Edit */}
      {isModalOpen && (
        <div className="mcc-modal-backdrop" onClick={() => setIsModalOpen(false)}>
          <div className="mcc-modal" onClick={(e) => e.stopPropagation()}>
            <div className="mcc-modal-header">
              <h2>{editingCollector ? (isEn ? 'Edit Collector' : 'Hindura Umucunda') : (isEn ? 'Register New Collector' : 'Andika Umucunda Mushya')}</h2>
              <button type="button" className="mcc-modal-close" onClick={() => setIsModalOpen(false)}>×</button>
            </div>
            <form onSubmit={handleSubmit} className="mcc-form">
              {formError && <div className="mcc-alert-danger">{formError}</div>}

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Full Name *' : 'Amazina Yombi *'}</label>
                  <input
                    type="text"
                    className="mcc-input"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder={isEn ? 'Collector full name' : 'Amazina yose y\'umucunda'}
                  />
                </div>
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Collector Code' : 'Kode y\'Umucunda'}</label>
                  <input
                    type="text"
                    className="mcc-input"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="COL-001"
                  />
                </div>
              </div>

              {showReviewLink ? <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Collector login for register review' : 'Konti y’umucunda izasuzuma ibaruramari'}</label>
                  <select
                    className="mcc-select"
                    value={formReviewAccountId}
                    onChange={(event) => setFormReviewAccountId(event.target.value)}
                  >
                    <option value="">{isEn ? 'Not linked' : 'Nta konti ihujwe'}</option>
                    {collectorAccounts.map((account) => (
                      <option key={account.collector_user_id} value={account.collector_user_id}>
                        {account.collector_name}{account.collector_phone ? ` · ${account.collector_phone}` : ''}
                      </option>
                    ))}
                    {formReviewAccountId && !collectorAccounts.some((account) => String(account.collector_user_id) === formReviewAccountId)
                      ? <option value={formReviewAccountId}>{isEn ? 'Existing link (no longer active)' : 'Konti yari ihujwe (ntigikora)'}</option>
                      : null}
                  </select>
                  <small>{isEn ? 'The login must already be actively assigned to this MCC.' : 'Iyo konti igomba kuba isanzwe ifitanye isano ikora na MCC.'}</small>
                  {!reviewAccountsLoading && collectorAccounts.length === 0 && !reviewAccountError ? (
                    <small role="status">{isEn ? 'No active Collector logins are assigned to this MCC yet.' : 'Nta konti y’Umucunda ikora irahuzwa na MCC.'}</small>
                  ) : null}
                  {reviewAccountError ? <small role="alert" className="mcc-alert-error">{reviewAccountError}</small> : null}
                </div>
              </div> : null}

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'National ID Number' : 'Numero y\'Indangamuntu'}</label>
                  <input
                    type="text"
                    className="mcc-input"
                    value={formNationalId}
                    onChange={(e) => setFormNationalId(e.target.value)}
                    placeholder="1199..."
                  />
                </div>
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
              </div>

              <div className="mcc-form-row">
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
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Bank Account Number' : 'Numero ya Konti ya Banki'}</label>
                  <input
                    type="text"
                    className="mcc-input"
                    value={formAccountNumber}
                    onChange={(e) => setFormAccountNumber(e.target.value)}
                    placeholder="00045..."
                  />
                </div>
              </div>

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Collection Location / Route' : 'Aho akusaniriza / Icyerekezo'}</label>
                  <input
                    type="text"
                    className="mcc-input"
                    value={formLocation}
                    onChange={(e) => setFormLocation(e.target.value)}
                    placeholder={isEn ? 'Location or route name' : 'Izina ry\'agace cyangwa icyerekezo'}
                  />
                </div>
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

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Custom Price (RWF/L) (Optional)' : 'Igiciro Cyihariye (RWF/L) (Ubishatse)'}</label>
                  <input
                    type="number"
                    className="mcc-input"
                    value={formCustomPrice}
                    onChange={(e) => setFormCustomPrice(e.target.value)}
                    placeholder="400"
                  />
                </div>
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Custom Bonus Rate (RWF/L)' : 'Bonus / Umugabane Wihariye (RWF/L)'}</label>
                  <input
                    type="number"
                    className="mcc-input"
                    value={formCustomAdditionalRate}
                    onChange={(e) => setFormCustomAdditionalRate(e.target.value)}
                    placeholder="0"
                  />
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
                  {submitting ? (isEn ? 'Saving...' : 'Biri kubikwa...') : (isEn ? 'Save Collector' : 'Bika Umucunda')}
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
          loadCollectors();
        }}
        entityType="collectors"
        lang={lang}
      />
    </div>
  );
}
