import React, { useState, useEffect } from 'react';
import { MCCOrgSettings, formatRwf, formatLiters } from './mcc-types';

interface MCCDashboardProps {
  settings: MCCOrgSettings | null;
  onNavigateTab: (tab: string) => void;
  lang: 'rw' | 'en';
}

export default function MCCDashboard({ settings, onNavigateTab, lang }: MCCDashboardProps) {
  const [loading, setLoading] = useState(true);
  const [now] = useState(new Date());
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [periodType, setPeriodType] = useState<'first-half' | 'second-half'>('first-half');
  const [summary, setSummary] = useState<any>(null);
  const [recentMilk, setRecentMilk] = useState<any[]>([]);
  const [loadError, setLoadError] = useState('');

  const isEn = lang === 'en';

  const loadData = async () => {
    try {
      setLoading(true);
      setLoadError('');
      const res = await fetch(`/api/mcc/ukwezi?year=${year}&month=${month}&periodType=${periodType}`, { credentials: 'include' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || (isEn ? 'Failed to load MCC summary.' : 'Ntibyakunze gushaka incamake ya MCC.'));
      }
      const data = await res.json();
      setSummary(data);
      const milkRes = await fetch(`/api/mcc/milk`, { credentials: 'include' });
      if (milkRes.ok) {
        const milkData = await milkRes.json();
        setRecentMilk(Array.isArray(milkData) ? milkData.filter((r: any) => !r.mccFarmerId).slice(0, 8) : []);
      }
    } catch (err: any) {
      console.error('Failed to load MCC dashboard data:', err);
      setLoadError(err?.message || (isEn ? 'Failed to load MCC summary.' : 'Ntibyakunze gushaka incamake ya MCC.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [year, month, periodType]);

  const isModeA = settings?.accountingMode === 'MODE_A' && !settings?.farmerAccountingEnabled;

  return (
    <div className="mcc-container">
      {/* Header / Org Identity Banner */}
      <div className="mcc-card mcc-hero-card">
        <div className="mcc-hero-header">
          <div>
            <div className="mcc-badge-row">
              <span className="mcc-badge mcc-badge-primary">
                {isEn ? 'MCC ORGANIZATION' : "IKIGO CY'IKUSANYIRIZO (MCC)"}
              </span>
              <span className={`mcc-badge ${isModeA ? 'mcc-badge-mode-a' : 'mcc-badge-mode-b'}`}>
                {isModeA
                  ? (isEn ? 'Collector-Only Accounting' : 'Ibaruramari ry\'Abacunda Gusa')
                  : (isEn ? 'Collector and Farmer Accounting' : 'Ibaruramari ry\'Abacunda n\'Aborozi')}
              </span>
            </div>
            <h1 className="mcc-hero-title">{settings?.orgName || "IHURIRO RY'AMATA MCC"}</h1>
            <p className="mcc-hero-subtitle">
              {settings?.district ? `${isEn ? 'District' : 'Akarere'}: ${settings.district}` : ''}
              {settings?.sector ? ` | ${isEn ? 'Sector' : 'Umurenge'}: ${settings.sector}` : ''}
              {settings?.managerName ? ` | ${isEn ? 'Manager' : 'Umuyobozi'}: ${settings.managerName}` : ''}
            </p>
          </div>
          <div className="mcc-hero-actions">
            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              onClick={() => onNavigateTab('milk')}
            >
              {isEn ? '+ Record Daily Milk' : '+ Injiza Amata'}
            </button>
            <button
              type="button"
              className="mcc-btn mcc-btn-secondary"
              onClick={() => onNavigateTab('settings')}
            >
              {isEn ? 'MCC Settings' : 'Igenamiterere ry\'Ikigo'}
            </button>
          </div>
        </div>

        {/* Period Selector Controls */}
        <div className="mcc-period-toolbar">
          <div className="mcc-period-group">
            <label className="mcc-label">{isEn ? 'Accounting Period' : 'Igihe cy\'Ibaruramari'}:</label>
            <select
              className="mcc-select"
              value={periodType}
              onChange={(e) => setPeriodType(e.target.value as any)}
            >
              <option value="first-half">{isEn ? 'Period 1 (1–15)' : 'Igihe cya 1 (1–15)'}</option>
              <option value="second-half">{isEn ? 'Period 2 (16–Month End)' : 'Igihe cya 2 (16–Impera)'}</option>
            </select>
            <select
              className="mcc-select"
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => (
                <option key={m} value={m}>
                  {isEn ? `Month ${m}` : `Ukwezi ${m}`}
                </option>
              ))}
            </select>
            <select
              className="mcc-select"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            >
              {[2025, 2026, 2027].map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>

          <div className="mcc-status-pill">
            <span className="mcc-status-dot" />
            <span className="mcc-status-text">
              {summary?.status || (isEn ? 'Draft' : 'Iteganywa')}
            </span>
          </div>
        </div>

        {loadError && (
          <div className="mcc-alert-danger" style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>{loadError}</span>
            <button type="button" className="mcc-btn mcc-btn-xs mcc-btn-secondary" onClick={loadData}>
              {isEn ? 'Retry' : 'Ongera ugerageze'}
            </button>
          </div>
        )}
      </div>

      {/* KPI Cards Grid */}
      <div className="mcc-grid mcc-grid-5">
        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'TOTAL MILK (LITERS)' : 'AMATA MEZA YOSE (L)'}</div>
          <div className="mcc-stat-value">{formatLiters(summary?.totalVolume)}</div>
          <div className="mcc-stat-meta">
            {isEn ? 'Recorded deliveries' : 'Amata yose yakiriwe muri iki gihe'}
          </div>
        </div>

        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'GROSS AMOUNT' : 'AGACIRO MBISI (RWF)'}</div>
          <div className="mcc-stat-value">{formatRwf(summary?.totalGross)}</div>
          <div className="mcc-stat-meta">
            {isEn ? `Base price: ${settings?.baseMilkPrice || 400} RWF/L` : `Igiciro shingiro: ${settings?.baseMilkPrice || 400} RWF/L`}
          </div>
        </div>

        <div className="mcc-card mcc-stat-card" style={{ borderLeft: '4px solid #1681ab' }}>
          <div className="mcc-stat-label" style={{ color: '#1681ab', fontWeight: 700 }}>EJOHEZA (50 RWF/L)</div>
          <div className="mcc-stat-value" style={{ color: '#105a78' }}>
            {formatRwf(summary?.totalEjoheza !== undefined ? summary.totalEjoheza : ((summary?.totalVolume || 0) * 50))}
          </div>
          <div className="mcc-stat-meta">
            {isEn ? '50 RWF per liter' : '50 RWF kuri buri litiro'}
          </div>
        </div>

        <div className="mcc-card mcc-stat-card">
          <div className="mcc-stat-label">{isEn ? 'TOTAL DEDUCTIONS' : 'IBYAKUWEHO BYOSE (RWF)'}</div>
          <div className="mcc-stat-value mcc-text-warning">{formatRwf(summary?.totalDeductions)}</div>
          <div className="mcc-stat-meta">
            {isEn ? 'Ejoheza, Veti, Advances' : 'Ejoheza, Veti, Advance, n\'ibindi'}
          </div>
        </div>

        <div className="mcc-card mcc-stat-card mcc-stat-card-highlight">
          <div className="mcc-stat-label">{isEn ? 'NET PAYABLE' : 'AYISHYURWA / NET (RWF)'}</div>
          <div className="mcc-stat-value">{formatRwf(summary?.totalNet)}</div>
          <div className="mcc-stat-meta">
            {isEn ? `Outstanding: ${formatRwf(summary?.outstandingBalance)}` : `Asigaye kwishyurwa: ${formatRwf(summary?.outstandingBalance)}`}
          </div>
        </div>
      </div>

      {/* Quick Navigation Cards */}
      <div className="mcc-grid mcc-grid-3">
        <div className="mcc-card mcc-nav-card" onClick={() => onNavigateTab('centers')}>
          <div className="mcc-nav-card-icon">👥</div>
          <div className="mcc-nav-card-title">{isEn ? 'Collectors (Abacunda)' : 'Abacunda bo muri MCC'}</div>
          <p className="mcc-nav-card-desc">
            {isEn
              ? 'Manage independent MCC collectors, assign rates and account information.'
              : 'Genzura abacunda bose banditse muri MCC, konti zabo n\'ibiciro bagenerwa.'}
          </p>
          <div className="mcc-nav-card-link">{isEn ? 'View Collectors →' : 'Reba Abacunda →'}</div>
        </div>

        <div className="mcc-card mcc-nav-card" onClick={() => onNavigateTab('settlements')}>
          <div className="mcc-nav-card-icon">💰</div>
          <div className="mcc-nav-card-title">{isEn ? 'Collector Payroll' : 'Payroll y\'Abacunda'}</div>
          <p className="mcc-nav-card-desc">
            {isEn
              ? 'Review 15-day payroll statements, approve calculations, and record payments.'
              : 'Genzura payroll y\'iminsi 15, emeza imibare y\'ubwishyu, wandike ibyishyuwe.'}
          </p>
          <div className="mcc-nav-card-link">{isEn ? 'Open Payroll →' : 'Fungura Payroll →'}</div>
        </div>

        <div className="mcc-card mcc-nav-card" onClick={() => onNavigateTab('reports')}>
          <div className="mcc-nav-card-icon">📑</div>
          <div className="mcc-nav-card-title">{isEn ? 'General Accounting & Reports' : 'Raporo n\'Ibaruramari Rusange'}</div>
          <p className="mcc-nav-card-desc">
            {isEn
              ? 'Generate official printable PDF documents: 15-day and monthly consolidated reports.'
              : 'Sohora inyandiko z\'ibaruramari zemewe za PDF: raporo y\'iminsi 15 n\'iy\'ukwezi kwose.'}
          </p>
          <div className="mcc-nav-card-link">{isEn ? 'View Reports →' : 'Reba Raporo →'}</div>
        </div>
      </div>

      {/* Recent Milk Entries Table */}
      <div className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <h2 className="mcc-card-title">{isEn ? 'Recent Milk Deliveries' : 'Amata Aheruka Kwinjizwa'}</h2>
            <p className="mcc-card-subtitle">
              {isEn ? 'Daily milk records submitted to the MCC register' : 'Urutonde rw\'amata yinjijwe mu gitabo cy\'ikusanyirizo'}
            </p>
          </div>
          <button
            type="button"
            className="mcc-btn mcc-btn-sm mcc-btn-secondary"
            onClick={() => onNavigateTab('milk')}
          >
            {isEn ? 'View All Milk Records' : 'Reba Amata Yose'}
          </button>
        </div>

        {recentMilk.length === 0 ? (
          <div className="mcc-empty-state">
            <p>{isEn ? 'No daily milk recorded yet for this period.' : 'Nta mata arandikwa muri iki gihe.'}</p>
            <button
              type="button"
              className="mcc-btn mcc-btn-primary"
              onClick={() => onNavigateTab('milk')}
            >
              {isEn ? 'Record Milk Now' : 'Injiza Amata Ubu'}
            </button>
          </div>
        ) : (
          <div className="mcc-table-wrapper">
            <table className="mcc-table">
              <thead>
                <tr>
                  <th>{isEn ? 'Date' : 'Itariki'}</th>
                  <th>{isEn ? 'Collector' : 'Umucunda'}</th>
                  <th>{isEn ? 'Morning' : 'Igitondo'}</th>
                  <th>{isEn ? 'Evening' : 'Umugoroba'}</th>
                  <th>{isEn ? 'Total (L)' : 'Yose Hamwe (L)'}</th>
                  <th>{isEn ? 'Gross (RWF)' : 'Agaciro Mbisi'}</th>
                  <th>{isEn ? 'Net (RWF)' : 'Ayishyurwa'}</th>
                  <th>{isEn ? 'Status' : 'Imiterere'}</th>
                </tr>
              </thead>
              <tbody>
                {recentMilk.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.recordDate}</td>
                    <td className="mcc-td-bold">{entry.collectorName} ({entry.collectorCode})</td>
                    <td>{formatLiters(entry.morningLiters)}</td>
                    <td>{formatLiters(entry.eveningLiters)}</td>
                    <td className="mcc-td-bold">{formatLiters(entry.totalLiters)}</td>
                    <td>{formatRwf(entry.grossAmount)}</td>
                    <td className="mcc-td-bold mcc-text-primary">{formatRwf(entry.netAmount)}</td>
                    <td>
                      <span className={`mcc-badge ${entry.status === 'valid' ? 'mcc-badge-success' : 'mcc-badge-danger'}`}>
                        {entry.status === 'valid' ? (isEn ? 'Valid' : 'Yemejwe') : entry.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
