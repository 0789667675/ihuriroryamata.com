'use client';

import React, { useEffect, useState } from 'react';

type PeriodEntry = {
  mccFarmerId: number;
  farmerCode?: string | null;
  farmerName: string;
  nationalId?: string | null;
  phone?: string | null;
  bankName?: string | null;
  accountNumber?: string | null;
  milkQuantity: number;
  milkPrice: number;
  grossAmount: number;
  adjustments: number;
  igipande: number;
  avance: number;
  ibindi: number;
  ejoheza: number;
  netPayable: number;
  paymentMethod?: string | null;
  paymentReference?: string | null;
  remarks?: string | null;
  eligibilityStatus?: string;
};

type Register = {
  id: number | null;
  status: string;
  version: number;
  year: number;
  month: number;
  startDate: string;
  endDate: string;
  periodType: 'first-half' | 'second-half';
  collector?: { id: number; name: string; collectorCode?: string };
  entries: PeriodEntry[];
  submittedAt?: string | null;
  submittedByName?: string | null;
  collectorConfirmedAt?: string | null;
  collectorConfirmedByName?: string | null;
  managerConfirmedAt?: string | null;
  finalizedByName?: string | null;
  history?: Array<{ action: string; actorId: number; actorName?: string | null; registerVersion: string | number; createdAt: string }>;
};

export default function MCCPeriodicRegister({ lang }: { lang: 'rw' | 'en' }) {
  const isEn = lang === 'en';
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [periodType, setPeriodType] = useState<'first-half' | 'second-half'>('first-half');
  const [collectors, setCollectors] = useState<Array<{ id: number; name: string; collectorCode?: string }>>([]);
  const [collectorId, setCollectorId] = useState('');
  const [register, setRegister] = useState<Register | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadManager = async () => {
    if (!collectorId) {
      setRegister(null);
      setDirty(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/mcc/farmer-period-register?collectorId=${collectorId}&periodType=${periodType}&year=${year}&month=${month}`, { credentials: 'include' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Failed to load register.');
      setRegister(body);
      setDirty(false);
    } catch (reason: any) {
      setError(reason.message);
    } finally {
      setLoading(false);
    }
  };

  const loadCollectors = async () => {
    try {
      const response = await fetch('/api/mcc/collectors', { credentials: 'include' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Failed to load collectors.');
      setCollectors(Array.isArray(body) ? body : []);
    } catch (reason: any) {
      setError(reason.message || 'Failed to load collectors.');
    }
  };

  useEffect(() => {
    void loadCollectors();
  }, []);

  useEffect(() => {
    void loadManager();
  }, [year, month, periodType, collectorId]);

  const updateEntry = (index: number, field: keyof PeriodEntry, value: string) => {
    setRegister((current) => {
      if (!current) return current;
      const entries = current.entries.map((entry, entryIndex) => entryIndex === index ? { ...entry, [field]: value } : entry);
      setDirty(true);
      return { ...current, entries };
    });
  };

  const saveRegister = async () => {
    if (!register) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/mcc/farmer-period-register', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          collectorId,
          periodType,
          year,
          month,
          expectedVersion: register.version,
          entries: register.entries,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Failed to save register.');
      setRegister(body);
      setDirty(false);
      setNotice(isEn ? 'Draft saved.' : 'Ibaruramari ryabitswe.');
    } catch (reason: any) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };

  const submitRegister = async () => {
    if (!register?.id || dirty) {
      setError(isEn ? 'Save the latest changes before submitting.' : 'Bika impinduka ziheruka mbere yo kohereza.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/mcc/farmer-period-register/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ registerId: register.id, expectedVersion: register.version }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Action failed.');
      setNotice(isEn ? 'Register submitted for MCC review.' : 'Ibaruramari ryoherejwe muri MCC ngo risuzumwe.');
      await loadManager();
    } catch (reason: any) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };

  const finalizeRegister = async () => {
    if (!register?.id || dirty) {
      setError(isEn ? 'Save the latest changes before finalizing.' : 'Bika impinduka ziheruka mbere yo kurangiza.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/mcc/farmer-period-register/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ registerId: register.id, expectedVersion: register.version }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Action failed.');
      setNotice(isEn ? 'Register finalized.' : 'Ibaruramari ryarangiye.');
      await loadManager();
    } catch (reason: any) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };

  const reviewRegister = async () => {
    if (!register?.id || dirty) {
      setError(isEn ? 'Save the latest changes before reviewing.' : 'Bika impinduka ziheruka mbere yo gusuzuma.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/mcc/farmer-period-register/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ registerId: register.id, expectedVersion: register.version }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Review failed.');
      setNotice(isEn ? 'MCC review completed. The Manager can now finalize the register.' : 'Isuzuma rya MCC ryarangiye. Umuyobozi ashobora kurangiza ibaruramari.');
      await loadManager();
    } catch (reason: any) {
      setError(reason.message || 'Failed to review register.');
    } finally {
      setSaving(false);
    }
  };

  const reopenRegister = async () => {
    if (!register?.id || dirty) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/mcc/farmer-period-register/reopen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ registerId: register.id, expectedVersion: register.version }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Action failed.');
      setNotice(isEn ? 'Review approval invalidated. The register is editable again.' : 'Icyemezo cyo gusuzuma cyakuweho. Ibaruramari rishobora kongera guhindurwa.');
      await loadManager();
    } catch (reason: any) {
      setError(reason.message || 'Failed to reopen register.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mcc-container">
      <div className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge mcc-badge-primary">{isEn ? 'MODE B WORKFLOW' : 'UBURYO B - MODE B'}</div>
            <h1 className="mcc-card-title">{isEn ? 'Farmer Periodic Accounting / Ibaruramari ry’Aborozi' : 'Ibaruramari ry’Aborozi - Farmer Periodic Accounting'}</h1>
            <p className="mcc-card-subtitle">
              {isEn ? 'Enter completed 15-day farmer totals, save the draft, then finalize in the MCC.' : 'Injiza igiteranyo cy’iminsi 15, ubike igishushanyo, urangize muri MCC.'}
            </p>
          </div>
        </div>

        {error ? <div className="mcc-alert-error" role="alert">{error}</div> : null}
        {notice ? <div className="mcc-alert-success" role="status">{notice}</div> : null}

        <div className="mcc-toolbar-row">
            <label className="mcc-label">{isEn ? 'Collector' : 'Umucunda'}
              <select value={collectorId} onChange={(event) => setCollectorId(event.target.value)}>
                <option value="">—</option>
                {collectors.map((collector) => <option key={collector.id} value={collector.id}>{collector.collectorCode ? `${collector.collectorCode} · ` : ''}{collector.name}</option>)}
              </select>
            </label>
            <label className="mcc-label">{isEn ? 'Year' : 'Umwaka'}<input type="number" min="2000" max="2100" value={year} onChange={(event) => setYear(Number(event.target.value))} /></label>
            <label className="mcc-label">{isEn ? 'Month' : 'Ukwezi'}<input type="number" min="1" max="12" value={month} onChange={(event) => setMonth(Number(event.target.value))} /></label>
            <label className="mcc-label">{isEn ? 'Period' : 'Igihe'}
              <select value={periodType} onChange={(event) => setPeriodType(event.target.value as 'first-half' | 'second-half')}>
                <option value="first-half">1–15</option>
                <option value="second-half">16–end</option>
              </select>
            </label>
        </div>

        {loading ? <div className="mcc-loading">{isEn ? 'Loading...' : 'Gutegereza...'}</div> : null}

        {register ? (
          <>
            <div className="mcc-alert-info">
              <strong>{register.status}</strong>
              <span> · v{register.version} · {register.startDate} – {register.endDate}</span>
            </div>
            {register.submittedAt || register.collectorConfirmedAt || register.managerConfirmedAt ? (
              <div className="mcc-alert-info" aria-label={isEn ? 'Register confirmation history' : 'Amateka yo kwemeza ibaruramari'}>
                {register.submittedAt ? <span>{isEn ? 'Submitted' : 'Byoherejwe'}: {register.submittedByName || '—'} · {new Date(register.submittedAt).toLocaleString()}</span> : null}
                {register.collectorConfirmedAt ? <span> · {isEn ? 'MCC review completed by' : 'Isuzuma rya MCC ryakozwe na'}: {register.collectorConfirmedByName || '—'} · {new Date(register.collectorConfirmedAt).toLocaleString()}</span> : null}
                {register.managerConfirmedAt ? <span> · {isEn ? 'Manager finalized' : 'Umuyobozi yarangije'}: {register.finalizedByName || '—'} · {new Date(register.managerConfirmedAt).toLocaleString()}</span> : null}
              </div>
            ) : null}
            {register.history?.length ? (
              <details className="mcc-alert-info">
                <summary>{isEn ? 'Register history' : 'Amateka y’ibaruramari'}</summary>
                <ol>
                  {register.history.map((event, index) => (
                    <li key={`${event.action}-${event.registerVersion}-${index}`}>
                      {event.action.replace(/_/g, ' ')} · v{event.registerVersion} · {event.actorName || `#${event.actorId}`} · {new Date(event.createdAt).toLocaleString()}
                    </li>
                  ))}
                </ol>
              </details>
            ) : null}
            <div className="mcc-table-wrap">
              <table className="mcc-table">
                <thead><tr><th>{isEn ? 'Farmer / payment details' : 'Umworozi / amakuru y’ubwishyu'}</th><th>{isEn ? 'Period litres' : 'Litiro z’igihe'}</th><th>{isEn ? 'Gross' : 'Mbisi'}</th><th>Igipande</th><th>Avance</th><th>Ibindi</th><th>Ejoheza</th><th>{isEn ? 'Net payable' : 'Ayishyurwa'}</th><th>{isEn ? 'Notes' : 'Ibisobanuro'}</th></tr></thead>
                <tbody>
                  {register.entries.map((entry, index) => (
                    <tr key={entry.mccFarmerId}>
                      <td><strong>{entry.farmerName}</strong><br /><small>{entry.farmerCode || '—'} · {entry.bankName || (isEn ? 'Owner line' : 'Konti y’umworozi')} · {entry.accountNumber || '—'}</small></td>
                      <td><input type="number" min="0" step="0.01" value={entry.milkQuantity} disabled={register.status !== 'Draft'} onChange={(event) => updateEntry(index, 'milkQuantity', event.target.value)} /></td>
                      <td>{Number(entry.grossAmount || 0).toLocaleString()} RWF</td>
                      <td><input type="number" min="0" step="0.01" value={entry.igipande} disabled={register.status !== 'Draft'} onChange={(event) => updateEntry(index, 'igipande', event.target.value)} /></td>
                      <td><input type="number" min="0" step="0.01" value={entry.avance} disabled={register.status !== 'Draft'} onChange={(event) => updateEntry(index, 'avance', event.target.value)} /></td>
                      <td><input type="number" min="0" step="0.01" value={entry.ibindi} disabled={register.status !== 'Draft'} onChange={(event) => updateEntry(index, 'ibindi', event.target.value)} /></td>
                      <td>{Number(entry.ejoheza || 0).toLocaleString()} RWF</td>
                      <td><strong>{Number(entry.netPayable || 0).toLocaleString()} RWF</strong></td>
                      <td><input type="text" value={entry.remarks || ''} disabled={register.status !== 'Draft'} onChange={(event) => updateEntry(index, 'remarks', event.target.value)} /></td>
                    </tr>
                  ))}
                  {register.entries.length === 0 ? <tr><td colSpan={9}>{isEn ? 'No farmers were assigned to this Collector for this period.' : 'Nta bororozi bashamikiye kuri uyu mucunda muri iki gihe.'}</td></tr> : null}
                </tbody>
              </table>
            </div>

            <div className="mcc-hero-actions">
                {register.status === 'Draft' ? <button className="mcc-btn mcc-btn-secondary" type="button" disabled={saving} onClick={() => void saveRegister()}>{saving ? '...' : (isEn ? 'Save draft' : 'Bika igishushanyo')}</button> : null}
                {register.status === 'Draft' && register.id ? <button className="mcc-btn mcc-btn-primary" type="button" disabled={saving || dirty} onClick={() => void submitRegister()}>{isEn ? 'Submit for MCC review' : 'Ohereza muri MCC ngo isuzumwe'}</button> : null}
                {register.status === 'Submitted' ? <button className="mcc-btn mcc-btn-primary" type="button" disabled={saving || dirty} onClick={() => void reviewRegister()}>{isEn ? 'Review register' : 'Suzuma ibaruramari'}</button> : null}
                {['Submitted', 'CollectorConfirmed'].includes(register.status) ? <button className="mcc-btn mcc-btn-secondary" type="button" disabled={saving || dirty} onClick={() => void reopenRegister()}>{isEn ? 'Withdraw review and edit' : 'Hagarika isuzuma uhindure'}</button> : null}
                {register.status === 'CollectorConfirmed' ? <button className="mcc-btn mcc-btn-primary" type="button" disabled={saving || dirty} onClick={() => void finalizeRegister()}>{isEn ? 'Manager final confirmation' : 'Umuyobozi yemeze burundu'}</button> : null}
                {register.id ? (
                  <>
                    <a className="mcc-btn mcc-btn-secondary" aria-disabled={dirty} href={dirty ? undefined : `/api/mcc/pdf?documentType=farmer_period_register&collectorId=${collectorId}&periodType=${periodType}&year=${year}&month=${month}`}>
                      {isEn ? 'Download PDF' : 'Kuramo PDF'}
                    </a>
                    <a className="mcc-btn mcc-btn-secondary" aria-disabled={dirty} href={dirty ? undefined : `/api/mcc/excel?documentType=farmer_period_register&collectorId=${collectorId}&periodType=${periodType}&year=${year}&month=${month}`}>
                      {isEn ? 'Download Excel' : 'Kuramo Excel'}
                    </a>
                  </>
                ) : null}
                {dirty ? <span role="status">{isEn ? 'Unsaved changes — save to recalculate and export.' : 'Hari impinduka zitabitswe — bika kugira ngo ubare kandi wohereze hanze.'}</span> : null}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
