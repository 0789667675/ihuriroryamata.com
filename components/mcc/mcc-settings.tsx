import React, { useState, useEffect } from 'react';
import { MCCOrgSettings } from './mcc-types';

interface MCCSettingsProps {
  settings: MCCOrgSettings | null;
  onUpdateSettings: (settings: Partial<MCCOrgSettings>) => Promise<void>;
  lang: 'rw' | 'en';
}

export default function MCCSettings({ settings, onUpdateSettings, lang }: MCCSettingsProps) {
  const [accountingMode, setAccountingMode] = useState<'MODE_A' | 'MODE_B'>('MODE_A');
  const [farmerAccountingEnabled, setFarmerAccountingEnabled] = useState(false);
  const [activateModeBRosterNow, setActivateModeBRosterNow] = useState(false);
  const [baseMilkPrice, setBaseMilkPrice] = useState('400');
  const [additionalRate, setAdditionalRate] = useState('0');
  const [transportRate, setTransportRate] = useState('0');
  const [orgName, setOrgName] = useState('');
  const [orgCode, setOrgCode] = useState('');
  const [district, setDistrict] = useState('');
  const [sector, setSector] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [bankName, setBankName] = useState('BK');
  const [bankAccount, setBankAccount] = useState('');
  const [managerName, setManagerName] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [newCategory, setNewCategory] = useState('');

  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState('');

  const isEn = lang === 'en';

  useEffect(() => {
    if (settings) {
      setAccountingMode(settings.accountingMode || 'MODE_A');
      setFarmerAccountingEnabled(Boolean(settings.farmerAccountingEnabled));
      setActivateModeBRosterNow(false);
      setBaseMilkPrice(String(settings.baseMilkPrice || 400));
      setAdditionalRate(String(settings.additionalRate || 0));
      setTransportRate(String(settings.transportRate || 0));
      setOrgName(settings.orgName || '');
      setOrgCode(settings.orgCode || '');
      setDistrict(settings.district || '');
      setSector(settings.sector || '');
      setPhone(settings.phone || '');
      setEmail(settings.email || '');
      setBankName(settings.bankName || 'BK');
      setBankAccount(settings.bankAccount || '');
      setManagerName(settings.managerName || '');
      setCategories(Array.isArray(settings.deductionCategories) ? settings.deductionCategories : ['Veti', 'Ibyatsi/Feed', 'Advance', 'Umugabane', 'Mituelle', 'Other']);
    }
  }, [settings]);

  const handleAddCategory = () => {
    const trimmed = newCategory.trim();
    if (!trimmed || categories.includes(trimmed)) return;
    setCategories([...categories, trimmed]);
    setNewCategory('');
  };

  const handleRemoveCategory = (catToRemove: string) => {
    setCategories(categories.filter((c) => c !== catToRemove));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      setSaveError('');
      setSaveSuccess(false);

      await onUpdateSettings({
        accountingMode,
        farmerAccountingEnabled,
        activateModeBRosterNow: accountingMode === 'MODE_B'
          && settings?.accountingMode === 'MODE_B'
          && !settings.modeBActivatedAt
          && activateModeBRosterNow,
        baseMilkPrice: Number(baseMilkPrice),
        additionalRate: Number(additionalRate),
        transportRate: Number(transportRate),
        orgName: orgName.trim(),
        orgCode: orgCode.trim(),
        district: district.trim(),
        sector: sector.trim(),
        phone: phone.trim(),
        email: email.trim(),
        bankName: bankName.trim(),
        bankAccount: bankAccount.trim(),
        managerName: managerName.trim(),
        deductionCategories: categories,
      });

      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 4000);
    } catch (err: any) {
      setSaveError(err.message || 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mcc-container">
      {/* Top Banner Card */}
      <div className="mcc-card">
        <div className="mcc-card-header-row">
          <div>
            <div className="mcc-badge mcc-badge-primary">
              {isEn ? 'ORGANIZATION CONFIGURATION' : 'IGENAMITERERE RY\'IKUSANYIRIZO'}
            </div>
            <h1 className="mcc-card-title">{isEn ? 'MCC Settings & Accounting Rules' : 'Igenamiterere ry\'Ikigo (MCC)'}</h1>
            <p className="mcc-card-subtitle">
              {isEn
                ? 'Configure your accounting approach, base milk prices, deduction categories, and official organization branding.'
                : 'Hitamo uburyo bw\'ibaruramari, ibiciro shingiro by\'amata, ibyiciro by\'ibyakuweho n\'ibiranga ikigo.'}
            </p>
          </div>
        </div>

        <div className="mcc-alert-info">
          <div className="mcc-alert-title">{isEn ? 'Historical Record Audit Protection' : 'Kurengera Amateka y\'Ibaruramari'}</div>
          <p>
            {isEn
              ? 'Changes to milk prices or deduction categories will apply to future entries and open draft periods. Approved historical periods and signed official reports are permanently preserved.'
              : 'Guhindura ibiciro cyangwa ibyiciro by\'ibyakuweho bikoreshwa ku bikorwa bishya gusa. Ibihe by\'ubwishyu byamaze kwemezwa ntibishobora guhinduka.'}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit}>
        {saveSuccess && (
          <div className="mcc-alert-success">
            {isEn ? '✓ MCC settings saved successfully!' : '✓ Igenamiterere ryabitswe neza!'}
          </div>
        )}
        {saveError && (
          <div className="mcc-alert-danger">
            {saveError}
          </div>
        )}

        {/* Section 1: Accounting Approach */}
        <div className="mcc-card">
          <h2 className="mcc-card-title">{isEn ? '1. Accounting Approach & Practice' : '1. Uburyo bw\'Ibaruramari (Accounting Mode)'}</h2>
          <p className="mcc-card-subtitle">
            {isEn
              ? 'Choose whether your MCC operates with direct collector payroll only, or with additional farmer accounting.'
              : 'Hitamo niba MCC ikorana n\'abacunda bonyine, cyangwa niba mwifuza no gucunga aborozi bishamikiye ku bacunda.'}
          </p>

          <div className="mcc-mode-selector-grid">
            <div
              className={`mcc-mode-card ${accountingMode === 'MODE_A' ? 'is-selected' : ''}`}
              onClick={() => {
                setAccountingMode('MODE_A');
                setFarmerAccountingEnabled(false);
              }}
            >
              <div className="mcc-mode-card-header">
                <input
                  type="radio"
                  name="accountingMode"
                  checked={accountingMode === 'MODE_A'}
                  onChange={() => {
                    setAccountingMode('MODE_A');
                    setFarmerAccountingEnabled(false);
                  }}
                />
                <h3>{isEn ? 'Collector-Only Accounting' : 'Ibaruramari ry\'Abacunda Gusa'}</h3>
              </div>
              <p>
                {isEn
                  ? 'The collector prepares and manages their own farmer reports. The MCC keeps collector-level accounting only.'
                  : 'Umucunda ategura kandi ayobora raporo z\'aborozi be. MCC ikomeza ibaruramari ry\'umucunda gusa.'}
              </p>
            </div>

            <div
              className={`mcc-mode-card ${accountingMode === 'MODE_B' ? 'is-selected' : ''}`}
              onClick={() => {
                setAccountingMode('MODE_B');
                setFarmerAccountingEnabled(true);
              }}
            >
              <div className="mcc-mode-card-header">
                <input
                  type="radio"
                  name="accountingMode"
                  checked={accountingMode === 'MODE_B'}
                  onChange={() => {
                    setAccountingMode('MODE_B');
                    setFarmerAccountingEnabled(true);
                  }}
                />
                <h3>{isEn ? 'Collector and Farmer Accounting' : 'Ibaruramari ry\'Abacunda n\'Aborozi'}</h3>
              </div>
              <p>
                {isEn
                  ? 'The MCC Manager enters completed 15-day farmer totals, manages deductions, and finalizes the MCC register.'
                  : 'Umuyobozi wa MCC yinjiza igiteranyo cy’amata cy’iminsi 15, agakoresha ibyakuweho, kandi akarangiza ibaruramari rya MCC.'}
              </p>
            </div>
          </div>
          {accountingMode === 'MODE_B'
            && settings?.accountingMode === 'MODE_B'
            && !settings.modeBActivatedAt && (
              <div className="mcc-alert-info">
                <div className="mcc-alert-title">
                  {isEn ? 'Mode B activation date is not recorded' : 'Itariki yo gutangiza Mode B ntiyabitswe'}
                </div>
                <p>
                  {isEn
                    ? 'No historical assignment date will be inferred from farmer creation dates. Confirming below activates the current roster from today (Kigali time); earlier periods will remain without fabricated assignments.'
                    : 'Nta tariki y\'amateka izavanwa ku itariki umworozi yanditsweho. Kwemeza hasi bitangiza urutonde rw\'uyu munsi; ibihe byashize ntibizahabwa assignments z\'ibihimbano.'}
                </p>
                <label>
                  <input
                    type="checkbox"
                    checked={activateModeBRosterNow}
                    onChange={(event) => setActivateModeBRosterNow(event.target.checked)}
                  />
                  {' '}
                  {isEn
                    ? 'I confirm that Mode B starts for the current roster today.'
                    : 'Nemeza ko Mode B itangirira ku rutonde rw\'uyu munsi.'}
                </label>
              </div>
            )}
        </div>

        {/* Section 2: Milk Prices & Rates */}
        <div className="mcc-card">
          <h2 className="mcc-card-title">{isEn ? '2. Applicable Milk Prices & Rates' : '2. Ibiciro Byemejwe by\'Amata'}</h2>
          <div className="mcc-form-row">
            <div className="mcc-form-field">
              <label className="mcc-label">{isEn ? 'Base Milk Price (RWF/L) *' : 'Igiciro Shingiro cy\'Amata (RWF/L) *'}</label>
              <input
                type="number"
                className="mcc-input"
                required
                value={baseMilkPrice}
                onChange={(e) => setBaseMilkPrice(e.target.value)}
                placeholder="400"
              />
            </div>
            <div className="mcc-form-field">
              <label className="mcc-label">{isEn ? 'Additional / Bonus Rate (RWF/L)' : 'Inyongera / Bonus ku Litiro (RWF/L)'}</label>
              <input
                type="number"
                className="mcc-input"
                value={additionalRate}
                onChange={(e) => setAdditionalRate(e.target.value)}
                placeholder="0"
              />
            </div>
            <div className="mcc-form-field">
              <label className="mcc-label">{isEn ? 'Transport Rate (RWF/L)' : 'Igiciro cy\'Ubwikorezi (RWF/L)'}</label>
              <input
                type="number"
                className="mcc-input"
                value={transportRate}
                onChange={(e) => setTransportRate(e.target.value)}
                placeholder="0"
              />
            </div>
          </div>
        </div>

        {/* Section 3: Deduction Categories */}
        <div className="mcc-card">
          <h2 className="mcc-card-title">{isEn ? '3. Configurable Deduction Categories' : '3. Ibyiciro by\'Ibyakuweho (Deduction Categories)'}</h2>
          <p className="mcc-card-subtitle">
            {isEn
              ? 'Customize the financial adjustment columns used in payroll and statements.'
              : 'Gena inkingi z\'ibyakuweho zikoreshwa mu ibaruramari (urug. Veti, Ibyatsi, Advance).'}
          </p>

          <div className="mcc-categories-list">
            {categories.map((cat) => (
              <span key={cat} className="mcc-category-chip">
                {cat}
                <button
                  type="button"
                  className="mcc-category-remove"
                  onClick={() => handleRemoveCategory(cat)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>

          <div className="mcc-add-category-row">
            <input
              type="text"
              className="mcc-input"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder={isEn ? 'New category name (e.g. Mituelle, Umugabane)...' : 'Icyiciro gishya (urug. Mituelle, Umugabane)...'}
            />
            <button
              type="button"
              className="mcc-btn mcc-btn-secondary"
              onClick={handleAddCategory}
            >
              {isEn ? '+ Add Category' : '+ Ongeraho'}
            </button>
          </div>
        </div>

        {/* Section 4: Organization Identity */}
        <div className="mcc-card">
          <h2 className="mcc-card-title">{isEn ? '4. Organization Profile & Document Header' : '4. Umwirondoro w\'Ikigo n\'Inyandiko'}</h2>
          <div className="mcc-form-row">
            <div className="mcc-form-field">
              <label className="mcc-label">{isEn ? 'MCC Organization Name *' : 'Izina ry\'Ikigo cy\'Ikusanyirizo *'}</label>
              <input
                type="text"
                className="mcc-input"
                required
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder={isEn ? 'e.g. Milk Collection Center' : 'Urugero: Ikigo cy\'Ikusanyirizo'}
              />
            </div>
            <div className="mcc-form-field">
              <label className="mcc-label">{isEn ? 'Organization Code / TIN' : 'Kode y\'Ikigo / TIN'}</label>
              <input
                type="text"
                className="mcc-input"
                value={orgCode}
                onChange={(e) => setOrgCode(e.target.value)}
                placeholder="MCC-001"
              />
            </div>
          </div>

          <div className="mcc-form-row">
            <div className="mcc-form-field">
              <label className="mcc-label">{isEn ? 'District' : 'Akarere'}</label>
              <input
                type="text"
                className="mcc-input"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                placeholder={isEn ? 'District name' : 'Izina ry\'Akarere'}
              />
            </div>
            <div className="mcc-form-field">
              <label className="mcc-label">{isEn ? 'Sector' : 'Umurenge'}</label>
              <input
                type="text"
                className="mcc-input"
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                placeholder={isEn ? 'Sector name' : 'Izina ry\'Umurenge'}
              />
            </div>
          </div>

          <div className="mcc-form-row">
            <div className="mcc-form-field">
              <label className="mcc-label">{isEn ? 'Official Phone' : 'Telefoni y\'Ikigo'}</label>
              <input
                type="text"
                className="mcc-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="078..."
              />
            </div>
            <div className="mcc-form-field">
              <label className="mcc-label">{isEn ? 'Official Email' : 'Imeli y\'Ikigo'}</label>
              <input
                type="email"
                className="mcc-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="info@mcc.rw"
              />
            </div>
          </div>

          <div className="mcc-form-row">
            <div className="mcc-form-field">
              <label className="mcc-label">{isEn ? 'MCC Bank Name' : 'Banki y\'Ikigo'}</label>
              <input
                type="text"
                className="mcc-input"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="BK, BPR, Equity..."
              />
            </div>
            <div className="mcc-form-field">
              <label className="mcc-label">{isEn ? 'Bank Account Number' : 'Numero ya Konti ya Banki'}</label>
              <input
                type="text"
                className="mcc-input"
                value={bankAccount}
                onChange={(e) => setBankAccount(e.target.value)}
                placeholder="00045..."
              />
            </div>
          </div>

          <div className="mcc-form-row">
            <div className="mcc-form-field">
              <label className="mcc-label">{isEn ? 'Manager Name / Legal Rep' : 'Amazina y\'Umuyobozi w\'Ikigo'}</label>
              <input
                type="text"
                className="mcc-input"
                value={managerName}
                onChange={(e) => setManagerName(e.target.value)}
                placeholder={isEn ? 'Full name' : 'Amazina yose'}
              />
            </div>
          </div>
        </div>

        {/* Submit Actions */}
        <div className="mcc-card" style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
          <button
            type="submit"
            className="mcc-btn mcc-btn-primary"
            disabled={saving}
          >
            {saving ? (isEn ? 'Saving Settings...' : 'Biri kubikwa...') : (isEn ? 'Save MCC Settings' : 'Bika Igenamiterere')}
          </button>
        </div>
      </form>
    </div>
  );
}
