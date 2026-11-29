import React, { useState, useEffect } from 'react';
import { MCCFinancial, MCCCollector, MCCFarmer, MCCOrgSettings, formatRwf } from './mcc-types';

interface MCCFinancialsProps {
  settings: MCCOrgSettings | null;
  onNavigateTab: (tab: string) => void;
  lang: 'rw' | 'en';
}

export default function MCCFinancials({ settings, onNavigateTab, lang }: MCCFinancialsProps) {
  const [financials, setFinancials] = useState<MCCFinancial[]>([]);
  const [collectors, setCollectors] = useState<MCCCollector[]>([]);
  const [farmers, setFarmers] = useState<MCCFarmer[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [collectorFilter, setCollectorFilter] = useState('');

  // Modal State
  const todayStr = new Date().toISOString().slice(0, 10);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formCollectorId, setFormCollectorId] = useState('');
  const [formFarmerId, setFormFarmerId] = useState('');
  const [formDate, setFormDate] = useState(todayStr);
  const [formPeriodStart, setFormPeriodStart] = useState(todayStr);
  const [formPeriodEnd, setFormPeriodEnd] = useState(todayStr);
  const [formCategory, setFormCategory] = useState('Veti');
  const [formAmount, setFormAmount] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const isEn = lang === 'en';
  const isModeB = settings?.farmerAccountingEnabled || settings?.accountingMode === 'MODE_B';
  const categories = settings?.deductionCategories || ['Veti', 'Ibyatsi/Feed', 'Advance', 'Umugabane', 'Mituelle', 'Other'];

  const loadData = async () => {
    try {
      setLoading(true);
      setLoadError('');
      const cRes = await fetch(`/api/mcc/collectors`, { credentials: 'include' });
      if (cRes.ok) {
        const cData = await cRes.json();
        setCollectors(Array.isArray(cData) ? cData : []);
      }

      if (isModeB) {
        const fRes = await fetch(`/api/mcc/farmers?limit=1000`, { credentials: 'include' });
        if (fRes.ok) {
          const fData = await fRes.json();
          setFarmers(fData.data || []);
        }
      }

      let url = `/api/mcc/financials?category=${categoryFilter}`;
      if (collectorFilter) url += `&collectorId=${collectorFilter}`;
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to load financial records.' : 'Ntibyakunze gushaka ibyakuweho.'));
      }
      const data = await res.json();
      setFinancials(Array.isArray(data) ? data : []);
    } catch (err: any) {
      console.error('Failed to load financials:', err);
      setLoadError(err?.message || (isEn ? 'Failed to load financial records.' : 'Ntibyakunze gushaka ibyakuweho.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [categoryFilter, collectorFilter]);

  const openCreateModal = () => {
    setFormCollectorId(collectors[0]?.id ? String(collectors[0].id) : '');
    setFormFarmerId('');
    setFormDate(todayStr);
    setFormPeriodStart(todayStr);
    setFormPeriodEnd(todayStr);
    setFormCategory(categories[0] || 'Veti');
    setFormAmount('');
    setFormNotes('');
    setFormError('');
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formCollectorId) {
      setFormError(isEn ? 'Please select a collector.' : 'Hitamo umucunda.');
      return;
    }
    const amt = Number(formAmount || 0);
    if (amt <= 0) {
      setFormError(isEn ? 'Amount must be greater than 0.' : 'Amafaranga agomba kurenga zero.');
      return;
    }

    try {
      setSubmitting(true);
      setFormError('');
      const payload = {
        mccCollectorId: Number(formCollectorId),
        mccFarmerId: formFarmerId ? Number(formFarmerId) : null,
        recordDate: formDate,
        periodStart: formPeriodStart,
        periodEnd: formPeriodEnd,
        category: formCategory,
        amount: amt,
        notes: formNotes || null,
      };

      const res = await fetch(`/api/mcc/financials`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'include',
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || 'Failed to save financial adjustment.');
      }

      setIsModalOpen(false);
      loadData();
    } catch (err: any) {
      setFormError(err.message || 'Error saving financial adjustment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      setDeleting(true);
      setLoadError('');
      const res = await fetch(`/api/mcc/financials/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to delete adjustment.' : 'Ntibyakunze gusiba iki giciro.'));
      }
      setConfirmDeleteId(null);
      loadData();
    } catch (err: any) {
      console.error('Failed to delete financial record:', err);
      setLoadError(err?.message || (isEn ? 'Failed to delete adjustment.' : 'Ntibyakunze gusiba iki giciro.'));
    } finally {
      setDeleting(false);
    }
  };

  const totalDeductions = financials.reduce((s, f) => s + Number(f.amount || 0), 0);

  const eligibleModalFarmers = formCollectorId
    ? farmers.filter((f) => Number(f.mccCollectorId) === Number(formCollectorId))
    : farmers;

  return (
    <div className="mcc-container">
      {/* Top Card */}
      <div className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge mcc-badge-primary">
              {isEn ? 'FINANCIAL RECORDS & DEDUCTIONS' : 'IBARURAMARI N\'IBYAKUWEHO'}
            </div>
            <h1 className="mcc-card-title">{isEn ? 'Financial Adjustments & Deductions' : 'Ibaruramari n\'Ibyakuweho'}</h1>
            <p className="mcc-card-subtitle">
              {isEn
                ? 'Manage input credits, veterinary fees, advances, cooperative shares, and equipment deductions.'
                : 'Cunga inguzanyo z\'ibiryo by\'amatungo, imiti y\'amatungo (veti), advance, n\'imigabane ya koperative.'}
            </p>
          </div>
          <div className="mcc-hero-actions">
            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              onClick={openCreateModal}
            >
              {isEn ? '+ Add Financial Adjustment' : '+ Ongeraho Ibaruramari'}
            </button>
          </div>
        </div>

        <div className="mcc-alert-info" style={{ marginTop: '0.75rem', marginBottom: '0.5rem' }}>
          <strong>Ejoheza (50 RWF/L):</strong>{' '}
          {isEn
            ? 'Permanent statutory Ejoheza deduction (50 RWF per liter) is computed automatically from valid milk deliveries in Payroll and Reports. You do not need to manually enter Ejoheza here.'
            : 'Umusanzu uhoraho wa Ejoheza (50 RWF kuri buri litiro) ubarwa mu buryo bwikora muri Payroll no muri Raporo hakurikijwe amata meza yakiriwe. Ntabwo bisaba kuyandika hano intoki.'}
        </div>

        {/* Toolbar */}
        <div className="mcc-toolbar-row">
          <div className="mcc-filter-group">
            <label className="mcc-label" style={{ marginBottom: 0 }}>{isEn ? 'Category:' : 'Icyiciro:'}</label>
            <select
              className="mcc-select"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="all">{isEn ? 'All Categories' : 'Ibyiciro Byose'}</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div className="mcc-filter-group">
            <label className="mcc-label" style={{ marginBottom: 0 }}>{isEn ? 'Collector:' : 'Umucunda:'}</label>
            <select
              className="mcc-select"
              value={collectorFilter}
              onChange={(e) => setCollectorFilter(e.target.value)}
            >
              <option value="">{isEn ? 'All Collectors' : 'Abacunda Bose'}</option>
              {collectors.map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.collectorCode})</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="mcc-grid mcc-grid-3">
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'TOTAL ADJUSTMENTS COUNT' : 'IBIKORWA BYOSE'}</div>
          <div className="mcc-stat-value">{financials.length}</div>
        </div>
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'TOTAL DEDUCTED AMOUNT' : 'AYAKUWEHO YOSE'}</div>
          <div className="mcc-stat-value mcc-text-warning">{formatRwf(totalDeductions)}</div>
        </div>
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'ACTIVE CATEGORIES' : 'IBYICIRO BIRIMO'}</div>
          <div className="mcc-stat-value">{categories.length}</div>
        </div>
      </div>

      {/* Financials Table */}
      <div className="mcc-card">
        {loadError ? (
          <div className="mcc-alert-danger" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <span>{loadError}</span>
            <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" onClick={loadData}>
              {isEn ? 'Retry' : 'Ongera ugerageze'}
            </button>
          </div>
        ) : null}
        {loading ? (
          <div className="mcc-loading">{isEn ? 'Loading financial records...' : 'Turimo gushaka ibyakuweho...'}</div>
        ) : financials.length === 0 ? (
          <div className="mcc-empty-state">
            <p>{isEn ? 'No financial deductions found.' : 'Nta byakuweho byanditse biraboneka.'}</p>
            <button type="button" className="mcc-btn mcc-btn-primary" onClick={openCreateModal}>
              {isEn ? 'Add First Adjustment' : 'Ongeraho Icyakuweho cya Mbere'}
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
                  {isModeB && <th>{isEn ? 'Farmer' : 'Umworozi'}</th>}
                  <th>{isEn ? 'Category' : 'Icyiciro'}</th>
                  <th>{isEn ? 'Period' : 'Igihe cy\'Ibaruramari'}</th>
                  <th>{isEn ? 'Amount (RWF)' : 'Amafaranga (RWF)'}</th>
                  <th>{isEn ? 'Notes' : 'Ibisobanuro'}</th>
                  <th style={{ textAlign: 'right' }}>{isEn ? 'Actions' : 'Ibikorwa'}</th>
                </tr>
              </thead>
              <tbody>
                {financials.map((f, idx) => (
                  <tr key={f.id}>
                    <td>{idx + 1}</td>
                    <td>{f.recordDate}</td>
                    <td className="mcc-td-bold">{f.collectorName} ({f.collectorCode})</td>
                    {isModeB && <td>{f.farmerName || '—'}</td>}
                    <td><span className="mcc-badge mcc-badge-warning">{f.category}</span></td>
                    <td>{f.periodStart} → {f.periodEnd}</td>
                    <td className="mcc-td-bold mcc-text-warning">{formatRwf(f.amount)}</td>
                    <td>{f.notes || '—'}</td>
                    <td style={{ textAlign: 'right' }}>
                      {confirmDeleteId === f.id ? (
                        <div className="mcc-btn-group" style={{ justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="mcc-btn mcc-btn-xs mcc-btn-danger"
                            disabled={deleting}
                            onClick={() => handleDelete(f.id)}
                          >
                            {deleting ? '...' : (isEn ? 'Confirm' : 'Emeza')}
                          </button>
                          <button
                            type="button"
                            className="mcc-btn mcc-btn-xs mcc-btn-secondary"
                            disabled={deleting}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            {isEn ? 'Cancel' : 'Oya'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="mcc-btn mcc-btn-xs mcc-btn-danger"
                          onClick={() => setConfirmDeleteId(f.id)}
                        >
                          {isEn ? 'Delete' : 'Siba'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mcc-mobile-cards">
            {financials.map((f) => (
              <article key={`m-${f.id}`} className="mcc-mobile-card">
                <div className="mcc-mobile-card-head">
                  <div>
                    <span className="mcc-badge mcc-badge-warning">{f.category}</span>
                    <h3 className="mcc-mobile-card-title">{f.collectorName} ({f.collectorCode})</h3>
                    {isModeB && f.farmerName ? <span className="mcc-mobile-card-sub">{f.farmerName}</span> : null}
                  </div>
                  <strong className="mcc-text-warning">{formatRwf(f.amount)}</strong>
                </div>
                <dl className="mcc-mobile-card-dl">
                  <div><dt>{isEn ? 'Date' : 'Itariki'}</dt><dd>{f.recordDate}</dd></div>
                  <div><dt>{isEn ? 'Period' : 'Igihe'}</dt><dd>{f.periodStart} → {f.periodEnd}</dd></div>
                  {f.notes ? <div className="mcc-mobile-dl-full"><dt>{isEn ? 'Notes' : 'Ibisobanuro'}</dt><dd>{f.notes}</dd></div> : null}
                </dl>
                <div className="mcc-mobile-card-actions">
                  {confirmDeleteId === f.id ? (
                    <>
                      <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-danger" disabled={deleting} onClick={() => handleDelete(f.id)}>
                        {isEn ? 'Confirm Delete' : 'Emeza Gusiba'}
                      </button>
                      <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" disabled={deleting} onClick={() => setConfirmDeleteId(null)}>
                        {isEn ? 'Cancel' : 'Hagarika'}
                      </button>
                    </>
                  ) : (
                    <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-danger" onClick={() => setConfirmDeleteId(f.id)}>
                      {isEn ? 'Delete' : 'Siba'}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
          </>
        )}
      </div>

      {/* Modal: Add Adjustment */}
      {isModalOpen && (
        <div className="mcc-modal-backdrop" onClick={() => setIsModalOpen(false)}>
          <div className="mcc-modal" onClick={(e) => e.stopPropagation()}>
            <div className="mcc-modal-header">
              <h2>{isEn ? 'Add Financial Adjustment' : 'Ongeraho Ibaruramari / Icyakuweho'}</h2>
              <button type="button" className="mcc-modal-close" onClick={() => setIsModalOpen(false)}>×</button>
            </div>
            <form onSubmit={handleSubmit} className="mcc-form">
              {formError && <div className="mcc-alert-danger">{formError}</div>}

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Collector *' : 'Umucunda *'}</label>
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
                {isModeB && (
                  <div className="mcc-form-field">
                    <label className="mcc-label">{isEn ? 'Farmer (Optional)' : 'Umworozi (Bihari)'}</label>
                    <select
                      className="mcc-select"
                      value={formFarmerId}
                      onChange={(e) => setFormFarmerId(e.target.value)}
                    >
                      <option value="">{isEn ? '-- None / Direct Collector --' : '-- Ku mucunda ubwe --'}</option>
                      {eligibleModalFarmers.map((f) => (
                        <option key={f.id} value={f.id}>{f.name} ({f.farmerCode})</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="mcc-form-row">
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Deduction Category *' : 'Icyiciro cy\'Icyakuweho *'}</label>
                  <select
                    className="mcc-select"
                    required
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                  >
                    {categories.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="mcc-form-field">
                  <label className="mcc-label">{isEn ? 'Amount (RWF) *' : 'Amafaranga (RWF) *'}</label>
                  <input
                    type="number"
                    className="mcc-input"
                    required
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    placeholder="5000"
                  />
                </div>
              </div>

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
                  <label className="mcc-label">{isEn ? 'Accounting Period Range' : 'Igihe cy\'Ibaruramari'}</label>
                  <div className="mcc-date-range-inputs">
                    <input
                      type="date"
                      className="mcc-input"
                      value={formPeriodStart}
                      onChange={(e) => setFormPeriodStart(e.target.value)}
                    />
                    <span className="mcc-range-sep">→</span>
                    <input
                      type="date"
                      className="mcc-input"
                      value={formPeriodEnd}
                      onChange={(e) => setFormPeriodEnd(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="mcc-form-field">
                <label className="mcc-label">{isEn ? 'Notes / Justification' : 'Ibisobanuro / Impamvu'}</label>
                <input
                  type="text"
                  className="mcc-input"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder={isEn ? 'e.g. 2 bags of cattle feed' : 'Urugero: Imifuka 2 y\'ibiryo by\'inka'}
                />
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
                  {submitting ? (isEn ? 'Saving...' : 'Biri kubikwa...') : (isEn ? 'Save Adjustment' : 'Bika Icyakuweho')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
