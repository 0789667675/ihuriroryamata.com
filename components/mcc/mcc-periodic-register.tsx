'use client';

import React, { useEffect, useRef, useState } from 'react';
import { calculateFarmerPeriodAmounts } from '@/lib/utils/mcc-farmer-period-accounting.js';
import { createRequestEpoch } from '@/lib/utils/request-epoch.js';
import { loadFarmerPeriodRegister } from '@/lib/utils/mcc-farmer-period-register-loader.js';

type PeriodEntry = {
  mccFarmerId: number;
  farmerCode?: string | null;
  farmerName: string;
  nationalId?: string | null;
  phone?: string | null;
  bankName?: string | null;
  accountNumber?: string | null;
  milkQuantity: number | null;
  milkPrice: number;
  transportRatePerLiter: number;
  transportAmount: number;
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
  collector?: {
    id: number;
    name: string;
    collectorCode?: string;
    customAdditionalRate?: number | null;
  };
  configuration?: {
    milkPrice: number | null;
    transportRatePerLiter: number | null;
    savedForPeriod: boolean;
  };
  entries: PeriodEntry[];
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
  const [collectorsLoading, setCollectorsLoading] = useState(true);
  const [collectorId, setCollectorId] = useState('');
  const [register, setRegister] = useState<Register | null>(null);
  const [registerKey, setRegisterKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingKey, setLoadingKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [farmerSearch, setFarmerSearch] = useState('');
  const [configPrice, setConfigPrice] = useState('');
  const [configTransportRate, setConfigTransportRate] = useState('');
  const [configSaving, setConfigSaving] = useState(false);
  const requestEpoch = useRef(createRequestEpoch());
  const requestController = useRef<AbortController | null>(null);
  const selectionKey = `${collectorId}:${periodType}:${year}:${month}`;
  const selectionKeyRef = useRef(selectionKey);
  selectionKeyRef.current = selectionKey;
  const visibleRegister = registerKey === selectionKey ? register : null;
  const visibleLoading = Boolean(collectorId) && (loadingKey !== selectionKey || loading);

  const loadManager = async () => {
    const requestId = requestEpoch.current.next();
    const requestKey = selectionKey;
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    const isCurrent = () => (
      requestEpoch.current.isCurrent(requestId)
      && selectionKeyRef.current === requestKey
      && !controller.signal.aborted
    );
    setRegister(null);
    setRegisterKey('');
    setDirty(false);
    setError('');
    setNotice('');
    setSaving(false);
    setLoadingKey(requestKey);
    if (!collectorId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const body = await loadFarmerPeriodRegister({
        url: `/api/mcc/farmer-period-register?collectorId=${collectorId}&periodType=${periodType}&year=${year}&month=${month}`,
        signal: controller.signal,
        isCurrent,
      });
      if (!body || !isCurrent()) return;
      setRegister(body);
      setRegisterKey(requestKey);
      setFarmerSearch('');
      setConfigPrice(body.configuration?.milkPrice != null ? String(body.configuration.milkPrice) : '');
      setConfigTransportRate(body.configuration?.transportRatePerLiter != null ? String(body.configuration.transportRatePerLiter) : '');
      setDirty(false);
    } catch (reason: any) {
      if (!isCurrent() || reason.name === 'AbortError') return;
      setRegister(null);
      setRegisterKey('');
      setDirty(false);
      setError(reason.message || 'Failed to load register.');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  const loadCollectors = async () => {
    try {
      const response = await fetch('/api/mcc/collectors', { credentials: 'include' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Failed to load collectors.');
      if (!Array.isArray(body)) throw new Error('The collector list response was invalid.');
      setCollectors(body);
    } catch (reason: any) {
      setError(reason.message || 'Failed to load collectors.');
    } finally {
      setCollectorsLoading(false);
    }
  };

  useEffect(() => {
    void loadCollectors();
  }, []);

  useEffect(() => {
    void loadManager();
    return () => {
      requestController.current?.abort();
      requestEpoch.current.invalidate();
    };
  }, [year, month, periodType, collectorId]);

  const updateEntry = (index: number, field: keyof PeriodEntry, value: string) => {
    setRegister((current) => {
      if (!current || registerKey !== selectionKey) return current;
      const entries = current.entries.map((entry, entryIndex) => {
        if (entryIndex !== index) return entry;
        if (field === 'milkQuantity') {
          return { ...entry, milkQuantity: value === '' ? null : Number(value) };
        }
        if (['igipande', 'avance', 'ibindi'].includes(field)) {
          return { ...entry, [field]: value === '' ? 0 : Number(value) };
        }
        return { ...entry, [field]: value };
      });
      setDirty(true);
      return { ...current, entries };
    });
  };

  const saveCollectorConfiguration = async () => {
    const requestKey = selectionKey;
    const milkPrice = Number(configPrice);
    const transportRatePerLiter = Number(configTransportRate);
    if (!Number.isFinite(milkPrice) || milkPrice <= 0) {
      setError(isEn ? 'Enter a valid milk purchase price greater than zero.' : 'Shyiramo igiciro cy’amata kizwi kirenze zeru.');
      return;
    }
    if (!Number.isFinite(transportRatePerLiter) || transportRatePerLiter < 0) {
      setError(isEn ? 'Enter a valid transport charge rate per litre (0 is allowed).' : 'Shyiramo amafaranga y’itwara kuri litiro (0 yemewe).');
      return;
    }
    setConfigSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/mcc/farmer-period-register/configuration', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          collectorId,
          periodType,
          year,
          month,
          milkPrice,
          transportRatePerLiter,
          expectedVersion: visibleRegister?.version ?? null,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Failed to save Collector configuration.');
      if (selectionKeyRef.current !== requestKey) return;
      setRegister(body);
      setRegisterKey(requestKey);
      setDirty(false);
      setConfigPrice(String(body.configuration?.milkPrice ?? ''));
      setConfigTransportRate(String(body.configuration?.transportRatePerLiter ?? ''));
      setNotice(isEn ? 'Period configuration saved.' : 'Igenamiterere ry’igihe ryabitswe.');
    } catch (reason: any) {
      if (selectionKeyRef.current !== requestKey) return;
      setError(reason.message || 'Failed to save Collector configuration.');
    } finally {
      if (selectionKeyRef.current === requestKey) setConfigSaving(false);
    }
  };

  const saveRegister = async () => {
    if (!visibleRegister) return;
    if (!periodConfigurationReady) {
      setError(isEn
        ? 'Save a valid milk price and transport rate for this period before saving quantities.'
        : 'Bika igiciro cy’amata n’itwara kuri iki gihe mbere yo kubika litiro.');
      return;
    }
    const requestKey = selectionKey;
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
          expectedVersion: visibleRegister.version,
          entries: visibleRegister.entries,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Failed to save register.');
      if (selectionKeyRef.current !== requestKey) return;
      setRegister(body);
      setRegisterKey(requestKey);
      setDirty(false);
      setNotice(isEn ? 'Draft saved.' : 'Ibaruramari ryabitswe.');
    } catch (reason: any) {
      if (selectionKeyRef.current !== requestKey) return;
      setError(reason.message);
    } finally {
      if (selectionKeyRef.current === requestKey) setSaving(false);
    }
  };

  const finalizeRegister = async () => {
    if (!visibleRegister?.id || dirty) {
      setError(isEn ? 'Save the latest changes before finalizing.' : 'Bika impinduka ziheruka mbere yo kurangiza.');
      return;
    }
    const requestKey = selectionKey;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/mcc/farmer-period-register/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ registerId: visibleRegister.id, expectedVersion: visibleRegister.version }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Action failed.');
      if (selectionKeyRef.current !== requestKey) return;
      setNotice(isEn ? 'Register finalized.' : 'Ibaruramari ryarangiye.');
      await loadManager();
    } catch (reason: any) {
      if (selectionKeyRef.current !== requestKey) return;
      setError(reason.message);
    } finally {
      if (selectionKeyRef.current === requestKey) setSaving(false);
    }
  };

  const recordCollectorSignature = async () => {
    if (!visibleRegister?.id || dirty) {
      setError(isEn ? 'Save the latest changes before recording the Collector signature.' : 'Bika impinduka ziheruka mbere yo kwandika ko umucunda yashyizeho umukono.');
      return;
    }
    const requestKey = selectionKey;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/mcc/farmer-period-register/signature', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ registerId: visibleRegister.id, expectedVersion: visibleRegister.version }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Failed to record the Collector signature.');
      if (selectionKeyRef.current !== requestKey) return;
      setNotice(isEn ? 'Collector physical signature recorded. The Manager can now finalize this version.' : 'Umukono w’umucunda wanditswe. Umuyobozi ashobora kurangiza iki gihe.');
      await loadManager();
    } catch (reason: any) {
      if (selectionKeyRef.current !== requestKey) return;
      setError(reason.message || 'Failed to record the Collector signature.');
    } finally {
      if (selectionKeyRef.current === requestKey) setSaving(false);
    }
  };

  const displayedEntries = visibleRegister
    ? visibleRegister.entries.map((entry) => ({
        entry,
        amounts: visibleRegister.status === 'Finalized'
          ? {
              grossAmount: Number(entry.grossAmount || 0),
              transportAmount: Number(entry.transportAmount || 0),
              ejoheza: Number(entry.ejoheza || 0),
              netPayable: Number(entry.netPayable || 0),
            }
          : calculateFarmerPeriodAmounts(entry),
      }))
    : [];
  const periodConfigurationReady = Boolean(
    visibleRegister?.configuration?.savedForPeriod
    && visibleRegister.configuration.milkPrice != null
    && visibleRegister.configuration.transportRatePerLiter != null
  );
  const normalizedSearch = farmerSearch.trim().toLocaleLowerCase();
  const filteredDisplayedEntries = normalizedSearch
    ? displayedEntries.filter(({ entry }) => (
        String(entry.farmerName || '').toLocaleLowerCase().includes(normalizedSearch)
        || String(entry.farmerCode || '').toLocaleLowerCase().includes(normalizedSearch)
        || String(entry.nationalId || '').toLocaleLowerCase().includes(normalizedSearch)
      ))
    : displayedEntries;
  const round2 = (value: number) => Number(value.toFixed(2));
  const formatRwf = (value: number) => Number(value || 0).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  const rawPeriodTotals = displayedEntries.reduce((totals, { entry, amounts }) => ({
    liters: totals.liters + Number(entry.milkQuantity || 0),
    gross: totals.gross + amounts.grossAmount,
    transport: totals.transport + Number(amounts.transportAmount || 0),
    igipande: totals.igipande + Number(entry.igipande || 0),
    avance: totals.avance + Number(entry.avance || 0),
    ibindi: totals.ibindi + Number(entry.ibindi || 0),
    ejoheza: totals.ejoheza + amounts.ejoheza,
    net: totals.net + amounts.netPayable,
  }), { liters: 0, gross: 0, transport: 0, igipande: 0, avance: 0, ibindi: 0, ejoheza: 0, net: 0 });
  const periodTotals = {
    liters: round2(rawPeriodTotals.liters),
    gross: round2(rawPeriodTotals.gross),
    transport: round2(rawPeriodTotals.transport),
    igipande: round2(rawPeriodTotals.igipande),
    avance: round2(rawPeriodTotals.avance),
    ibindi: round2(rawPeriodTotals.ibindi),
    ejoheza: round2(rawPeriodTotals.ejoheza),
    net: round2(rawPeriodTotals.net),
  };
  const signatureRecordedForVersion = Boolean(visibleRegister?.history?.some((event) => (
    event.action === 'collector_physical_signature_recorded'
    && Number(event.registerVersion) === Number(visibleRegister.version)
  )));
  const collectorSignatureCurrent = periodConfigurationReady && !dirty
    && Boolean(visibleRegister?.status === 'Draft' && signatureRecordedForVersion);

  return (
    <div className="mcc-container mcc-periodic-register">
      <div className="mcc-card mcc-periodic-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge-row">
              <span className="mcc-badge mcc-badge-primary">{isEn ? 'MODE B WORKFLOW' : 'UBURYO B - MODE B'}</span>
            </div>
            <h1 className="mcc-card-title">{isEn ? 'Farmer Periodic Accounting / Ibaruramari ry’Aborozi' : 'Ibaruramari ry’Aborozi - Farmer Periodic Accounting'}</h1>
            <p className="mcc-card-subtitle">
              {isEn ? 'Enter completed 15-day farmer totals, save the draft, have the Collector sign physically, then finalize in the MCC.' : 'Injiza igiteranyo cy’iminsi 15, ubike igishushanyo, umucunda agishyireho umukono, urangize muri MCC.'}
            </p>
          </div>
        </div>

        {error ? <div className="mcc-alert-error" role="alert">{error}</div> : null}
        {notice ? <div className="mcc-alert-success" role="status">{notice}</div> : null}

        <div className="mcc-periodic-selectors">
            <label className="mcc-label">{isEn ? 'Collector' : 'Umucunda'}
              <select className="mcc-select" value={collectorId} onChange={(event) => setCollectorId(event.target.value)}>
                <option value="">—</option>
                {collectors.map((collector) => <option key={collector.id} value={collector.id}>{collector.collectorCode ? `${collector.collectorCode} · ` : ''}{collector.name}</option>)}
              </select>
            </label>
            <label className="mcc-label">{isEn ? 'Year' : 'Umwaka'}<input className="mcc-input" type="number" min="2000" max="2100" value={year} onChange={(event) => setYear(Number(event.target.value))} /></label>
            <label className="mcc-label">{isEn ? 'Month' : 'Ukwezi'}<input className="mcc-input" type="number" min="1" max="12" value={month} onChange={(event) => setMonth(Number(event.target.value))} /></label>
            <label className="mcc-label">{isEn ? 'Period' : 'Igihe'}
              <select className="mcc-select" value={periodType} onChange={(event) => setPeriodType(event.target.value as 'first-half' | 'second-half')}>
                <option value="first-half">1–15</option>
                <option value="second-half">16–end</option>
              </select>
            </label>
        </div>

        {visibleLoading ? <div className="mcc-loading" role="status">{isEn ? 'Loading...' : 'Gutegereza...'}</div> : null}
        {!collectorId && !visibleLoading && !error ? (
          <div className="mcc-periodic-empty" role="status">
            {collectorsLoading
              ? (isEn ? 'Loading Collectors...' : 'Gutegereza abacunda...')
              : collectors.length
                ? (isEn ? 'Select a Collector and period to view the farmer register.' : 'Hitamo umucunda n’igihe kugira ngo urebe ibaruramari ry’aborozi.')
                : (isEn ? 'No Collectors are available for this MCC.' : 'Nta bacunda bahari muri iyi MCC.')}
          </div>
        ) : null}

        {visibleRegister ? (
          <>
            <div className="mcc-periodic-status">
              <strong>{visibleRegister.status}</strong>
              <span> · v{visibleRegister.version} · {visibleRegister.startDate} – {visibleRegister.endDate}</span>
            </div>
            {visibleRegister.configuration?.savedForPeriod ? (
              <div className="mcc-periodic-config-summary">
                <h2>{isEn ? 'Saved period configuration' : 'Igenamiterere ryabitswe kuri iki gihe'}</h2>
                <dl>
                  <div>
                    <dt>{isEn ? 'Milk price' : 'Igiciro cy’amata'}</dt>
                    <dd>{formatRwf(Number(visibleRegister.configuration.milkPrice))} RWF/L</dd>
                  </div>
                  <div>
                    <dt>{isEn ? 'Transport rate' : 'Amafaranga yo gutwara'}</dt>
                    <dd>{formatRwf(Number(visibleRegister.configuration.transportRatePerLiter))} RWF/L</dd>
                  </div>
                  <div className="mcc-periodic-bonus">
                    <dt>{isEn
                      ? 'Collector bonus (separate from farmer deductions and transport)'
                      : 'Bonus y’umucunda (itandukanye n’ibikurwa ku mworozi n’itwara)'}</dt>
                    <dd>{visibleRegister.collector?.customAdditionalRate != null
                      ? `${formatRwf(Number(visibleRegister.collector.customAdditionalRate))} RWF/L`
                      : '—'}</dd>
                  </div>
                </dl>
              </div>
            ) : null}
            {visibleRegister.status === 'Draft' ? (
              <div className={`mcc-periodic-config-form ${visibleRegister.configuration?.milkPrice == null || visibleRegister.configuration?.transportRatePerLiter == null
                ? 'is-invalid'
                : ''}`} role={visibleRegister.configuration?.milkPrice == null || visibleRegister.configuration?.transportRatePerLiter == null ? 'alert' : undefined}>
                <strong>{visibleRegister.configuration?.savedForPeriod
                  ? (isEn ? 'Change period configuration' : 'Hindura igenamiterere ry’igihe')
                  : (isEn ? 'Confirm configuration for this period' : 'Emeza igenamiterere ry’iki gihe')}</strong>
                {!visibleRegister.configuration?.savedForPeriod ? (
                  <div>{isEn
                    ? 'Review and save the selected Collector’s values for this period before entering quantities. Older periods must use their own confirmed values.'
                    : 'Suzuma ubike ibiciro by’uyu mucunda kuri iki gihe mbere yo kwinjiza litiro.'}</div>
                ) : null}
                {visibleRegister.configuration?.milkPrice == null ? (
                  <div>{isEn ? 'Missing: milk purchase price (RWF/L).' : 'Ntihari igiciro cy’amata (RWF/L).'}</div>
                ) : null}
                {visibleRegister.configuration?.transportRatePerLiter == null ? (
                  <div>{isEn ? 'Missing: transport charge rate (RWF/L).' : 'Ntihari amafaranga yo gutwara (RWF/L).'}</div>
                ) : null}
                <div className="mcc-periodic-config-fields">
                  <label className="mcc-label">{isEn ? 'Milk purchase price (RWF/L)' : 'Igiciro cy’amata (RWF/L)'}
                    <input className="mcc-input" type="number" min="0.01" step="0.01" value={configPrice} onChange={(event) => setConfigPrice(event.target.value)} />
                  </label>
                  <label className="mcc-label">{isEn ? 'Transport charge rate (RWF/L)' : 'Amafaranga yo gutwara (RWF/L)'}
                    <input className="mcc-input" type="number" min="0" step="0.01" value={configTransportRate} onChange={(event) => setConfigTransportRate(event.target.value)} />
                  </label>
                  <button type="button" className="mcc-btn mcc-btn-primary" disabled={configSaving || saving} onClick={() => void saveCollectorConfiguration()}>
                    {configSaving
                      ? (isEn ? 'Saving...' : 'Birabikwa...')
                      : (isEn ? 'Save period configuration' : 'Bika igenamiterere ry’igihe')}
                  </button>
                </div>
              </div>
            ) : null}
            {visibleRegister.managerConfirmedAt ? (
              <div className="mcc-periodic-status" aria-label={isEn ? 'Register confirmation history' : 'Amateka yo kwemeza ibaruramari'}>
                <span>{isEn ? 'Manager finalized' : 'Umuyobozi yarangije'}: {visibleRegister.finalizedByName || '—'} · {new Date(visibleRegister.managerConfirmedAt).toLocaleString()}</span>
              </div>
            ) : null}
            {visibleRegister.history?.length ? (
              <details className="mcc-alert-info">
                <summary>{isEn ? 'Register history' : 'Amateka y’ibaruramari'}</summary>
                <ol>
                  {visibleRegister.history.map((event, index) => (
                    <li key={`${event.action}-${event.registerVersion}-${index}`}>
                      {event.action.replace(/_/g, ' ')} · v{event.registerVersion} · {event.actorName || `#${event.actorId}`} · {new Date(event.createdAt).toLocaleString()}
                    </li>
                  ))}
                </ol>
              </details>
            ) : null}
            <div className="mcc-periodic-search-row">
              <label className="mcc-label">
                {isEn ? 'Search farmers' : 'Shakisha umworozi'}
                <input
                  className="mcc-input"
                  type="search"
                  value={farmerSearch}
                  onChange={(event) => setFarmerSearch(event.target.value)}
                  placeholder={isEn ? 'Name or registration/ID number' : 'Izina cyangwa nimero y’irondakoko'}
                />
              </label>
              {normalizedSearch ? <span role="status">{filteredDisplayedEntries.length} {isEn ? 'result(s)' : 'igisubizo'}</span> : null}
            </div>
            <div className="mcc-periodic-table-wrap">
              <table className="mcc-table mcc-periodic-table">
                <thead><tr><th>{isEn ? 'Farmer / payment details' : 'Umworozi / amakuru y’ubwishyu'}</th><th>{isEn ? 'Period litres' : 'Litiro z’igihe'}</th><th>{isEn ? 'Gross' : 'Mbisi'}</th><th>{isEn ? 'Transport charge' : 'Amafaranga y’itwara'}</th><th>Igipande</th><th>Avance</th><th>Ibindi</th><th>Ejoheza</th><th>{isEn ? 'Net payable' : 'Ayishyurwa'}</th><th>{isEn ? 'Notes' : 'Ibisobanuro'}</th></tr></thead>
                <tbody>
                  {filteredDisplayedEntries.map(({ entry, amounts }) => {
                    const index = visibleRegister.entries.findIndex((row) => row.mccFarmerId === entry.mccFarmerId);
                    return (
                    <tr key={entry.mccFarmerId}>
                      <td data-label={isEn ? 'Farmer / payment details' : 'Umworozi / amakuru y’ubwishyu'} className="mcc-periodic-farmer">
                        <strong>{entry.farmerName}</strong>
                        <small>{entry.farmerCode || '—'} · {entry.nationalId || '—'} · {entry.phone || '—'} · {entry.bankName || (isEn ? 'Owner line' : 'Konti y’umworozi')} · {entry.accountNumber || '—'}</small>
                      </td>
                      <td data-label={isEn ? 'Period litres' : 'Litiro z’igihe'}><input aria-label={`${isEn ? 'Period litres' : 'Litiro z’igihe'} — ${entry.farmerName}`} type="number" min="0" step="0.01" value={entry.milkQuantity ?? ''} disabled={visibleRegister.status !== 'Draft' || !periodConfigurationReady} onChange={(event) => updateEntry(index, 'milkQuantity', event.target.value)} /></td>
                      <td data-label={isEn ? 'Gross' : 'Mbisi'}>{formatRwf(amounts.grossAmount)} RWF</td>
                      <td data-label={isEn ? 'Transport charge' : 'Amafaranga y’itwara'}>{formatRwf(amounts.transportAmount)} RWF</td>
                      <td data-label="Igipande"><input aria-label={`Igipande — ${entry.farmerName}`} type="number" min="0" step="0.01" value={entry.igipande} disabled={visibleRegister.status !== 'Draft' || !periodConfigurationReady} onChange={(event) => updateEntry(index, 'igipande', event.target.value)} /></td>
                      <td data-label="Avance"><input aria-label={`Avance — ${entry.farmerName}`} type="number" min="0" step="0.01" value={entry.avance} disabled={visibleRegister.status !== 'Draft' || !periodConfigurationReady} onChange={(event) => updateEntry(index, 'avance', event.target.value)} /></td>
                      <td data-label="Ibindi"><input aria-label={`Ibindi — ${entry.farmerName}`} type="number" min="0" step="0.01" value={entry.ibindi} disabled={visibleRegister.status !== 'Draft' || !periodConfigurationReady} onChange={(event) => updateEntry(index, 'ibindi', event.target.value)} /></td>
                      <td data-label="Ejoheza">{formatRwf(amounts.ejoheza)} RWF</td>
                      <td data-label={isEn ? 'Net payable' : 'Ayishyurwa'} className="mcc-periodic-net"><strong>{formatRwf(amounts.netPayable)} RWF</strong></td>
                      <td data-label={isEn ? 'Notes' : 'Ibisobanuro'}><input aria-label={`${isEn ? 'Notes' : 'Ibisobanuro'} — ${entry.farmerName}`} type="text" value={entry.remarks || ''} disabled={visibleRegister.status !== 'Draft' || !periodConfigurationReady} onChange={(event) => updateEntry(index, 'remarks', event.target.value)} /></td>
                    </tr>
                    );
                  })}
                  {normalizedSearch && filteredDisplayedEntries.length === 0 ? <tr className="mcc-periodic-empty-row"><td colSpan={10}>{isEn ? 'No farmers match your search.' : 'Nta mworozi uhuye n’icyo washakishije.'}</td></tr> : null}
                  {!normalizedSearch && visibleRegister.entries.length === 0 ? <tr className="mcc-periodic-empty-row"><td colSpan={10}>{isEn ? 'No farmers were assigned to this Collector for this period.' : 'Nta bororozi bashamikiye kuri uyu mucunda muri iki gihe.'}</td></tr> : null}
                  {visibleRegister.entries.length > 0 ? (
                    <tr className="mcc-periodic-total-row">
                      <td data-label={isEn ? 'Total' : 'Igiteranyo'} className="mcc-periodic-total-label">{isEn ? 'TOTAL' : 'IGITERANYO'}</td>
                      <td data-label={isEn ? 'Period litres' : 'Litiro z’igihe'}>{periodTotals.liters.toLocaleString()}</td>
                      <td data-label={isEn ? 'Gross' : 'Mbisi'}>{formatRwf(periodTotals.gross)} RWF</td>
                      <td data-label={isEn ? 'Transport charge' : 'Amafaranga y’itwara'}>{formatRwf(periodTotals.transport)} RWF</td>
                      <td data-label="Igipande">{formatRwf(periodTotals.igipande)} RWF</td>
                      <td data-label="Avance">{formatRwf(periodTotals.avance)} RWF</td>
                      <td data-label="Ibindi">{formatRwf(periodTotals.ibindi)} RWF</td>
                      <td data-label="Ejoheza">{formatRwf(periodTotals.ejoheza)} RWF</td>
                      <td data-label={isEn ? 'Net payable' : 'Ayishyurwa'} className="mcc-periodic-net">{formatRwf(periodTotals.net)} RWF</td>
                      <td data-label={isEn ? 'Notes' : 'Ibisobanuro'}>—</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            <div className="mcc-periodic-actions">
              <div className="mcc-periodic-action-group">
                {visibleRegister.status === 'Draft' ? <button className="mcc-btn mcc-btn-secondary" type="button" disabled={saving || !periodConfigurationReady} onClick={() => void saveRegister()}>{saving ? (isEn ? 'Saving...' : 'Birabikwa...') : (isEn ? 'Save draft' : 'Bika igishushanyo')}</button> : null}
                {visibleRegister.status === 'Draft' && visibleRegister.id && !collectorSignatureCurrent ? <button className="mcc-btn mcc-btn-secondary" type="button" disabled={saving || dirty || !periodConfigurationReady} onClick={() => void recordCollectorSignature()}>{saving ? (isEn ? 'Saving...' : 'Birabikwa...') : (isEn ? 'Record Collector physical signature' : 'Andika umukono w’umucunda')}</button> : null}
                {collectorSignatureCurrent ? <button className="mcc-btn mcc-btn-primary" type="button" disabled={saving} onClick={() => void finalizeRegister()}>{saving ? (isEn ? 'Saving...' : 'Birabikwa...') : (isEn ? 'Manager final confirmation' : 'Umuyobozi yemeze burundu')}</button> : null}
              </div>
              <div className="mcc-periodic-action-group">
                {visibleRegister.id ? (
                  <>
                    <a className="mcc-btn mcc-btn-secondary" aria-disabled={dirty} href={dirty ? undefined : `/api/mcc/pdf?documentType=farmer_period_register&collectorId=${collectorId}&periodType=${periodType}&year=${year}&month=${month}`}>
                      {isEn ? 'Download PDF' : 'Kuramo PDF'}
                    </a>
                    <a className="mcc-btn mcc-btn-secondary" aria-disabled={dirty} href={dirty ? undefined : `/api/mcc/excel?documentType=farmer_period_register&collectorId=${collectorId}&periodType=${periodType}&year=${year}&month=${month}`}>
                      {isEn ? 'Download Excel' : 'Kuramo Excel'}
                    </a>
                  </>
                ) : null}
              </div>
              <div className="mcc-periodic-action-messages">
                {dirty && signatureRecordedForVersion ? <span role="status">{isEn ? 'Save changes and record the Collector signature again before finalizing.' : 'Bika impinduka wongere wandike umukono w’umucunda mbere yo kurangiza.'}</span> : null}
                {dirty ? <span role="status">{isEn ? 'Unsaved changes — save to recalculate and export.' : 'Hari impinduka zitabitswe — bika kugira ngo ubare kandi wohereze hanze.'}</span> : null}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
