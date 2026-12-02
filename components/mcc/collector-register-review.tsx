'use client';

import React, { useEffect, useState } from 'react';

type ReviewEntry = {
  mccFarmerId: number;
  farmerCode?: string | null;
  farmerName: string;
  milkQuantity: number;
  grossAmount: number;
  igipande: number;
  avance: number;
  ibindi: number;
  ejoheza: number;
  netPayable: number;
  remarks?: string | null;
};

type ReviewRegister = {
  id: number;
  mccCollectorId: number;
  collectorName: string;
  collectorCode: string;
  periodType: 'first-half' | 'second-half';
  year: number;
  month: number;
  startDate: string;
  endDate: string;
  status: 'Submitted' | 'CollectorConfirmed' | 'Finalized';
  version: number;
  submittedAt?: string | null;
  submittedByName?: string | null;
  collectorConfirmedAt?: string | null;
  collectorConfirmedByName?: string | null;
  finalizedAt?: string | null;
  finalizedByName?: string | null;
  history?: Array<{ action: string; actorId: number; actorName?: string | null; registerVersion: string | number; createdAt: string }>;
  entries: ReviewEntry[];
};

export default function CollectorRegisterReview({ lang }: { lang: 'rw' | 'en' }) {
  const isEn = lang === 'en';
  const [registers, setRegisters] = useState<ReviewRegister[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingRegisterId, setSavingRegisterId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadRegisters = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/collector/farmer-period-register', { credentials: 'include', cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Failed to load assigned registers.');
      setRegisters(Array.isArray(body) ? body : []);
    } catch (reason: any) {
      setError(reason.message || 'Failed to load assigned registers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRegisters();
  }, []);

  const confirmRegister = async (register: ReviewRegister) => {
    setSavingRegisterId(register.id);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/collector/farmer-period-register/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ registerId: register.id, expectedVersion: register.version }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Failed to confirm register.');
      setNotice(isEn ? 'Register confirmed. The MCC Manager can now finalize it.' : 'Ibaruramari ryemejwe. Umuyobozi wa MCC ashobora kurirangiza.');
      await loadRegisters();
    } catch (reason: any) {
      setError(reason.message || 'Failed to confirm register.');
    } finally {
      setSavingRegisterId(null);
    }
  };

  return (
    <div className="mcc-container">
      <section className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge mcc-badge-primary">{isEn ? 'ASSIGNED REGISTER REVIEW' : 'ISUZUMA RY’IBARURAMARI WAGENEWE'}</div>
            <h1 className="mcc-card-title">{isEn ? 'MCC Farmer Register Review' : 'Isuzuma ry’Ibaruramari ry’Aborozi rya MCC'}</h1>
            <p className="mcc-card-subtitle">
              {isEn
                ? 'Review submitted 15-day totals for the MCC grouping explicitly assigned to your Collector account.'
                : 'Suzuma ibiteranyo by’iminsi 15 byoherejwe ku itsinda rya MCC rihujwe na konti yawe y’Umucunda.'}
            </p>
          </div>
          <button type="button" className="mcc-btn mcc-btn-secondary" onClick={() => void loadRegisters()}>
            {isEn ? 'Refresh' : 'Ongera ufungure'}
          </button>
        </div>
        {error ? <div className="mcc-alert-error" role="alert">{error}</div> : null}
        {notice ? <div className="mcc-alert-success" role="status">{notice}</div> : null}
        {loading ? <div className="mcc-loading">{isEn ? 'Loading assigned registers...' : 'Turimo gushaka ibaruramari wagenewe...'}</div> : null}
        {!loading && registers.length === 0 ? (
          <div className="mcc-empty-state">
            <p>{isEn ? 'No submitted farmer registers are assigned to your account.' : 'Nta baruramari ry’aborozi ryoherejwe kuri konti yawe.'}</p>
          </div>
        ) : null}
        {!loading ? registers.map((register) => (
          <article className="mcc-card" key={register.id}>
            <div className="mcc-card-header-row">
              <div>
                <h2 className="mcc-card-title">{register.collectorName} · {register.collectorCode}</h2>
                <p className="mcc-card-subtitle">
                  {register.periodType === 'first-half' ? '1–15' : '16–end'} · {register.startDate} – {register.endDate}
                </p>
              </div>
              <span className="mcc-badge mcc-badge-neutral">{register.status} · v{register.version}</span>
            </div>
            <div className="mcc-alert-info">
              {isEn ? 'Submitted by' : 'Byoherejwe na'}: {register.submittedByName || '—'} · {register.submittedAt ? new Date(register.submittedAt).toLocaleString() : '—'}
              {register.collectorConfirmedAt ? <span> · {isEn ? 'Confirmed by' : 'Byemejwe na'}: {register.collectorConfirmedByName || '—'} · {new Date(register.collectorConfirmedAt).toLocaleString()}</span> : null}
              {register.finalizedAt ? <span> · {isEn ? 'Manager finalized' : 'Umuyobozi yarangije'}: {register.finalizedByName || '—'} · {new Date(register.finalizedAt).toLocaleString()}</span> : null}
            </div>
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
                <thead>
                  <tr>
                    <th>{isEn ? 'Farmer' : 'Umworozi'}</th>
                    <th>{isEn ? 'Period litres' : 'Litiro z’igihe'}</th>
                    <th>{isEn ? 'Gross' : 'Amafaranga yose'}</th>
                    <th>Igipande</th>
                    <th>Avance</th>
                    <th>Ibindi</th>
                    <th>Ejoheza</th>
                    <th>{isEn ? 'Net payable' : 'Ayishyurwa'}</th>
                    <th>{isEn ? 'Notes' : 'Ibisobanuro'}</th>
                  </tr>
                </thead>
                <tbody>
                  {register.entries.map((entry) => (
                    <tr key={entry.mccFarmerId}>
                      <td><strong>{entry.farmerName}</strong><br /><small>{entry.farmerCode || '—'}</small></td>
                      <td>{Number(entry.milkQuantity || 0).toLocaleString()}</td>
                      <td>{Number(entry.grossAmount || 0).toLocaleString()} RWF</td>
                      <td>{Number(entry.igipande || 0).toLocaleString()}</td>
                      <td>{Number(entry.avance || 0).toLocaleString()}</td>
                      <td>{Number(entry.ibindi || 0).toLocaleString()}</td>
                      <td>{Number(entry.ejoheza || 0).toLocaleString()} RWF</td>
                      <td><strong>{Number(entry.netPayable || 0).toLocaleString()} RWF</strong></td>
                      <td>{entry.remarks || '—'}</td>
                    </tr>
                  ))}
                  {register.entries.length === 0 ? <tr><td colSpan={9}>{isEn ? 'No farmer entries.' : 'Nta makuru y’aborozi.'}</td></tr> : null}
                </tbody>
              </table>
            </div>
            {register.status === 'Submitted' ? (
              <div className="mcc-hero-actions">
                <button
                  type="button"
                  className="mcc-btn mcc-btn-primary"
                  disabled={savingRegisterId === register.id}
                  onClick={() => void confirmRegister(register)}
                >
                  {savingRegisterId === register.id ? '...' : (isEn ? 'Confirm register' : 'Emeza ibaruramari')}
                </button>
              </div>
            ) : null}
          </article>
        )) : null}
      </section>
    </div>
  );
}
