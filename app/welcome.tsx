'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Building2,
  Check,
  ChevronRight,
  Clock,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Menu,
  Milk,
  Shield,
  ShieldCheck,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { usePublicLanguage } from '@/hooks/use-public-language';
import type { PublicLanguage } from '@/lib/i18n/public-copy';

export default function WelcomePage({ copyrightYear }: { copyrightYear: number }) {
  const { language, setLanguage, t } = usePublicLanguage();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const reduceMotion = useReducedMotion();
  const isEn = language === 'en';

  const chooseLanguage = (nextLanguage: PublicLanguage) => setLanguage(nextLanguage);

  return (
    <div className="enterprise-landing">
      {/* 1. Header & Navigation */}
      <header className="enterprise-header">
        <div className="enterprise-header-inner">
          <Link href="/" className="enterprise-brand-group">
            <Image
              src="/brand-logo.png"
              width={36}
              height={36}
              alt="IHURIRO RY'AMATA"
              className="enterprise-brand-logo"
              priority
            />
            <div className="enterprise-brand-text">
              <span className="enterprise-brand-name">IHURIRO RY&apos;AMATA</span>
              <span className="enterprise-brand-badge">Milk System</span>
            </div>
          </Link>

          {/* Desktop Navigation Links */}
          <nav className="enterprise-desktop-nav" aria-label="Main Navigation">
            <a href="#capabilities" className="enterprise-nav-link">
              {isEn ? 'Capabilities' : 'Ubushobozi'}
            </a>
            <a href="#workflows" className="enterprise-nav-link">
              {isEn ? 'Workflows' : 'Imikorere'}
            </a>
            <a href="#accounts" className="enterprise-nav-link">
              {isEn ? 'Account Types' : 'Ubwoko bwa Konti'}
            </a>
            <a href="#compliance" className="enterprise-nav-link">
              {isEn ? 'Ejoheza & Compliance' : 'Ejoheza n\'Amategeko'}
            </a>
          </nav>

          {/* Header Action Group */}
          <div className="enterprise-header-actions">
            {/* Language Switcher */}
            <div className="enterprise-lang-toggle" role="group" aria-label="Language selection">
              <button
                type="button"
                className={`enterprise-lang-btn ${language === 'rw' ? 'is-active' : ''}`}
                onClick={() => chooseLanguage('rw')}
                aria-pressed={language === 'rw'}
              >
                RW
              </button>
              <button
                type="button"
                className={`enterprise-lang-btn ${language === 'en' ? 'is-active' : ''}`}
                onClick={() => chooseLanguage('en')}
                aria-pressed={language === 'en'}
              >
                EN
              </button>
            </div>

            {/* Auth Links */}
            <Link
              href="/login"
              className={`enterprise-btn-signin ${pendingHref === '/login' ? 'is-navigating' : ''}`}
              onClick={() => setPendingHref('/login')}
            >
              {isEn ? 'Sign In' : 'Injira'}
            </Link>

            <Link
              href="/register"
              className={`enterprise-btn-primary ${pendingHref === '/register' ? 'is-navigating' : ''}`}
              onClick={() => setPendingHref('/register')}
            >
              <span>{isEn ? 'Open Account' : 'Fungura Konti'}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>

            {/* Mobile Menu Toggle Button */}
            <button
              type="button"
              className="enterprise-mobile-toggle"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label={mobileMenuOpen ? 'Close navigation' : 'Open navigation'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="enterprise-mobile-drawer" role="dialog" aria-modal="true">
            <nav className="enterprise-mobile-nav">
              <a
                href="#capabilities"
                className="enterprise-mobile-link"
                onClick={() => setMobileMenuOpen(false)}
              >
                {isEn ? 'Capabilities' : 'Ubushobozi bwa Sisitemu'}
              </a>
              <a
                href="#workflows"
                className="enterprise-mobile-link"
                onClick={() => setMobileMenuOpen(false)}
              >
                {isEn ? 'How It Works' : 'Imikorere y\'Abacunda n\'Amakusanyirizo'}
              </a>
              <a
                href="#accounts"
                className="enterprise-mobile-link"
                onClick={() => setMobileMenuOpen(false)}
              >
                {isEn ? 'Account Models' : 'Ubwoko bwa Konti'}
              </a>
              <a
                href="#compliance"
                className="enterprise-mobile-link"
                onClick={() => setMobileMenuOpen(false)}
              >
                {isEn ? 'Statutory Ejoheza & Reports' : 'Ejoheza na Raporo'}
              </a>
              <div className="enterprise-mobile-divider" />
              <div className="enterprise-mobile-auth">
                <Link
                  href="/login"
                  className="enterprise-mobile-auth-btn secondary"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  {isEn ? 'Sign In to Account' : 'Injira muri Konti'}
                </Link>
                <Link
                  href="/register"
                  className="enterprise-mobile-auth-btn primary"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  {isEn ? 'Open Account (15-Day Free Trial)' : 'Fungura Konti (Iminsi 15 y\'Ubuntu)'}
                </Link>
              </div>
            </nav>
          </div>
        )}
      </header>

      {/* 2. Hero Section: Editorial Messaging + High-Fidelity UI Window Showcase */}
      <section className="enterprise-hero" aria-labelledby="hero-heading">
        <div className="enterprise-container enterprise-hero-grid">
          {/* Left Column: Authoritative Editorial Copy */}
          <div className="enterprise-hero-content">
            <div className="enterprise-kicker-badge">
              <span className="enterprise-kicker-dot" />
              <span>
                {isEn
                  ? 'Rwanda National Dairy Platform · Operations & Finance'
                  : 'Sisitemu y\'Ikusanyirizo ry\'Amata mu Rwanda · Ibaruramari ryizewe'}
              </span>
            </div>

            <h1 id="hero-heading" className="enterprise-hero-title">
              {isEn
                ? 'Enterprise Milk Operations & Verified Financial Settlement'
                : 'Ikoranabuhanga ry\'Ikusanyirizo ry\'Amata n\'Ibaruramari ry\'Ukwezi Rihuye'}
            </h1>

            <p className="enterprise-hero-summary">
              {isEn
                ? 'A purpose-built agricultural software platform connecting collection centers, independent collectors, and dairy farmers. High-speed dual intake recording, automated 50 RWF/L Ejoheza compliance, transparent deductions, and bank-ready payroll reconciliation.'
                : 'Sisitemu ihuza amakusanyirizo, abacunda n\'aborozi: kwandika amata ya mu gitondo n\'ay\'umugoroba ku muvuduko mwinshi, kubahiriza Ejoheza (50 RWF/L), gukuramo ibyakuweho mu mucyo, no gutegura imbonerahamwe z\'imari ziboneye za banki.'}
            </p>

            <div className="enterprise-hero-ctas">
              <Link
                href="/register"
                className="enterprise-btn-hero-primary"
                onClick={() => setPendingHref('/register')}
              >
                <span>{isEn ? 'Start 15-Day Free Evaluation' : 'Tangira Iminsi 15 y\'Ubuntu'}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link
                href="/login"
                className="enterprise-btn-hero-secondary"
                onClick={() => setPendingHref('/login')}
              >
                <span>{isEn ? 'Sign In to Workspace' : 'Injira muri Workspace'}</span>
              </Link>
            </div>

            {/* Factual Operational Guarantees */}
            <div className="enterprise-hero-guarantees">
              <div className="enterprise-guarantee-item">
                <Clock size={16} className="enterprise-guarantee-icon" />
                <span>{isEn ? 'Dual Sessions (AM & PM)' : 'Igitondo n\'Umugoroba'}</span>
              </div>
              <div className="enterprise-guarantee-item">
                <ShieldCheck size={16} className="enterprise-guarantee-icon" />
                <span>{isEn ? 'Statutory 50 RWF/L Ejoheza' : 'Umusanzu wa Ejoheza (50 R/L)'}</span>
              </div>
              <div className="enterprise-guarantee-item">
                <FileSpreadsheet size={16} className="enterprise-guarantee-icon" />
                <span>{isEn ? 'XLSX, CSV & PDF Interop' : 'Dosiye za Excel, CSV na PDF'}</span>
              </div>
              <div className="enterprise-guarantee-item">
                <FileText size={16} className="enterprise-guarantee-icon" />
                <span>{isEn ? 'Bank-Ready A4 Registers' : 'Raporo za A4 PDF na Banki'}</span>
              </div>
            </div>
          </div>

          {/* Right Column: Carefully Composed High-Fidelity Product UI Preview */}
          <div className="enterprise-hero-showcase">
            <div className="enterprise-window-frame">
              {/* Browser Chrome Header */}
              <div className="enterprise-window-chrome">
                <div className="enterprise-window-dots">
                  <span className="dot red" />
                  <span className="dot yellow" />
                  <span className="dot green" />
                </div>
                <div className="enterprise-window-pill">
                  <Shield size={12} className="enterprise-pill-icon" />
                  <span>ihuriroryamata.com/app/mcc/milk-intake</span>
                </div>
                <div className="enterprise-window-sync demo-showcase-badge">
                  <span className="sync-pulse demo-pulse" />
                  <span>{isEn ? 'Demo Showcase · Simulated Data' : 'Icyitegererezo · Imibare y\'Icyitegererezo'}</span>
                </div>
              </div>

              {/* Window Content: Realistic Interface Preview */}
              <div className="enterprise-window-content">
                {/* Simulated Top Session Bar */}
                <div className="enterprise-preview-topbar">
                  <div className="enterprise-preview-session-info">
                    <span className="preview-label">{isEn ? 'Active Intake' : 'Kwandika Amata'}</span>
                    <strong className="preview-val">2026-11-26 · {isEn ? 'Morning Session (06:30–09:00)' : 'Igitondo (06:30–09:00)'}</strong>
                  </div>
                  <div className="enterprise-preview-center-badge">
                    <span>Ikigo cy&apos;Ikusanyirizo (MCC)</span>
                  </div>
                </div>

                {/* Financial KPI Strip */}
                <div className="enterprise-preview-metrics">
                  <div className="preview-metric-box">
                    <span className="p-metric-label">{isEn ? 'Intake Volume' : 'Litiro Zose'}</span>
                    <strong className="p-metric-num">1,420.5 L</strong>
                  </div>
                  <div className="preview-metric-box">
                    <span className="p-metric-label">{isEn ? 'Gross Value' : 'Agaciro Mbisi'}</span>
                    <strong className="p-metric-num">454,560 RWF</strong>
                  </div>
                  <div className="preview-metric-box highlighted">
                    <span className="p-metric-label">Ejoheza (50 RWF/L)</span>
                    <strong className="p-metric-num text-blue">71,025 RWF</strong>
                  </div>
                  <div className="preview-metric-box">
                    <span className="p-metric-label">{isEn ? 'Net Payable' : 'Ayishyurwa'}</span>
                    <strong className="p-metric-num text-success">383,535 RWF</strong>
                  </div>
                </div>

                {/* Data Grid Preview */}
                <div className="enterprise-preview-table-wrap">
                  <table className="enterprise-preview-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>{isEn ? 'Farmer Code' : 'Kode'}</th>
                        <th>{isEn ? 'Farmer Name' : 'Amazina'}</th>
                        <th style={{ textAlign: 'right' }}>{isEn ? 'AM (L)' : 'Igitondo'}</th>
                        <th style={{ textAlign: 'right' }}>{isEn ? 'PM (L)' : 'Umugoroba'}</th>
                        <th style={{ textAlign: 'right' }}>{isEn ? 'Total' : 'Yose'}</th>
                        <th style={{ textAlign: 'center' }}>{isEn ? 'Status' : 'Imiterere'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>1</td>
                        <td className="code-cell">FAR-012</td>
                        <td className="name-cell">Kamanzi Eric</td>
                        <td className="num-cell">32.0 L</td>
                        <td className="num-cell">18.5 L</td>
                        <td className="num-cell total">50.5 L</td>
                        <td className="status-cell"><span className="badge-verified">✓ Verified</span></td>
                      </tr>
                      <tr>
                        <td>2</td>
                        <td className="code-cell">FAR-015</td>
                        <td className="name-cell">Mukamana Claire</td>
                        <td className="num-cell">44.0 L</td>
                        <td className="num-cell">26.0 L</td>
                        <td className="num-cell total">70.0 L</td>
                        <td className="status-cell"><span className="badge-verified">✓ Verified</span></td>
                      </tr>
                      <tr>
                        <td>3</td>
                        <td className="code-cell">FAR-023</td>
                        <td className="name-cell">Habimana Jean</td>
                        <td className="num-cell">28.5 L</td>
                        <td className="num-cell">14.0 L</td>
                        <td className="num-cell total">42.5 L</td>
                        <td className="status-cell"><span className="badge-verified">✓ Verified</span></td>
                      </tr>
                      <tr>
                        <td>4</td>
                        <td className="code-cell">FAR-031</td>
                        <td className="name-cell">Uwase Alice</td>
                        <td className="num-cell">19.0 L</td>
                        <td className="num-cell">12.5 L</td>
                        <td className="num-cell total">31.5 L</td>
                        <td className="status-cell"><span className="badge-verified">✓ Verified</span></td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Footer Status */}
                <div className="enterprise-preview-footer">
                  <span className="p-footer-tag">{isEn ? 'Demonstration Data (Sample Records)' : 'Imibare y\'Icyitegererezo'}</span>
                  <span className="p-footer-audit">{isEn ? 'Simulated Interface Preview · Not Production Statistics' : 'Urugero rw\'Imbonerahamwe · Si Imibare Nyamukuru'}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Core Capabilities (Pillars Layout) */}
      <section id="capabilities" className="enterprise-section" aria-labelledby="capabilities-title">
        <div className="enterprise-container">
          <div className="enterprise-section-header">
            <span className="enterprise-section-eyebrow">
              {isEn ? 'CORE CAPABILITIES' : 'UBUSHOBOZI NYAMUKURU'}
            </span>
            <h2 id="capabilities-title" className="enterprise-section-title">
              {isEn
                ? 'Architected for High-Speed Dairy Operations'
                : 'Ikoranabuhanga ryubakiye ku gukemura ibibazo nyabyo by\'amata'}
            </h2>
            <p className="enterprise-section-lead">
              {isEn
                ? 'Built from operational physical cooperative records and statutory Rwandan dairy regulations. Every workflow guarantees data integrity, entity separation, and audit proofing.'
                : 'Byakozwe hashingiwe ku nyandiko nyakuri z\'amakusanyirizo no ku mategeko agenga ubworozi mu Rwanda. Buri gikorwa cyubahiriza umutekano w\'imibare n\'ubugenzuzi bwizewe.'}
            </p>
          </div>

          <div className="enterprise-pillars-grid">
            {/* Pillar 1 */}
            <article className="enterprise-pillar-card">
              <div className="enterprise-pillar-icon-wrap">
                <Milk size={22} className="enterprise-pillar-icon" />
              </div>
              <h3 className="enterprise-pillar-title">
                {isEn ? 'Dual-Session Rapid Intake' : 'Kwandika Amata mu Gitondo n\'Umugoroba'}
              </h3>
              <p className="enterprise-pillar-desc">
                {isEn
                  ? 'Record high-volume milk deliveries with numeric keypad navigation in spreadsheet-style grids or the digital notebook matrix. Supports keyboard shortcuts, instant row summing, and modification audit history.'
                  : 'Andika amata yose y\'umunsi ukoresheje imbonerahamwe yihuta cyangwa ikaye y\'ikoranabuhanga. Yemerera gukoresha buto za clavier, kubara ako kanya, no kubika amateka y\'ibyahinduwe.'}
              </p>
              <ul className="enterprise-pillar-list">
                <li><Check size={14} /> {isEn ? 'Morning & Evening distinct session tracking' : 'Gutandukanya igitondo n\'umugoroba'}</li>
                <li><Check size={14} /> {isEn ? 'Batch saving with instant audit logs' : 'Kubika byinshi icyarimwe hamwe n\'amateka'}</li>
                <li><Check size={14} /> {isEn ? 'Offline-resilient browser draft recovery' : 'Kugumana amakuru niyo interineti yagenda'}</li>
              </ul>
            </article>

            {/* Pillar 2 */}
            <article className="enterprise-pillar-card">
              <div className="enterprise-pillar-icon-wrap">
                <Upload size={22} className="enterprise-pillar-icon" />
              </div>
              <h3 className="enterprise-pillar-title">
                {isEn ? 'Universal Multi-Format Bulk Import' : 'Kwinjiza Dosiye (Excel, CSV na PDF)'}
              </h3>
              <p className="enterprise-pillar-desc">
                {isEn
                  ? 'Eliminate manual registration bottlenecks. Import hundreds of farmers or collectors from Excel (.xlsx, .xls), CSV, or digital PDF files with intelligent heading recognition and pre-import validation.'
                  : 'Ruhuka kwandika umuntu ku wundi. Injiza amagana y\'aborozi cyangwa abacunda icyarimwe uhereye kuri Excel, CSV cyangwa PDF, hamwe n\'igenzura ry\'amakosa mbere yo kwemeza.'}
              </p>
              <ul className="enterprise-pillar-list">
                <li><Check size={14} /> {isEn ? 'Intelligent column alias auto-detection' : 'Kumenya inkingi za dosiye mu buryo bwikora'}</li>
                <li><Check size={14} /> {isEn ? 'Rwandan phone format normalization (078/079/072/073)' : 'Gukosora nimero za telefoni zo mu Rwanda'}</li>
                <li><Check size={14} /> {isEn ? 'Duplicate detection and inline error correction' : 'Gukumira ibisubiyemo no gukosora mbere yo kubika'}</li>
              </ul>
            </article>

            {/* Pillar 3 */}
            <article className="enterprise-pillar-card">
              <div className="enterprise-pillar-icon-wrap">
                <ShieldCheck size={22} className="enterprise-pillar-icon" />
              </div>
              <h3 className="enterprise-pillar-title">
                {isEn ? 'Statutory 50 RWF/L Ejoheza & Deductions' : 'Umusanzu wa Ejoheza (50 RWF/L) n\'Ibyakuweho'}
              </h3>
              <p className="enterprise-pillar-desc">
                {isEn
                  ? 'Strict statutory compliance with Rwanda’s national long-term savings scheme. Permanently fixed at 50 RWF per liter, calculated independently for collectors and farmers without pooling or duplicate deductions.'
                  : 'Kubaha amategeko ya gahunda y\'ubwizigame ya Ejoheza. Igipimo gihoraho cya 50 RWF kuri buri litiro cyanditswe, kibarirwa buri muntu ukwe nta gukuba kabiri cyangwa guhuza umutungo.'}
              </p>
              <ul className="enterprise-pillar-list">
                <li><Check size={14} /> {isEn ? 'Exact entity-specific 50 RWF/L calculation' : 'Kubara 50 RWF/L kuri buri mucunda n\'umworozi'}</li>
                <li><Check size={14} /> {isEn ? 'Safe debt recovery and balance carryover' : 'Kwishyuza imyenda no kuyimura neza'}</li>
                <li><Check size={14} /> {isEn ? 'Zero leakage: farmer deductions never added to collector' : 'Gukumira ko iby\'aborozi byongera gukurwa ku mucunda'}</li>
              </ul>
            </article>

            {/* Pillar 4 */}
            <article className="enterprise-pillar-card">
              <div className="enterprise-pillar-icon-wrap">
                <FileText size={22} className="enterprise-pillar-icon" />
              </div>
              <h3 className="enterprise-pillar-title">
                {isEn ? 'Bank-Grade Payroll & A4 Reports' : 'Payroll ya Banki na Raporo za A4 PDF'}
              </h3>
              <p className="enterprise-pillar-desc">
                {isEn
                  ? 'Generate official printable A4 PDF documents and formatted Excel rosters with clean multi-page headers, exact statutory totals, and authenticated tenant isolation. Approved periods freeze historical numbers.'
                  : 'Sohora inyandiko za A4 PDF n\'inzandiko za banki muri Excel zifite imitwe iboneye kuri buri paji n\'imibare yuzuye. Iyo ukwezi kwemejwe, imibare y\'amateka irafungwa ntihindurwe.'}
              </p>
              <ul className="enterprise-pillar-list">
                <li><Check size={14} /> {isEn ? '7 standardized printable A4 PDF statement types' : 'Ubwoko 7 bw\'inyandiko za A4 PDF zo gucapa'}</li>
                <li><Check size={14} /> {isEn ? 'Consolidated farmer payment registers for banks' : 'Inzandiko z\'iyishyurwa z\'aborozi ziteguye banki'}</li>
                <li><Check size={14} /> {isEn ? 'Period locking prevents retroactive modifications' : 'Gufunga ibihe byishyuwe birinda impinduka'}</li>
              </ul>
            </article>
          </div>
        </div>
      </section>

      {/* 4. Independent Workflows Breakdown */}
      <section id="workflows" className="enterprise-section enterprise-alt-bg" aria-labelledby="workflows-title">
        <div className="enterprise-container">
          <div className="enterprise-section-header">
            <span className="enterprise-section-eyebrow">
              {isEn ? 'OPERATIONAL WORKFLOWS' : 'IMIKORERE YA BURI KONTI'}
            </span>
            <h2 id="workflows-title" className="enterprise-section-title">
              {isEn
                ? 'Two Independent Operational Architectures'
                : 'Uburyo Bubiri Butandukanye Bw\'Imikorere'}
            </h2>
            <p className="enterprise-section-lead">
              {isEn
                ? 'Whether operating as an independent milk collector or a multi-collector collection center, IHURIRO RY\'AMATA provides the exact tailored workspace without confusing permissions or features.'
                : 'Waba uri umucunda wigenga cyangwa ikigo cy\'ikusanyirizo ry\'amata gihuza abacunda benshi, buri konti igira uburyo bwayo bwihariye butabangamira indi.'}
            </p>
          </div>

          <div className="enterprise-workflows-grid">
            {/* Workflow 1: Independent Collector */}
            <div className="enterprise-workflow-column">
              <div className="enterprise-workflow-header collector">
                <Users size={22} className="enterprise-workflow-icon" />
                <div>
                  <span className="enterprise-workflow-tag">{isEn ? 'Account Type 1' : 'Ubwoko bwa 1'}</span>
                  <h3 className="enterprise-workflow-heading">
                    {isEn ? 'Independent Collector Workflow' : 'Konti y\'Umucunda Wigenga'}
                  </h3>
                </div>
              </div>

              <div className="enterprise-workflow-steps">
                <div className="enterprise-step-item">
                  <div className="enterprise-step-number">01</div>
                  <div className="enterprise-step-content">
                    <h4>{isEn ? 'Direct Farmer Roster' : 'Gucunga Aborozi Bawe'}</h4>
                    <p>{isEn ? 'Register farmers, assign local codes, and manage account details under your direct ownership.' : 'Andika aborozi bawe, bahe kode z\'akarere, kandi ucunge imyirondoro yabo mu buryo bwawe bwite.'}</p>
                  </div>
                </div>

                <div className="enterprise-step-item">
                  <div className="enterprise-step-number">02</div>
                  <div className="enterprise-step-content">
                    <h4>{isEn ? 'Digital Notebook Matrix (Ifishi)' : 'Ifishi y\'Ikoranabuhanga'}</h4>
                    <p>{isEn ? 'Record daily intake for morning and evening with instant cell calculation and local draft backup.' : 'Andika amata ya buri munsi mu gitondo n\'umugoroba hamwe n\'ibarurishamibare ryikora.'}</p>
                  </div>
                </div>

                <div className="enterprise-step-item">
                  <div className="enterprise-step-number">03</div>
                  <div className="enterprise-step-content">
                    <h4>{isEn ? 'Deductions & Debt Recovery' : 'Ibyakuweho n\'Imyenda'}</h4>
                    <p>{isEn ? 'Track feed advances, animal health costs, and automatically carry forward outstanding debts.' : 'Genzura ibyagujijwe aborozi, imiti y\'amatungo, no gukuramo imyenda mu buryo bunoze.'}</p>
                  </div>
                </div>

                <div className="enterprise-step-item">
                  <div className="enterprise-step-number">04</div>
                  <div className="enterprise-step-content">
                    <h4>{isEn ? 'Ukwezi Settlement Reconciliation' : 'Ibaruramari ry\'Ukwezi (Ukwezi)'}</h4>
                    <p>{isEn ? 'Generate balanced monthly Ukwezi statements, verify farmer balances, and print delivery receipts.' : 'Kora imbonerahamwe yuzuye y\'ukwezi, genzura ibyo buri mworozi yishyurwa, unacape ifishi.'}</p>
                  </div>
                </div>
              </div>

              <div className="enterprise-workflow-footer">
                <Link href="/register?type=COLLECTOR" className="enterprise-workflow-btn">
                  <span>{isEn ? 'Open Collector Account' : 'Fungura Konti y\'Umucunda'}</span>
                  <ArrowRight size={14} />
                </Link>
              </div>
            </div>

            {/* Workflow 2: Collection Center (MCC) */}
            <div className="enterprise-workflow-column">
              <div className="enterprise-workflow-header mcc">
                <Building2 size={22} className="enterprise-workflow-icon" />
                <div>
                  <span className="enterprise-workflow-tag">{isEn ? 'Account Type 2' : 'Ubwoko bwa 2'}</span>
                  <h3 className="enterprise-workflow-heading">
                    {isEn ? 'Collection Center (MCC) Workflow' : 'Konti y\'Ikigo cy\'Ikusanyirizo (MCC)'}
                  </h3>
                </div>
              </div>

              <div className="enterprise-workflow-steps">
                <div className="enterprise-step-item">
                  <div className="enterprise-step-number">01</div>
                  <div className="enterprise-step-content">
                    <h4>{isEn ? 'Multi-Collector Coordination' : 'Guhuza Abacunda Benshi'}</h4>
                    <p>{isEn ? 'Manage multiple collectors with optional farmer grouping (Mode A: Collector-only or Mode B: Collector + Farmers).' : 'Cunga abacunda benshi bashamikiweho n\'aborozi (Mode A: Abacunda gusa, cyangwa Mode B: Abacunda n\'Aborozi).'}</p>
                  </div>
                </div>

                <div className="enterprise-step-item">
                  <div className="enterprise-step-number">02</div>
                  <div className="enterprise-step-content">
                    <h4>{isEn ? 'Rapid Spreadsheet Daily Intake' : 'Ibonobono Ryihuta rya Buri Munsi'}</h4>
                    <p>{isEn ? 'High-density grid intake for 50–200+ farmers per collector in seconds, complete with revision audit trail.' : 'Imbonerahamwe yandika aborozi 50–200+ mu masegonda make, ibika uburyo bwose bwo gukosora.'}</p>
                  </div>
                </div>

                <div className="enterprise-step-item">
                  <div className="enterprise-step-number">03</div>
                  <div className="enterprise-step-content">
                    <h4>{isEn ? 'Statutory Ejoheza & Payroll' : 'Ejoheza (50 RWF/L) na Payroll'}</h4>
                    <p>{isEn ? 'Independent 50 RWF/L deduction per entity, bi-monthly consolidation (1–15 & 16–End), and zero pooling.' : 'Umusanzu wa 50 RWF kuri litiro, guhuriza hamwe ibihe byombi by\'ukwezi, nta kuvanga umutungo.'}</p>
                  </div>
                </div>

                <div className="enterprise-step-item">
                  <div className="enterprise-step-number">04</div>
                  <div className="enterprise-step-content">
                    <h4>{isEn ? 'A4 PDF & Bank Payment Rosters' : 'Raporo za A4 PDF n\'Imbonerahamwe ya Banki'}</h4>
                    <p>{isEn ? 'Export signed A4 PDFs, official collector pay stubs, and consolidated farmer distribution files for bank disbursement.' : 'Sohora dosiye za A4 PDF zemejwe, payroll y\'abacunda, n\'urutonde rwo kohereza muri banki.'}</p>
                  </div>
                </div>
              </div>

              <div className="enterprise-workflow-footer">
                <Link href="/register?type=COLLECTION_CENTER" className="enterprise-workflow-btn primary">
                  <span>{isEn ? 'Open Center Account · 15 Days Free' : 'Fungura Konti y\'Ikigo · Iminsi 15 y\'Ubuntu'}</span>
                  <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Account Selection & 15-Day Free Trial Notice */}
      <section id="accounts" className="enterprise-section" aria-labelledby="accounts-title">
        <div className="enterprise-container">
          <div className="enterprise-trial-box">
            <div className="enterprise-trial-text">
              <span className="enterprise-trial-badge">
                {isEn ? 'Transparent Evaluation' : 'Isuzuma Ryeruye'}
              </span>
              <h2 id="accounts-title" className="enterprise-trial-title">
                {isEn ? '15 Days Full Evaluation at Zero Cost' : 'Iminsi 15 y\'Ubuntu Nta Kiguzi cy\'Ibanze'}
              </h2>
              <p className="enterprise-trial-desc">
                {isEn
                  ? 'Experience the complete platform for the first 15 days without requiring upfront credit card details. The system measures your actual production volume during this trial period, and on day 16 recommends the exact subscription tier tailored to your operational scale.'
                  : 'Koresha sisitemu yose mu minsi 15 ya mbere nta kiguzi cyangwa ikarita ya banki usabwe. Sisitemu izagenda ibara ingano y\'amata yakiriwe muri icyo gihe, maze ku munsi wa 16 ikwereke igipimo cyiza cy\'ifatabuguzi rijyanye n\'umusaruro wawe nyakuri.'}
              </p>
            </div>
            <div className="enterprise-trial-cta-wrap">
              <Link href="/register" className="enterprise-btn-trial">
                <span>{isEn ? 'Start 15-Day Free Trial' : 'Tangira Iminsi 15 y\'Ubuntu'}</span>
                <ArrowRight size={16} />
              </Link>
              <span className="enterprise-trial-note">
                {isEn ? 'Instant activation · Full feature access' : 'Konti ifunguka ako kanya · Serivisi zose zarafunguwe'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Enterprise Legal & Platform Footer */}
      <footer id="compliance" className="enterprise-footer">
        <div className="enterprise-container enterprise-footer-inner">
          <div className="enterprise-footer-brand">
            <div className="enterprise-footer-logo-row">
              <Image
                src="/brand-logo.png"
                width={32}
                height={32}
                alt="IHURIRO RY'AMATA"
                className="enterprise-footer-logo"
              />
              <span className="enterprise-footer-title">IHURIRO RY&apos;AMATA</span>
            </div>
            <p className="enterprise-footer-tagline">
              {isEn
                ? 'Agricultural technology infrastructure for milk collection centers, independent collectors, and dairy farmers across Rwanda.'
                : 'Ikoranabuhanga rigamije guteza imbere imicungire y\'amakusanyirizo y\'amata, abacunda, n\'aborozi bo mu Rwanda.'}
            </p>
            <span className="enterprise-footer-copy">
              © {copyrightYear} Milk System Technologies Ltd. All rights reserved.
            </span>
          </div>

          <div className="enterprise-footer-nav-col">
            <h4 className="enterprise-footer-nav-title">{isEn ? 'Platform' : 'Sisitemu'}</h4>
            <a href="#capabilities">{isEn ? 'Capabilities' : 'Ubushobozi'}</a>
            <a href="#workflows">{isEn ? 'Collector Operations' : 'Imikorere y\'Umucunda'}</a>
            <a href="#workflows">{isEn ? 'Collection Center Operations' : 'Imikorere y\'Ikigo'}</a>
            <a href="#compliance">{isEn ? 'Statutory Ejoheza' : 'Umusanzu wa Ejoheza'}</a>
          </div>

          <div className="enterprise-footer-nav-col">
            <h4 className="enterprise-footer-nav-title">{isEn ? 'Workspaces' : 'Konti'}</h4>
            <Link href="/login">{isEn ? 'Sign In to Workspace' : 'Injira muri Konti'}</Link>
            <Link href="/register?type=COLLECTOR">{isEn ? 'Collector Registration' : 'Konti y\'Umucunda'}</Link>
            <Link href="/register?type=COLLECTION_CENTER">{isEn ? 'MCC Registration (15 Days Free)' : 'Konti y\'Ikigo (Ubuntu)'}</Link>
            <Link href="/forgot-password">{isEn ? 'Password Recovery' : 'Gusubirishamo Ijambobanga'}</Link>
          </div>

          <div className="enterprise-footer-nav-col">
            <h4 className="enterprise-footer-nav-title">{isEn ? 'Governance & Contact' : 'Ubufasha'}</h4>
            <span className="footer-contact-item">support@ihuriroryamata.com</span>
            <span className="footer-contact-item">snemeyimana@gmail.com</span>
            <span className="footer-contact-item">{isEn ? 'Republic of Rwanda' : 'Repubulika y\'u Rwanda'}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
